import type { EvalCase, FindingActionKind } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { ReviewRepository } from './repository.js';
import { findingRowToDto, type ReviewDtoFinding } from './helpers.js';

/**
 * Finding actions available in the starter: accept / dismiss. These decisions
 * are the dataset later milestones build on (eval cases from accept/dismiss, the
 * `learn → memory` action, etc.).
 */
export async function actOnFinding(
  repo: ReviewRepository,
  workspaceId: string,
  findingId: string,
  action: FindingActionKind,
): Promise<{ finding: ReviewDtoFinding }> {
  const ctx = await repo.findingContext(findingId);
  if (!ctx || ctx.pull.workspaceId !== workspaceId) {
    throw new NotFoundError('Finding not found');
  }

  switch (action) {
    case 'accept': {
      const row = await repo.setFindingAccepted(findingId, new Date());
      return { finding: findingRowToDto(row!) };
    }
    case 'dismiss': {
      const row = await repo.setFindingDismissed(findingId, new Date());
      return { finding: findingRowToDto(row!) };
    }
    default:
      throw new AppError('invalid_action', `Action '${action}' is not available in the starter`, 400);
  }
}

/**
 * Store a finding as an eval case of the agent that reported it: a dismissed
 * finding must not be found again, any other one must. The case takes the
 * finding's id, so repeating the call returns the stored one.
 */
export async function createEvalCase(
  repo: ReviewRepository,
  agents: Container['agentsRepo'],
  workspaceId: string,
  findingId: string,
): Promise<EvalCase> {
  const ctx = await repo.findingContext(findingId);
  if (!ctx || ctx.pull.workspaceId !== workspaceId) {
    throw new NotFoundError('Finding not found');
  }
  const { finding, review, pull } = ctx;
  const agent = review.agentId ? await agents.getById(workspaceId, review.agentId) : undefined;
  if (!agent) {
    throw new AppError('agent_gone', 'The agent that reported this finding no longer exists', 409);
  }

  const file = (await repo.getPrFiles(pull.id)).find((f) => f.path === finding.file);
  const expected = {
    severity: finding.severity,
    category: finding.category,
    title: finding.title,
    file: finding.file,
    start_line: finding.startLine,
    end_line: finding.endLine,
  };
  const dismissed = finding.dismissedAt !== null;
  const row = await repo.createEvalCase({
    id: finding.id,
    workspaceId,
    ownerKind: 'agent',
    ownerId: agent.id,
    name: finding.title,
    inputDiff: file?.patch ?? '',
    inputMeta: { finding_id: finding.id, pr_id: pull.id },
    expectedOutput: {
      must_find: dismissed ? [] : [expected],
      must_not_find: dismissed ? [expected] : [],
    },
  });
  return {
    id: row.id,
    owner_kind: row.ownerKind,
    owner_id: row.ownerId,
    name: row.name,
    input_diff: row.inputDiff ?? '',
    input_files: row.inputFiles,
    input_meta: row.inputMeta,
    expected_output: row.expectedOutput,
    notes: row.notes,
  };
}
