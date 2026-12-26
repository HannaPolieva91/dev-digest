import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { CiExportInput } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { CiIngestService } from './ingest/service.js';
import { CiService } from './service.js';

/**
 * CI module.
 *   POST /agents/:id/export-ci/preview → the files an export would write; no side effects
 *   POST /agents/:id/export-ci         → open a PR (or just return the files) and record it
 *   GET  /agents/:id/ci-installations  → where the agent is installed
 *   GET  /ci-runs?agent_id=            → stored CI runs, newest first
 *   POST /ci-runs/refresh              → pull new runs from GitHub, verify and store them
 */

const CiRunsQuery = z.object({ agent_id: z.string().uuid().optional() });

export default async function ciRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new CiService(app.container);
  const ingest = new CiIngestService(app.container);

  app.post(
    '/agents/:id/export-ci/preview',
    { schema: { params: IdParams, body: CiExportInput } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.preview(workspaceId, req.params.id, req.body);
    },
  );

  app.post(
    '/agents/:id/export-ci',
    { schema: { params: IdParams, body: CiExportInput } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.export(workspaceId, req.params.id, req.body);
    },
  );

  app.get('/agents/:id/ci-installations', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.listInstallations(workspaceId, req.params.id);
  });

  app.get('/ci-runs', { schema: { querystring: CiRunsQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.listRuns(workspaceId, req.query.agent_id);
  });

  app.post('/ci-runs/refresh', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return ingest.refresh(workspaceId);
  });
}
