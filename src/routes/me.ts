import type { FastifyPluginAsync } from 'fastify';

export function meRoutes(): FastifyPluginAsync {
  return async (app) => {
    app.get('/api/me', async (request) => ({
      actor: { id: request.actor.adminId, email: request.actor.email, displayName: request.actor.displayName },
      tenant: { id: request.actor.tenantId, name: request.actor.tenantName, timezone: request.actor.tenantTimezone },
    }));
  };
}
