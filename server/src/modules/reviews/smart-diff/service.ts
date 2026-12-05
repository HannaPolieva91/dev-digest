import type { SmartDiffResponse } from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import type { ReviewRepository } from '../repository.js';
import { buildSmartDiff, latestReviewFindings } from './helpers.js';

/**
 * Smart Diff: roles + finding lines for a PR's files. Built with the repository
 * only — it has no Container, so it cannot reach an LLM (no model call by
 * construction).
 */
export class SmartDiffService {
  constructor(private repo: ReviewRepository) {}

  async get(workspaceId: string, prId: string): Promise<SmartDiffResponse> {
    // Workspace gate before the unscoped reviews/files reads.
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const [files, rows] = await Promise.all([
      this.repo.getPrFiles(prId),
      this.repo.reviewsForPull(prId),
    ]);
    return buildSmartDiff(files, latestReviewFindings(rows));
  }
}
