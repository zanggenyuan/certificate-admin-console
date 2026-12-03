import type { FastifyPluginAsync } from 'fastify';
import { listCertificates, parseListQuery, serializeCertificate } from '../services/certificates.ts';

export function certificateRoutes(): FastifyPluginAsync {
  return async (app) => {
    /**
     * GET /api/certificates?search=&courseId=&status=&sortBy=&order=&page=&pageSize=
     * Tenant-scoped list. `search` matches learner name OR serial number.
     */
    app.get('/api/certificates', async (request) => {
      const params = parseListQuery(request.query as Record<string, unknown>);
      const { items, totalItems } = listCertificates(app.db, request.actor.tenantId, params);
      return {
        items: items.map(serializeCertificate),
        page: params.page,
        pageSize: params.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / params.pageSize)),
        tenant: { id: request.actor.tenantId, name: request.actor.tenantName, timezone: request.actor.tenantTimezone },
      };
    });
  };
}
