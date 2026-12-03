import type { FastifyInstance } from 'fastify';
import type { Db } from '../types/fastify.d.ts';

/** Exposes the SQLite connection as `app.db` on the root instance so every route plugin inherits it. */
export function registerDb(app: FastifyInstance, db: Db): void {
  app.decorate('db', db);
}
