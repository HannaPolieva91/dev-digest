import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ConventionStatus } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { NotFoundError } from '../../platform/errors.js';
import { MAX_RULE_CHARS } from './constants.js';
import { ConventionsService } from './service.js';

/**
 * Conventions module.
 *   GET   /repos/:id/conventions         → saved candidates, strongest first
 *   POST  /repos/:id/conventions/extract → one extraction run → { candidates, found, dropped }
 *   PATCH /conventions/:id               → edit the rule text and/or the status
 */

const UpdateConventionBody = z
  .object({
    rule: z
      .string()
      .trim()
      .min(1)
      .max(MAX_RULE_CHARS)
      // Postgres `text` rejects U+0000; refuse it here (422) instead of failing in the database.
      .refine((v) => !v.includes('\0'), 'must not contain NUL characters')
      .optional(),
    status: ConventionStatus.optional(),
  })
  .refine((b) => b.rule !== undefined || b.status !== undefined, {
    message: 'Provide rule and/or status',
  });

export default async function conventionsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new ConventionsService(app.container);

  app.get('/repos/:id/conventions', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId, req.params.id);
  });

  app.post('/repos/:id/conventions/extract', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.extract(workspaceId, req.params.id, req.log);
  });

  app.patch(
    '/conventions/:id',
    { schema: { params: IdParams, body: UpdateConventionBody } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const candidate = await service.update(workspaceId, req.params.id, req.body);
      if (!candidate) throw new NotFoundError('Convention not found');
      return candidate;
    },
  );
}
