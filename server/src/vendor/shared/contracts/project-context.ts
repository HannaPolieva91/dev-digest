import { z } from 'zod';
import { SpecFile } from './platform.js';

export const CONTEXT_PATH_MAX_CHARS = 300;
export const MAX_CONTEXT_ATTACHMENTS = 20;
export const MAX_CONTEXT_DOC_BYTES = 262_144; // 256 KB (EC-5)

/** Repo-relative POSIX path of a doc (EC-7, untrusted-input rules). */
export const ContextPath = z
  .string()
  .min(1)
  .max(CONTEXT_PATH_MAX_CHARS)
  .refine((p) => !p.startsWith('/'), 'must be repo-relative')
  .refine((p) => !p.includes('..'), 'must not contain ..')
  .refine((p) => !/[\\"<>\u0000-\u001f\u007f]/.test(p), 'contains a forbidden character');
export type ContextPath = z.infer<typeof ContextPath>;

export const ContextKind = z.enum(['specs', 'docs', 'insights']);
export type ContextKind = z.infer<typeof ContextKind>;
export const ContextDocStatus = z.enum(['ok', 'missing', 'too_large']);
export type ContextDocStatus = z.infer<typeof ContextDocStatus>;
export const ContextIndexState = z.enum(['ok', 'not_cloned']);
export type ContextIndexState = z.infer<typeof ContextIndexState>;

export const ContextDoc = SpecFile.extend({
  path: ContextPath,
  kind: ContextKind,
  size: z.number().int().nonnegative(),
  /** null = larger than MAX_CONTEXT_DOC_BYTES ("too large"). */
  tokens: z.number().int().nonnegative().nullable(),
  updated_at: z.string().optional(),
  used_by_agents: z.number().int().nonnegative(),
  /** Only in GET /repos/:id/context/doc. */
  content: z.string().optional(),
});
export type ContextDoc = z.infer<typeof ContextDoc>;

export const ContextIndex = z.object({
  docs: z.array(ContextDoc),
  total_files: z.number().int().nonnegative(),
  total_tokens: z.number().int().nonnegative(),
  scanned_at: z.string(),
  truncated: z.boolean(),
  state: ContextIndexState,
});
export type ContextIndex = z.infer<typeof ContextIndex>;

export const ContextAttachment = z.object({
  path: z.string(),
  order: z.number().int().nonnegative(),
  status: ContextDocStatus,
  tokens: z.number().int().nonnegative().nullable(),
  kind: ContextKind.nullable(),
});
export type ContextAttachment = z.infer<typeof ContextAttachment>;

export const InheritedAttachment = z.object({
  path: z.string(),
  tokens: z.number().int().nonnegative().nullable(),
  status: ContextDocStatus,
  via_skills: z.array(z.string()),
});
export type InheritedAttachment = z.infer<typeof InheritedAttachment>;

export const AgentContext = z.object({
  attached: z.array(ContextAttachment),
  inherited: z.array(InheritedAttachment),
  total_tokens: z.number().int().nonnegative(),
});
export type AgentContext = z.infer<typeof AgentContext>;

export const SkillContext = z.object({
  attached: z.array(ContextAttachment),
  total_tokens: z.number().int().nonnegative(),
  used_by_agents: z.number().int().nonnegative(),
});
export type SkillContext = z.infer<typeof SkillContext>;

export const SetContextBody = z.object({
  repoId: z.string().uuid(),
  paths: z
    .array(ContextPath)
    .max(MAX_CONTEXT_ATTACHMENTS)
    .refine((ps) => new Set(ps).size === ps.length, 'paths must be unique'),
});
export type SetContextBody = z.infer<typeof SetContextBody>;
