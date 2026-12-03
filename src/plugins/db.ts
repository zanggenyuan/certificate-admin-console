import type { FastifyPluginAsync } from 'fastify';
import type { Db } from '../types/fastify.d.ts';

/** Exposes the SQLite connection as `app.db`. */
export function dbPlugin(db: Db): FastifyPluginAsync {
  return async (app) => {
    app.decorate('db', db);
  };
}
