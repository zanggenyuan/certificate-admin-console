import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { one } from '../db/index.ts';
import type { ActorContext } from '../types/fastify.d.ts';

interface AdminRow {
  id: number;
  email: string;
  display_name: string;
  tenant_id: string;
  tenant_name: string;
  tenant_timezone: string;
}

/** Resolves the actor from the `X-Actor-Token` header for every /api route except /api/health. */
export const actorHeader = 'x-actor-token';

const FIND_ADMIN_BY_TOKEN = `
  SELECT a.id, a.email, a.display_name, t.id AS tenant_id, t.name AS tenant_name, t.timezone AS tenant_timezone
    FROM admins a JOIN tenants t ON t.id = a.tenant_id
   WHERE a.token = ?`;

export function actorPlugin(): FastifyPluginAsync {
  return async (app) => {
    app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
      const url = request.url.split('?')[0] ?? '';
      if (!url.startsWith('/api/') || url === '/api/health') return;

      const token = request.headers[actorHeader];
      if (typeof token !== 'string' || token.trim() === '') {
        return reply.code(401).send({ error: 'unauthorized', message: 'Missing X-Actor-Token header' });
      }
      const row = one<AdminRow>(app.db.prepare(FIND_ADMIN_BY_TOKEN).get(token));
      if (!row) {
        return reply.code(401).send({ error: 'unauthorized', message: 'Unknown actor token' });
      }
      const actor: ActorContext = {
        adminId: row.id,
        email: row.email,
        displayName: row.display_name,
        tenantId: row.tenant_id,
        tenantName: row.tenant_name,
        tenantTimezone: row.tenant_timezone,
      };
      request.actor = actor;
    });
  };
}
