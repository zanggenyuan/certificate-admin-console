import Fastify from 'fastify';

const PORT = Number(process.env.PORT ?? 3000);

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' } });

app.get('/api/health', async () => ({ status: 'ok' }));

app.listen({ port: PORT, host: '0.0.0.0' }).then((address) => {
  app.log.info(`API listening on ${address}`);
});
