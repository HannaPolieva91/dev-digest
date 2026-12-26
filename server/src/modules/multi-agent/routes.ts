import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { MultiAgentRun } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { MultiAgentService } from './service.js';

const LatestQuery = z.object({ pr: z.coerce.number().int().positive().optional() });

/**
 * multi-agent module.
 *   GET /repos/:id/multi-agent-runs/latest?pr=<number> → latest multi-run with
 *       grouped findings, or null (no model call). Launch lives in `reviews`.
 */
export default async function multiAgentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new MultiAgentService(app.container);

  app.get(
    '/repos/:id/multi-agent-runs/latest',
    {
      schema: {
        params: IdParams,
        querystring: LatestQuery,
        response: { 200: MultiAgentRun.nullable() },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.latest(workspaceId, req.params.id, req.query.pr);
    },
  );
}
