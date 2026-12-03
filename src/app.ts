import path from 'node:path';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import type { Db } from './types/fastify.d.ts';
import { ValidationError } from './lib/http.ts';
import { registerDb } from './plugins/db.ts';
import { registerActorHook } from './plugins/actor.ts';
import { meRoutes } from './routes/me.ts';
import { coursesRoutes } from './routes/courses.ts';
import { certificateRoutes } from './routes/certificates.ts';

export interface BuildAppOptions {
  db: Db;
  logger?: boolean;
  /** Directory with the built React app; when set it is served at / with an SPA fallback. */
  staticRoot?: string;
}

/** Builds the Fastify application without listening (used by the server and by tests via inject()). */
export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });
  // Applied on the root instance: Fastify hooks/decorators registered inside a child plugin
  // are encapsulated and would NOT be visible to sibling route plugins.
  registerDb(app, options.db);
  registerActorHook(app);

  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof ValidationError) {
      return reply.code(400).send({ error: 'validation_error', message: error.message, details: error.details });
    }
    const err = error as FastifyError;
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (status >= 500) request.log.error(err);
    const message = status >= 500 ? 'Internal server error' : err.message;
    return reply.code(status).send({ error: status >= 500 ? 'internal_error' : 'error', message });
  });

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'not_found', message: 'Route not found' });
    }
    // Single-page app: any other GET serves the app shell.
    if (options.staticRoot && request.method === 'GET' && !path.basename(request.url).includes('.')) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'not_found', message: 'Not found' });
  });

  if (options.staticRoot) {
    await app.register(fastifyStatic, { root: options.staticRoot, prefix: '/' });
  }

  app.get('/api/health', async () => ({ status: 'ok' }));
  app.register(meRoutes());
  app.register(coursesRoutes());
  app.register(certificateRoutes());

  return app;
}
