import type { DatabaseSync } from 'node:sqlite';

/** Identity resolved from the X-Actor-Token header. The tenant is derived server-side only. */
export interface ActorContext {
  adminId: number;
  email: string;
  displayName: string;
  tenantId: string;
  tenantName: string;
  tenantTimezone: string;
}

declare module 'fastify' {
  interface FastifyInstance {
    db: DatabaseSync;
  }
  interface FastifyRequest {
    actor: ActorContext;
  }
}

export type Db = DatabaseSync;
