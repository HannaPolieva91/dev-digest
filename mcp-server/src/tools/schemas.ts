import { z } from 'zod';
import type {
  GetBlastRadiusInput as GetBlastRadiusInputType,
  GetConventionsInput as GetConventionsInputType,
  GetFindingsInput as GetFindingsInputType,
  ListAgentsInput as ListAgentsInputType,
  RunAgentOnPrInput as RunAgentOnPrInputType,
} from '../core/domain/types.js';

/**
 * MCP INPUT schemas only (the edge). Output DTO schemas live in `core/domain/types.ts`.
 * Arg descriptions are the final wording from the plan §0.2.
 */

export const RepoArg = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "repo must be 'owner/name'")
  .describe("GitHub repository as 'owner/name'");
export const PrArg = z.number().int().positive().describe('Pull request number, e.g. 42');
export const AgentArg = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe('Agent id or exact name from list_agents');
export const RunIdArg = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe('run_id returned by run_agent_on_pr');
export const ResponseFormatArg = z
  .enum(['concise', 'detailed'])
  .default('concise')
  .describe("'detailed' adds rationale and suggestion per finding");
export const LimitArg = z
  .number()
  .int()
  .min(1)
  .max(50)
  .default(20)
  .describe('Max items to return (default 20)');
export const OffsetArg = z
  .number()
  .int()
  .min(0)
  .default(0)
  .describe('Items to skip, for pagination');

export const ListAgentsInput = z.object({
  include_disabled: z.boolean().default(false).describe('Also list disabled agents'),
});
export const RunAgentOnPrInput = z.object({ repo: RepoArg, pr: PrArg, agent: AgentArg });
export const GetFindingsInput = z.object({
  repo: RepoArg,
  pr: PrArg,
  run_id: RunIdArg.optional(),
  agent: AgentArg.optional(),
  response_format: ResponseFormatArg,
  limit: LimitArg,
  offset: OffsetArg,
});
export const GetConventionsInput = z.object({
  repo: RepoArg,
  status: z
    .enum(['accepted', 'pending', 'all'])
    .default('accepted')
    .describe("'accepted' (default), 'pending' or 'all'; rejected are never returned"),
  limit: LimitArg,
  offset: OffsetArg,
});
export const GetBlastRadiusInput = z.object({ repo: RepoArg, pr: PrArg });

// Compile-time guard: parsed MCP args must be assignable to the core input value types.
type Assert<_T extends true> = never;
type Fits<Parsed, Core> = Parsed extends Core ? true : false;
export type _InputsMatchCore = [
  Assert<Fits<z.output<typeof ListAgentsInput>, ListAgentsInputType>>,
  Assert<Fits<z.output<typeof RunAgentOnPrInput>, RunAgentOnPrInputType>>,
  Assert<Fits<z.output<typeof GetFindingsInput>, GetFindingsInputType>>,
  Assert<Fits<z.output<typeof GetConventionsInput>, GetConventionsInputType>>,
  Assert<Fits<z.output<typeof GetBlastRadiusInput>, GetBlastRadiusInputType>>,
];
