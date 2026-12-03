import { after, before, describe, it } from 'node:test';
import { transaction } from '../src/db/index.ts';
import { createCertificate, recordAudit } from '../src/db/records.ts';
import { ALICE, BOB, assert, createTestApp, type TestApp } from './helpers.ts';

const EAST_SAFETY = 1; // Safety 101 in tenant East (demo seed)
const WEST_SAFETY = 3;

describe('acceptance scenarios', () => {
  let t: TestApp;
  before(async () => { t = await createTestApp(); });
  after(async () => { await t.app.close(); });

  const serials = (body: any) => body.items.map((i: any) => `${i.serialNumber}@${i.issuedLocalDateTime}`);
  const totals = () => `${t.count('SELECT COUNT(*) AS n FROM certificates')} certs, ${t.count('SELECT COUNT(*) AS n FROM audit_events')} audit, ${t.count('SELECT COUNT(*) AS n FROM bulk_operations')} ops`;

  it('A1 tenant isolation: Bob never sees or touches East data', async () => {
    const list = await t.call('GET', '/api/certificates?pageSize=100', BOB);
    assert.equal(list.status, 200);
    assert(list.body.items.length > 0 && list.body.items.every((i: any) => i.serialNumber.startsWith('WEST-')));

    const cross = await t.call('GET', '/api/certificates/2', BOB);          // East certificate
    const missing = await t.call('GET', '/api/certificates/99999', BOB);
    assert.equal(cross.status, 404);
    assert.equal(missing.status, 404);
    assert.deepEqual(cross.body, missing.body, 'cross-tenant 404 must not reveal existence');

    const csv = await t.call('GET', '/api/certificates/export.csv', BOB);
    assert.equal(csv.status, 200);
    assert(csv.text.split('\n').filter(Boolean).slice(1).every((line) => line.includes(',WEST-')));

    const before = totals();
    const bulk = await t.call('POST', '/api/certificates/bulk-issue', BOB, { courseId: EAST_SAFETY }, { 'x-idempotency-key': 'bob-tries-east' });
    assert.equal(bulk.status, 404);
    assert.equal(totals(), before, 'cross-tenant bulk issue creates no certificates or audit events');

    const revoke = await t.call('POST', '/api/certificates/1/revoke', BOB, {});
    assert.equal(revoke.status, 404);
    assert.equal(totals(), before);
  });

  it('A1 unauthenticated / unknown actor', async () => {
    assert.equal((await t.call('GET', '/api/certificates')).status, 401);
    assert.equal((await t.call('GET', '/api/certificates', 'nope')).status, 401);
    assert.equal((await t.call('GET', '/api/certificates/export.csv')).status, 401);
  });

  it('A5 DST / local date: list and CSV use the tenant-local calendar date', async () => {
    const east = await t.call('GET', '/api/certificates?search=EAST-000002', ALICE);
    const west = await t.call('GET', '/api/certificates?search=WEST-000002', BOB);
    assert.equal(east.body.items[0].issuedLocalDateTime, '2026-01-11 00:30');
    assert.equal(west.body.items[0].issuedLocalDateTime, '2026-01-10 21:30');
    assert.equal(east.body.items[0].issuedAtUtc, '2026-01-10T13:30:00.000Z');

    const asc = await t.call('GET', '/api/certificates?sortBy=issueDate&order=asc&pageSize=50', ALICE);
    assert.deepEqual(serials(asc.body), [
      'EAST-000005@2025-12-20 13:00', 'EAST-000001@2026-01-10 23:59',
      'EAST-000002@2026-01-11 00:30', 'EAST-000003@2026-01-11 01:30', 'EAST-000004@2026-01-12 12:15',
    ]);
    const desc = await t.call('GET', '/api/certificates?sortBy=issueDate&order=desc&pageSize=50', ALICE);
    assert.deepEqual(serials(desc.body), [...serials(asc.body)].reverse());

    const csv = await t.call('GET', '/api/certificates/export.csv?sortBy=issueDate&order=asc', ALICE);
    assert(csv.text.includes('Alex Lee,Safety 101,EAST-000002,2026-01-11,2026-01-11 00:30'));
    assert.deepEqual(csv.text.trim().split('\n').map((l) => l.split(',')[2]).slice(1), asc.body.items.map((i: any) => i.serialNumber), 'CSV order == list order');
  });

  it('A2 retry safety: same key sequential and concurrent = one logical operation', async () => {
    const first = await t.call('POST', '/api/certificates/bulk-issue', ALICE, { courseId: EAST_SAFETY }, { 'x-idempotency-key': 'op-1' });
    assert.equal(first.status, 201);
    assert.equal(first.body.operation.replayed, false);
    assert.deepEqual(first.body.summary, { issued: 4, skipped: 4, failed: 0, total: 8 });
    const afterFirst = totals();
    assert.equal(t.count(`SELECT COUNT(*) AS n FROM audit_events WHERE action = 'ISSUED' AND certificate_id IN (SELECT id FROM certificates WHERE bulk_operation_id = ${first.body.operation.id})`), 4, 'exactly one audit event per issuance');

    const replay = await t.call('POST', '/api/certificates/bulk-issue', ALICE, { courseId: EAST_SAFETY }, { 'x-idempotency-key': 'op-1' });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.operation.replayed, true);
    assert.deepEqual(replay.body.outcomes, first.body.outcomes);

    const concurrent = await Promise.all(Array.from({ length: 8 }, () => t.call('POST', '/api/certificates/bulk-issue', ALICE, { courseId: EAST_SAFETY }, { 'x-idempotency-key': 'op-1' })));
    for (const r of concurrent) {
      assert.equal(r.status, 200);
      assert.equal(r.body.operation.id, first.body.operation.id);
      assert.deepEqual(r.body.outcomes, first.body.outcomes, 'all callers receive the outcome of the same logical operation');
    }
    assert.equal(totals(), afterFirst, 'no additional certificates or audit events');
  });

  it('A3 key misuse: same key with a different payload -> 409, first result kept', async () => {
    const before = totals();
    const conflict = await t.call('POST', '/api/certificates/bulk-issue', ALICE, { courseId: 2 }, { 'x-idempotency-key': 'op-1' });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error, 'idempotency_key_conflict');
    assert.equal(totals(), before);
    const replay = await t.call('POST', '/api/certificates/bulk-issue', ALICE, { courseId: EAST_SAFETY }, { 'x-idempotency-key': 'op-1' });
    assert.equal(replay.body.operation.courseId, EAST_SAFETY, 'first result not overwritten');
  });

  it('A4 learner outcomes: only eligible learners are issued, others skipped with reasons', async () => {
    const result = await t.call('POST', '/api/certificates/bulk-issue', BOB, { courseId: WEST_SAFETY }, { 'x-idempotency-key': 'west-1' });
    const byName = Object.fromEntries(result.body.outcomes.map((o: any) => [o.learnerName, o]));
    assert.equal(byName['Priya Nair'].outcome, 'issued');
    assert.equal(byName['Grace Liu'].outcome, 'issued', 'a revoked certificate does not block re-issuance');
    assert.deepEqual([byName['Alex Lee'].outcome, byName['Alex Lee'].reason], ['skipped', 'already_certified']);
    assert.deepEqual([byName['Tom Becker'].outcome, byName['Tom Becker'].reason, byName['Tom Becker'].serialNumber], ['skipped', 'already_certified', 'WEST-000001']);
    assert.deepEqual([byName["Sam O'Connor"].outcome, byName["Sam O'Connor"].reason], ['skipped', 'not_completed']);
    assert.deepEqual([byName['Fatima Al-Sayed'].outcome, byName['Fatima Al-Sayed'].reason], ['skipped', 'not_completed']);
    assert.equal(byName['Omar Haddad'], undefined, 'learners not enrolled are not touched');
    for (const o of result.body.outcomes.filter((x: any) => x.outcome === 'issued')) assert.match(o.serialNumber, /^WEST-\d{6}$/);
  });

  it('bulk issue validation: missing key / course -> 400, unknown course -> 404', async () => {
    assert.equal((await t.call('POST', '/api/certificates/bulk-issue', ALICE, { courseId: EAST_SAFETY })).status, 400);
    assert.equal((await t.call('POST', '/api/certificates/bulk-issue', ALICE, {}, { 'x-idempotency-key': 'k' })).status, 400);
    assert.equal((await t.call('POST', '/api/certificates/bulk-issue', ALICE, { courseId: 424242 }, { 'x-idempotency-key': 'k2' })).status, 404);
    // key via body is accepted too
    assert.equal((await t.call('POST', '/api/certificates/bulk-issue', ALICE, { courseId: EAST_SAFETY, idempotencyKey: 'op-1' })).status, 200);
  });

  it('A7 revocation audit: first request revokes + one event, repeat writes nothing', async () => {
    const target = await t.call('GET', '/api/certificates?status=ACTIVE&sortBy=serialNumber&order=asc&pageSize=50', ALICE);
    const id = target.body.items.at(-1).id; // a certificate issued by the bulk run above
    const auditBefore = t.count('SELECT COUNT(*) AS n FROM audit_events');
    const eventsBefore = (await t.call('GET', `/api/certificates/${id}`, ALICE)).body.certificate.auditEvents.length;

    const first = await t.call('POST', `/api/certificates/${id}/revoke`, ALICE, { reason: 'duplicate' });
    assert.equal(first.status, 200);
    assert.equal(first.body.alreadyRevoked, false);
    assert.equal(first.body.certificate.status, 'REVOKED');
    assert.equal(first.body.certificate.revokeReason, 'duplicate');
    assert.equal(first.body.certificate.auditEvents.length, eventsBefore + 1);
    assert.equal(t.count('SELECT COUNT(*) AS n FROM audit_events'), auditBefore + 1);

    const repeat = await t.call('POST', `/api/certificates/${id}/revoke`, ALICE, { reason: 'again' });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.body.alreadyRevoked, true);
    assert.equal(repeat.body.certificate.revokeReason, 'duplicate', 'original reason kept');
    assert.equal(t.count('SELECT COUNT(*) AS n FROM audit_events'), auditBefore + 1, 'no duplicate audit event');
  });

  it('list validation and pagination', async () => {
    assert.equal((await t.call('GET', '/api/certificates?sortBy=evil', ALICE)).status, 400);
    assert.equal((await t.call('GET', '/api/certificates?pageSize=101', ALICE)).status, 400);
    assert.equal((await t.call('GET', '/api/certificates?page=0', ALICE)).status, 400);
    assert.equal((await t.call('GET', '/api/certificates/abc', ALICE)).status, 400);
    const p1 = await t.call('GET', '/api/certificates?sortBy=serialNumber&order=asc&pageSize=3&page=1', ALICE);
    const p2 = await t.call('GET', '/api/certificates?sortBy=serialNumber&order=asc&pageSize=3&page=2', ALICE);
    assert.equal(p1.body.totalItems, 9);
    assert.equal(p1.body.totalPages, 3);
    assert.equal(p1.body.items.length, 3);
    assert(p2.body.items[0].serialNumber > p1.body.items[2].serialNumber, 'pages do not overlap');
    assert.equal((await t.call('GET', "/api/certificates?search=%25%20OR%201%3D1--", ALICE)).body.totalItems, 0, 'LIKE wildcards are escaped');
  });
});

describe('A6 export growth (scaled down)', () => {
  it('repeated exports are identical, match the list, and the list works while exporting', async () => {
    const t = await createTestApp();
    const adminId = 1;
    const base = Date.UTC(2025, 0, 1);
    transaction(t.db, () => {
      // 3,000 East certificates sharing 300 issue instants and 150 learner names (ties on both sort keys)
      for (let i = 0; i < 3000; i += 1) {
        const learnerId = Number(t.db.prepare('INSERT INTO learners (tenant_id, name) VALUES (?, ?) RETURNING id').get('east', `Load Learner ${String((i % 150) + 1).padStart(3, '0')}`)?.id);
        const issuedAt = new Date(base + Math.floor(i / 10) * 3_600_000);
        const cert = createCertificate(t.db, { tenantId: 'east', tenantTimezone: 'Australia/Sydney', courseId: EAST_SAFETY, learnerId, issuedAt, issuedByAdminId: adminId, bulkOperationId: null });
        recordAudit(t.db, { tenantId: 'east', certificateId: cert.id, action: 'ISSUED', occurredAt: issuedAt, actorAdminId: adminId, details: null });
      }
    });
    const query = 'search=Load%20Learner%2001&sortBy=issueDate&order=asc';
    const started = performance.now();
    const [a, b, list] = await Promise.all([
      t.call('GET', `/api/certificates/export.csv?${query}`, ALICE),
      t.call('GET', `/api/certificates/export.csv?${query}`, ALICE),
      t.call('GET', `/api/certificates?${query}&pageSize=5`, ALICE),
    ]);
    const elapsed = performance.now() - started;
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(list.status, 200, 'list request succeeds while exports run');
    assert.equal(a.text, b.text, 'rows with equal sort keys keep the same relative order on repeated exports');
    const rows = a.text.trim().split('\n').slice(1);
    assert.equal(rows.length, list.body.totalItems);
    assert.equal(rows.length, 200, 'names 010-019 x 20 learners each: every matching row is exported');
    assert(rows.every((r) => r.includes(',EAST-')), 'tenant isolation on export');
    const cells = rows.map((r) => r.split(','));
    for (let i = 1; i < cells.length; i += 1) assert(cells[i]!.slice(3).join(',') >= cells[i - 1]!.slice(3).join(','), 'ordered by tenant-local date/time');
    assert(elapsed < 10_000);
    await t.app.close();
  });
});

describe('issuance preview (dry-run of bulk issue)', () => {
  let t: TestApp;
  before(async () => { t = await createTestApp(); });
  after(async () => { await t.app.close(); });

  it('predicts exactly what bulk issue will do, then reflects the new state; tenant-scoped', async () => {
    const url = `/api/courses/${EAST_SAFETY}/issuance-preview`;
    const preview = await t.call('GET', url, ALICE);
    assert.equal(preview.status, 200);
    assert.deepEqual(preview.body.summary, { eligible: 4, alreadyCertified: 2, notCompleted: 2, total: 8 });

    const before = t.count('SELECT COUNT(*) AS n FROM certificates');
    const issued = await t.call('POST', '/api/certificates/bulk-issue', ALICE, { courseId: EAST_SAFETY }, { 'x-idempotency-key': 'preview-1' });
    assert.equal(issued.status, 201);
    assert.equal(issued.body.summary.issued, preview.body.summary.eligible, 'eligible in preview == issued');
    assert.equal(issued.body.summary.skipped, preview.body.summary.alreadyCertified + preview.body.summary.notCompleted);
    assert.equal(t.count('SELECT COUNT(*) AS n FROM certificates'), before + preview.body.summary.eligible);
    const outcomeByLearner = Object.fromEntries(
      issued.body.outcomes.map((o: any) => [o.learnerName, o.outcome === 'skipped' ? o.reason : 'eligible']), // issued learners are 'eligible' in the preview
    );
    for (const learner of preview.body.learners) assert.equal(outcomeByLearner[learner.learnerName], learner.eligibility);

    const after = await t.call('GET', url, ALICE);
    assert.deepEqual(after.body.summary, { eligible: 0, alreadyCertified: 6, notCompleted: 2, total: 8 });

    const cross = await t.call('GET', url, BOB);                 // East course as Bob
    const missing = await t.call('GET', '/api/courses/99999/issuance-preview', BOB);
    assert.equal(cross.status, 404);
    assert.deepEqual(cross.body, missing.body, 'non-revealing');
    assert.equal((await t.call('GET', '/api/courses/abc/issuance-preview', ALICE)).status, 400);
    assert.equal((await t.call('GET', url)).status, 401);
  });
});
