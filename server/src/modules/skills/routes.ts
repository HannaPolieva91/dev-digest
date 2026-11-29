import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { SkillSource, SkillType } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { NotFoundError } from '../../platform/errors.js';
import {
  MAX_EVIDENCE_FILES,
  MAX_EVIDENCE_PATH_CHARS,
  MAX_INT4,
  MAX_SKILL_BODY_CHARS,
  MAX_SKILL_DESCRIPTION_CHARS,
  MAX_SKILL_NAME_CHARS,
  MAX_VERSION_NOTE_CHARS,
  PREVIEW_BODY_LIMIT_BYTES,
} from './constants.js';
import { SkillsService } from './service.js';

/**
 * Skills module.
 *   GET    /skills                  → list (workspace-scoped)
 *   GET    /skills/stats            → per-skill summary for the list (agents; accept rate later)
 *   GET    /skills/:id              → one skill
 *   POST   /skills                  → create (manual, confirm an import preview, or from conventions)
 *   PUT    /skills/:id              → edit / toggle enabled (a body change → new version)
 *   DELETE /skills/:id              → delete (unlinks from every agent)
 *   GET    /skills/:id/versions     → body history + notes, newest first
 *   POST   /skills/:id/versions/:version/restore → that body as a NEW version
 *   GET    /skills/:id/prompt-block → exact formatSkill block + token count
 *   POST   /skills/import/preview   → parse an uploaded .md/.zip; saves nothing
 */

/** Postgres `text` rejects U+0000; refuse it here (422) instead of failing in the database. */
const noNul = (v: string) => !v.includes('\0');
const NUL_MESSAGE = 'must not contain NUL characters';
const text = (max: number) => z.string().trim().min(1).max(max).refine(noNul, NUL_MESSAGE);

const Name = text(MAX_SKILL_NAME_CHARS);
const Description = text(MAX_SKILL_DESCRIPTION_CHARS);
const Body = text(MAX_SKILL_BODY_CHARS);

const CreateSkillBody = z.object({
  name: Name,
  description: Description,
  type: SkillType,
  body: Body,
  // Hand-written, a confirmed file import, or extracted from a repo's conventions;
  // URL/community imports don't exist yet.
  source: z
    .enum([SkillSource.enum.manual, SkillSource.enum.imported_file, SkillSource.enum.extracted])
    .optional(),
  evidence_files: z.array(text(MAX_EVIDENCE_PATH_CHARS)).max(MAX_EVIDENCE_FILES).optional(),
  enabled: z.boolean().optional(),
});

const UpdateSkillBody = z.object({
  name: Name.optional(),
  description: Description.optional(),
  type: SkillType.optional(),
  body: Body.optional(),
  enabled: z.boolean().optional(),
  version_note: z.string().max(MAX_VERSION_NOTE_CHARS).refine(noNul, NUL_MESSAGE).optional(),
});

const VersionParams = z.object({
  id: z.string().uuid(),
  version: z.coerce.number().int().positive().max(MAX_INT4),
});

const PreviewBody = z.object({
  filename: z.string().min(1).max(255),
  content_base64: z.string().min(1).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'content_base64 must be base64'),
});

export default async function skillsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new SkillsService(app.container);

  app.get('/skills', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId);
  });

  app.get('/skills/stats', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.statsSummaries(workspaceId);
  });

  app.get('/skills/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.get(workspaceId, req.params.id);
    if (!skill) throw new NotFoundError('Skill not found');
    return skill;
  });

  app.post('/skills', { schema: { body: CreateSkillBody } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.create(workspaceId, req.body);
    reply.status(201);
    return skill;
  });

  app.put('/skills/:id', { schema: { params: IdParams, body: UpdateSkillBody } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.update(workspaceId, req.params.id, req.body);
    if (!skill) throw new NotFoundError('Skill not found');
    return skill;
  });

  app.delete('/skills/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    if (!(await service.delete(workspaceId, req.params.id))) throw new NotFoundError('Skill not found');
    return { ok: true };
  });

  app.get('/skills/:id/versions', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const versions = await service.listVersions(workspaceId, req.params.id);
    if (!versions) throw new NotFoundError('Skill not found');
    return versions;
  });

  app.post('/skills/:id/versions/:version/restore', { schema: { params: VersionParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.restoreVersion(workspaceId, req.params.id, req.params.version);
    if (!skill) throw new NotFoundError('Skill not found');
    return skill;
  });

  app.get('/skills/:id/prompt-block', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const block = await service.promptBlock(workspaceId, req.params.id);
    if (!block) throw new NotFoundError('Skill not found');
    return block;
  });

  app.post(
    '/skills/import/preview',
    { bodyLimit: PREVIEW_BODY_LIMIT_BYTES, schema: { body: PreviewBody } },
    async (req) => {
      await getContext(app.container, req);
      return service.preview(req.body.filename, req.body.content_base64);
    },
  );
}
