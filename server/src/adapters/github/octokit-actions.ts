import { Octokit } from 'octokit';
import type { GitHubActionsClient, RepoRef, WorkflowRun } from '@devdigest/shared';
import { ValidationError } from '../../platform/errors.js';
import { withRetry, withTimeout } from '../../platform/resilience.js';

const TIMEOUT = 30_000;

function isNotFound(err: unknown): boolean {
  return (err as { status?: number })?.status === 404;
}

function call<T>(work: () => Promise<T>): Promise<T> {
  return withRetry(() => withTimeout(work(), TIMEOUT));
}

/** GitHubActionsClient over Octokit REST: workflow runs, artifacts, folder listing. */
export class OctokitGitHubActionsClient implements GitHubActionsClient {
  private octokit: Octokit;

  constructor(token: string) {
    this.octokit = new Octokit({ auth: token });
  }

  async listWorkflowRuns(repo: RepoRef, workflowFile: string, limit: number): Promise<WorkflowRun[]> {
    const target = { owner: repo.owner, repo: repo.name };
    try {
      const res = await call(() =>
        this.octokit.rest.actions.listWorkflowRuns({
          ...target,
          workflow_id: workflowFile,
          status: 'completed',
          per_page: limit,
        }),
      );
      return res.data.workflow_runs.map((run) => ({
        id: run.id,
        attempt: run.run_attempt ?? 1,
        status: run.status,
        conclusion: run.conclusion,
        event: run.event,
        workflowPath: run.path,
        repositoryId: run.repository.id,
        headRepositoryId: run.head_repository?.id ?? null,
        headSha: run.head_sha,
        prNumber: run.pull_requests?.[0]?.number ?? null,
        url: run.html_url,
        startedAt: run.run_started_at ?? null,
        updatedAt: run.updated_at,
      }));
    } catch (err) {
      if (!isNotFound(err)) throw err;
      // 404 on a readable repository means the workflow is not registered yet;
      // an unreadable repository throws here so the caller can report it.
      await call(() => this.octokit.rest.repos.get(target));
      return [];
    }
  }

  async downloadArtifact(
    repo: RepoRef,
    runId: number,
    name: string,
    maxBytes: number,
  ): Promise<Uint8Array | null> {
    const target = { owner: repo.owner, repo: repo.name };
    const list = await call(() =>
      this.octokit.rest.actions.listWorkflowRunArtifacts({ ...target, run_id: runId, name, per_page: 100 }),
    );
    const [artifact] = list.data.artifacts
      .filter((a) => a.name === name && !a.expired)
      .sort((a, b) => b.id - a.id);
    if (!artifact) return null;

    const tooLarge = () => new ValidationError(`Artifact "${name}" is larger than ${maxBytes} bytes`);
    if (artifact.size_in_bytes > maxBytes) throw tooLarge();

    const res = await call(() =>
      this.octokit.rest.actions.downloadArtifact({
        ...target,
        artifact_id: artifact.id,
        archive_format: 'zip',
      }),
    );
    const bytes = new Uint8Array(res.data as ArrayBuffer);
    if (bytes.byteLength > maxBytes) throw tooLarge();
    return bytes;
  }

  async listFolder(repo: RepoRef, branch: string, path: string): Promise<string[]> {
    try {
      const res = await call(() =>
        this.octokit.rest.repos.getContent({ owner: repo.owner, repo: repo.name, path, ref: branch }),
      );
      if (!Array.isArray(res.data)) return [];
      return res.data.filter((entry) => entry.type === 'file').map((entry) => entry.name);
    } catch (err) {
      if (isNotFound(err)) return [];
      throw err;
    }
  }
}
