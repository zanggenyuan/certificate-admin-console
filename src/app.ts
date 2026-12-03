import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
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
}

/** Builds the Fastify application without listening (used by the server and by tests via inject()). */
export function buildApp(options: BuildAppOptions): FastifyInstance {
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
    return reply.code(404).send({ error: 'not_found', message: 'Not found' });
  });

  app.get('/api/health', async () => ({ status: 'ok' }));
  app.register(meRoutes());
  app.register(coursesRoutes());
  app.register(certificateRoutes());

  return app;
}
