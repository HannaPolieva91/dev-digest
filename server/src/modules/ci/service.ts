import type { CiExport, CiExportInput, CiFile, CiInstallation, CiRun } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { AGENTS_DIR, CI_BRANCH, COMMIT_MESSAGE, PR_BODY, PR_TITLE } from './constants.js';
import { buildFiles, manifestFileName, toGitHubError } from './helpers.js';
import { CiRepository, type CiRepoRow } from './repository.js';
import { loadRunnerBundle } from './runner-files.js';
import { generateWorkflow, validateWorkflow } from './workflow.js';

/** CI export: build the files, ship them as a PR or hand them back, list what exists. */
export class CiService {
  private repo: CiRepository;

  constructor(
    private container: Container,
    private runnerDir?: string,
  ) {
    this.repo = new CiRepository(container.db);
  }

  async preview(workspaceId: string, agentId: string, input: CiExportInput): Promise<{ files: CiFile[] }> {
    const { files } = await this.prepare(workspaceId, agentId, input);
    return { files };
  }

  async export(workspaceId: string, agentId: string, input: CiExportInput): Promise<CiExport> {
    const { agent, repo, files } = await this.prepare(workspaceId, agentId, input);
    const prUrl =
      input.action === 'open_pr' ? await this.openPr(repo, manifestFileName(agent), files) : null;

    const id = await this.repo.saveInstallation(workspaceId, {
      agentId,
      repo: repo.fullName,
      targetType: input.target,
      agentVersion: agent.version,
      prUrl: prUrl ?? undefined,
    });
    const installations = await this.repo.listInstallations(workspaceId, agentId);
    const installation = installations.find((i) => i.id === id);
    if (!installation) throw new NotFoundError('Agent not found');
    return { installation, files, pr_url: prUrl };
  }

  async listInstallations(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    await this.requireAgent(workspaceId, agentId);
    return this.repo.listInstallations(workspaceId, agentId);
  }

  listRuns(workspaceId: string, agentId?: string): Promise<CiRun[]> {
    return this.repo.listRuns(workspaceId, agentId);
  }

  private async requireAgent(workspaceId: string, agentId: string) {
    const agent = await this.container.agentsRepo.getById(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  /** Every check and the files themselves; no GitHub call and no write. */
  private async prepare(workspaceId: string, agentId: string, input: CiExportInput) {
    const agent = await this.requireAgent(workspaceId, agentId);
    if (input.target !== 'gha') {
      throw new ValidationError('GitHub Actions is the only supported CI target');
    }
    if (agent.provider !== 'openrouter') {
      throw new ValidationError(
        'The CI runner calls OpenRouter only. Switch this agent to an OpenRouter model to export it.',
      );
    }
    const repo = await this.repo.getRepo(workspaceId, input.repo);
    if (!repo) throw new NotFoundError(`Repository ${input.repo} is not imported into DevDigest`);

    if (input.workflow !== undefined) {
      const problem = validateWorkflow(input.workflow);
      if (problem) throw new ValidationError(`The workflow was refused: ${problem}`);
    }

    const files = buildFiles({
      agent,
      skills: await this.container.agentsRepo.promptSkills(workspaceId, agentId),
      runner: await loadRunnerBundle(this.runnerDir),
      workflow: input.workflow ?? generateWorkflow(input.triggers, input.post_as),
    });
    return { agent, repo, files };
  }

  /** One commit on the CI branch, added to the open PR or restarted from the default branch. */
  private async openPr(repo: CiRepoRow, manifestName: string, files: CiFile[]): Promise<string> {
    const ref = { owner: repo.owner, name: repo.name };
    const base = repo.defaultBranch;
    try {
      const github = await this.container.github();
      const actions = await this.container.githubActions();
      const openPr = await github.findOpenPr(ref, CI_BRANCH);

      const present = await actions.listFolder(ref, openPr ? CI_BRANCH : base, AGENTS_DIR);
      const other = present.find((name) => /\.ya?ml$/.test(name) && name !== manifestName);
      if (other) {
        throw new AppError(
          'agent_conflict',
          `A repository holds one agent. Delete ${AGENTS_DIR}/${other} from ${repo.fullName}, then export again.`,
          409,
        );
      }

      await github.commitFiles(ref, {
        branch: CI_BRANCH,
        base,
        message: COMMIT_MESSAGE,
        files: files.map(({ path, contents }) => ({ path, contents })),
        from_base: !openPr,
      });
      const pr =
        openPr ??
        (await github.openPullRequest(ref, { title: PR_TITLE, head: CI_BRANCH, base, body: PR_BODY }));
      return pr.url;
    } catch (err) {
      throw toGitHubError(err, repo.fullName, base);
    }
  }
}
