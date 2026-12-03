import type { FastifyPluginAsync } from 'fastify';
import { once } from 'node:events';
import { certificateFilter, getCertificate, listAuditEvents, listCertificates, parseFilterQuery, parseListQuery, SELECT_SQL, serializeCertificate, type CertificateJoinRow } from '../services/certificates.ts';
import { csvLine } from '../lib/csv.ts';
import { recordAudit } from '../db/records.ts';
import { transaction } from '../db/index.ts';
import { notFound, parsePositiveInt, ValidationError } from '../lib/http.ts';
import { bulkIssue } from '../services/bulk-issue.ts';

function parseId(params: unknown): number {
  const raw = (params as { id?: string } | undefined)?.id;
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw new ValidationError('id must be a positive integer', { field: 'id' });
  return id;
}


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

    const detail = (actor: { tenantId: string; tenantTimezone: string }, id: number) => {
      const row = getCertificate(app.db, actor.tenantId, id);
      if (!row) return null;
      return {
        ...serializeCertificate(row),
        auditEvents: listAuditEvents(app.db, actor.tenantId, id, actor.tenantTimezone),
      };
    };

    /** GET /api/certificates/:id — 404 (same body) for unknown ids and other tenants' ids. */
    app.get('/api/certificates/:id', async (request, reply) => {
      const certificate = detail(request.actor, parseId(request.params));
      if (!certificate) return notFound(reply, 'Certificate not found');
      return { certificate };
    });

    /**
     * POST /api/certificates/:id/revoke  { reason?: string }
     * Idempotent: the first call flips ACTIVE -> REVOKED and writes exactly one audit event;
     * repeats return the current state with alreadyRevoked=true and write nothing.
     */
    app.post('/api/certificates/:id/revoke', async (request, reply) => {
      const actor = request.actor;
      const id = parseId(request.params);
      const body = (request.body ?? {}) as Record<string, unknown>;
      const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 500) : null;

      const outcome = transaction(app.db, (): { kind: 'not_found' } | { kind: 'ok'; alreadyRevoked: boolean } => {
        const current = getCertificate(app.db, actor.tenantId, id);
        if (!current) return { kind: 'not_found' };
        if (current.status === 'REVOKED') return { kind: 'ok', alreadyRevoked: true };
        const now = new Date();
        const changed = app.db
          .prepare(
            `UPDATE certificates SET status = 'REVOKED', revoked_at_utc = ?, revoked_by_admin_id = ?, revoke_reason = ?
              WHERE id = ? AND tenant_id = ? AND status = 'ACTIVE'`,
          )
          .run(now.toISOString(), actor.adminId, reason, id, actor.tenantId);
        if (Number(changed.changes) !== 1) throw new Error(`Revocation of certificate ${id} affected ${changed.changes} rows`);
        recordAudit(app.db, {
          tenantId: actor.tenantId, certificateId: id, action: 'REVOKED',
          occurredAt: now, actorAdminId: actor.adminId, details: { reason },
        });
        return { kind: 'ok', alreadyRevoked: false };
      });

      if (outcome.kind === 'not_found') return notFound(reply, 'Certificate not found');
      return { certificate: detail(request.actor, id), alreadyRevoked: outcome.alreadyRevoked };
    });

    /**
     * POST /api/certificates/bulk-issue   body { courseId }, header X-Idempotency-Key (or Idempotency-Key,
     * or idempotencyKey in the body). 201 first run, 200 replay, 409 key reused with another payload.
     */
    app.post('/api/certificates/bulk-issue', async (request, reply) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const headerKey = request.headers['x-idempotency-key'] ?? request.headers['idempotency-key'];
      const bodyKey = body.idempotencyKey;
      const key =
        typeof headerKey === 'string' && headerKey.trim() !== '' ? headerKey.trim()
        : typeof bodyKey === 'string' && bodyKey.trim() !== '' ? bodyKey.trim()
        : null;
      if (!key) throw new ValidationError('Idempotency-Key header (or idempotencyKey in the body) is required', { field: 'idempotencyKey' });
      const courseId = parsePositiveInt(body.courseId, 'courseId');
      if (courseId === null) throw new ValidationError('courseId is required', { field: 'courseId' });
      const result = bulkIssue(app.db, request.actor, { courseId }, key);
      return reply.code(result.status).send(result.body);
    });

    /**
     * GET /api/certificates/export.csv?search=&courseId=&status=&sortBy=&order=
     * Same filters and sort as the list, every matching row, streamed in batches.
     * The loop yields to the event loop every BATCH rows (and on backpressure) so certificate list
     * requests keep being served while a 100,000-row export is running (A6).
     */
    app.get('/api/certificates/export.csv', async (request, reply) => {
      const BATCH_ROWS = 500;
      const params = parseFilterQuery(request.query as Record<string, unknown>);
      const tenantId = request.actor.tenantId;
      const { whereSql, orderSql, params: values } = certificateFilter(params, tenantId);
      const statement = app.db.prepare(`${SELECT_SQL} WHERE ${whereSql} ORDER BY ${orderSql}`);

      reply.hijack();
      const response = reply.raw;
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
      response.statusCode = 200;
      response.setHeader('Content-Type', 'text/csv; charset=utf-8');
      response.setHeader('Content-Disposition', `attachment; filename="certificates-${tenantId}-${stamp}.csv"`);
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('X-Accel-Buffering', 'no');
      response.write('learner_name,course_title,serial_number,issue_date,issued_at_local\n');

      try {
        const rows = statement.iterate(...values) as IterableIterator<CertificateJoinRow>;
        let count = 0;
        for (const row of rows) {
          response.write(
            csvLine([row.learner_name, row.course_title, row.serial_number, row.issued_local_date, row.issued_local_dt]) + '\n',
          );
          count += 1;
          // Yield regularly so other requests are served; honour backpressure from slow clients.
          if (count % BATCH_ROWS === 0) {
            await new Promise<void>((resolve) => setImmediate(resolve));
          }
          if (response.writableLength > 1_048_576) {
            await once(response, 'drain');
          }
        }
        response.end();
        request.log.info({ count }, 'csv export finished');
      } catch (error) {
        request.log.error(error, 'csv export failed');
        response.destroy(error instanceof Error ? error : undefined);
      }
      return reply;
    });
  };
}
