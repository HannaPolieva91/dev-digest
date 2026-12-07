import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { resolveDegraded, toBlastRadius } from './helpers.js';
import type { BlastRadiusResponse } from './schemas.js';

export interface BlastLogger {
  info(obj: Record<string, unknown>, msg: string): void;
}

/**
 * Blast radius of a PR. Reads the PR/repo/files through `container.reviewRepo`,
 * the facade through `container.repoIntel` (one `getBlastRadius` call), and maps
 * with pure helpers. Never throws because of index state: an unindexed, failed
 * or flag-off repo returns `degraded: true`.
 */
export class BlastService {
  constructor(private container: Container) {}

  async get(workspaceId: string, prId: string, log?: BlastLogger): Promise<BlastRadiusResponse> {
    const started = Date.now();
    const { reviewRepo, repoIntel } = this.container;

    // Workspace gate before the unscoped repo/files reads.
    const pull = await reviewRepo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await reviewRepo.getRepo(pull.repoId);
    if (!repo) throw new NotFoundError('Repo not found');

    let changedFiles = [...new Set((await reviewRepo.getPrFiles(prId)).map((f) => f.path))];
    if (changedFiles.length === 0) {
      // pr_files is filled only when the PR is opened in the UI; fall back to git.
      try {
        const diff = await this.container.git.diff({ owner: repo.owner, name: repo.name }, pull.base, pull.headSha);
        changedFiles = [...new Set(diff.files.map((f) => f.path))];
      } catch {
        changedFiles = [];
      }
    }

    const facade = await repoIntel.getBlastRadius(repo.id, changedFiles);
    const state = await repoIntel.getIndexState(repo.id);

    const { blast, stats } = toBlastRadius(facade, changedFiles.length);
    const { degraded, reason } = resolveDegraded(facade, state, this.container.config.repoIntelEnabled);
    const sha = state.lastIndexedSha || pull.headSha;

    log?.info(
      {
        prId,
        repoId: repo.id,
        changedFiles: changedFiles.length,
        source: facade.degraded ? 'fallback' : 'index',
        degraded,
        reason,
        symbols: stats.symbols,
        callers: stats.callers,
        ms: Date.now() - started,
      },
      'blast radius read',
    );

    return {
      ...blast,
      pr_id: pull.id,
      repo_id: repo.id,
      repo_full_name: repo.fullName,
      sha,
      stats,
      degraded,
      reason,
    };
  }
}
