import assert from 'node:assert/strict';
import { type FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { type Db, migrate, openDatabase } from '../src/db/index.ts';
import { seedDemoData } from '../src/db/seed.ts';

export const ALICE = 'alice-demo-token';
export const BOB = 'bob-demo-token';

export interface TestApp {
  app: FastifyInstance;
  db: Db;
  call(method: 'GET' | 'POST', url: string, token?: string, payload?: object, headers?: Record<string, string>): Promise<{ status: number; body: any; text: string }>;
  count(sql: string): number;
}

/** Fresh in-memory database with the demo dataset + the Fastify app (no listening socket). */
export async function createTestApp(): Promise<TestApp> {
  const db = openDatabase(':memory:');
  migrate(db);
  seedDemoData(db);
  const app = await buildApp({ db });
  const call = async (method: 'GET' | 'POST', url: string, token?: string, payload?: object, headers: Record<string, string> = {}) => {
    const res = await app.inject({ method, url, payload, headers: { ...(token ? { 'x-actor-token': token } : {}), ...headers } });
    const isJson = String(res.headers['content-type']).includes('application/json');
    return { status: res.statusCode, body: isJson ? res.json() : null, text: res.body };
  };
  const count = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
  return { app, db, call, count };
}

export { assert };
