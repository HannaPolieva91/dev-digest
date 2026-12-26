import type {
  CiResultArtifact,
  GitHubActionsClient,
  RepoRef,
  RunTrace,
  WorkflowRun,
} from '@devdigest/shared';
import type { Container } from '../../../platform/container.js';
import { AppError, ValidationError } from '../../../platform/errors.js';
import {
  ARTIFACT_NAME,
  GITHUB_ACCESS,
  MAX_ARTIFACT_BYTES,
  RUNS_PER_REFRESH,
  WORKFLOW_FILE,
} from '../constants.js';
import { CiRepository, type NewestInstallation, type StoreRun } from '../repository.js';
import { readResult, verifyResult } from './result.js';

export interface CiRefreshResult {
  ingested: number;
  errors: { repo: string; message: string }[];
}

type Judgement = { result: CiResultArtifact } | { refusal: string };

/** The runner calls OpenRouter only. */
const CI_PROVIDER = 'openrouter';

/** Pulls finished workflow runs from GitHub, verifies their results and stores them. */
export class CiIngestService {
  private repo: CiRepository;
  private inFlight = new Map<string, Promise<CiRefreshResult>>();

  constructor(private container: Container) {
    this.repo = new CiRepository(container.db);
  }

  /** Simultaneous refreshes of a workspace share one pass. */
  refresh(workspaceId: string): Promise<CiRefreshResult> {
    let pass = this.inFlight.get(workspaceId);
    if (!pass) {
      pass = this.refreshAll(workspaceId).finally(() => this.inFlight.delete(workspaceId));
      this.inFlight.set(workspaceId, pass);
    }
    return pass;
  }

  private async refreshAll(workspaceId: string): Promise<CiRefreshResult> {
    const outcome: CiRefreshResult = { ingested: 0, errors: [] };
    for (const installation of await this.repo.newestInstallations(workspaceId)) {
      try {
        await this.refreshRepo(workspaceId, installation, outcome);
      } catch (err) {
        outcome.errors.push({ repo: installation.repo, message: errorMessage(err, installation.repo) });
      }
    }
    return outcome;
  }

  private async refreshRepo(
    workspaceId: string,
    installation: NewestInstallation,
    outcome: CiRefreshResult,
  ): Promise<void> {
    const actions = await this.container.githubActions();
    const [owner = '', name = ''] = installation.repo.split('/');
    const ref = { owner, name };

    const listed = await actions.listWorkflowRuns(ref, WORKFLOW_FILE, RUNS_PER_REFRESH);
    const runs = listed.filter(isOwnFinishedRun);
    const stored = await this.repo.storedAttempts(
      workspaceId,
      runs.map((r) => r.id),
    );

    for (const run of runs) {
      if (run.attempt <= (stored.get(run.id) ?? 0)) continue;
      const judgement = await this.judge(actions, ref, run);
      await this.repo.storeRun(workspaceId, toStoredRun(installation, run, judgement));
      outcome.ingested++;
    }
  }

  /** A network error is thrown (retried next time); a refusal is a stored, failed run. */
  private async judge(actions: GitHubActionsClient, ref: RepoRef, run: WorkflowRun): Promise<Judgement> {
    try {
      const bytes = await actions.downloadArtifact(ref, run.id, ARTIFACT_NAME, MAX_ARTIFACT_BYTES);
      if (!bytes) return { refusal: 'The run uploaded no result. See the job log.' };
      const result = readResult(bytes);
      const refusal = verifyResult(run, result);
      return refusal ? { refusal } : { result };
    } catch (err) {
      if (err instanceof ValidationError) return { refusal: err.message };
      throw err;
    }
  }
}

/** Skipped jobs and runs of another head repository (forks) are not stored at all. */
function isOwnFinishedRun(run: WorkflowRun): boolean {
  return (
    run.status === 'completed' &&
    run.conclusion !== 'skipped' &&
    run.headRepositoryId === run.repositoryId
  );
}

function errorMessage(err: unknown, repo: string): string {
  const status = (err as { status?: number })?.status;
  const missingToken = err instanceof AppError && err.code === 'config_error';
  if (missingToken || status === 401 || status === 403 || status === 404) {
    return `GitHub refused access to ${repo}. The GitHub token needs ${GITHUB_ACCESS}.`;
  }
  return (err as Error).message;
}

function toStoredRun(
  installation: NewestInstallation,
  run: WorkflowRun,
  judgement: Judgement,
): StoreRun {
  const ranAt = new Date(run.startedAt ?? run.updatedAt);
  const agentRun = { agentId: installation.agentId, prId: null, ranAt, source: 'ci' as const };
  const ciRun = {
    ciInstallationId: installation.id,
    repo: installation.repo,
    ranAt,
    githubUrl: run.url,
    githubRunId: run.id,
    githubRunAttempt: run.attempt,
    source: 'github_actions',
  };

  if ('refusal' in judgement) {
    return {
      run: { ...agentRun, status: 'failed', error: judgement.refusal },
      ci: { ...ciRun, prNumber: run.prNumber, status: 'failed' },
      trace: null,
    };
  }

  const { result } = judgement;
  const prNumber = run.prNumber ?? result.pr_number ?? null;
  return {
    run: {
      ...agentRun,
      status: 'done',
      provider: CI_PROVIDER,
      model: result.model,
      durationMs: result.duration_ms,
      tokensIn: result.tokens_in,
      tokensOut: result.tokens_out,
      costUsd: result.cost_usd,
      findingsCount: result.findings_count,
      grounding: result.grounding,
    },
    ci: {
      ...ciRun,
      prNumber,
      status: result.findings_count === 0 ? 'no_findings' : 'succeeded',
      findingsCount: result.findings_count,
      costUsd: result.cost_usd,
      verdict: result.verdict,
      critical: result.critical,
      warning: result.warning,
      suggestion: result.suggestion,
    },
    trace: toTrace(installation.agentName, prNumber, result),
  };
}

/** CI reports numbers only, so the prompt, tool calls and log of the trace stay empty. */
function toTrace(agent: string, pr: number | null, result: CiResultArtifact): RunTrace {
  return {
    config: {
      agent,
      version: result.manifest_version == null ? null : String(result.manifest_version),
      provider: CI_PROVIDER,
      model: result.model ?? '',
      pr,
      source: 'ci',
      runner_version: result.version ?? undefined,
      commit_sha: result.commit_sha ?? undefined,
    },
    stats: {
      duration_ms: result.duration_ms ?? 0,
      tokens_in: result.tokens_in ?? 0,
      tokens_out: result.tokens_out ?? 0,
      cost_usd: result.cost_usd,
      findings: result.findings_count,
      grounding: result.grounding ?? '',
    },
    prompt_assembly: { system: '', skills: null, memory: null, specs: null, user: '' },
    tool_calls: [],
    raw_output: '',
    memory_pulled: [],
    specs_read: [],
    log: [],
  };
}
