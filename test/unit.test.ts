import { describe, it } from 'node:test';
import { toTenantLocal } from '../src/lib/tz.ts';
import { csvField, csvLine } from '../src/lib/csv.ts';
import { assert } from './helpers.ts';

describe('toTenantLocal (tenant-local calendar date, DST-aware)', () => {
  it('renders the same UTC instant in two tenant zones (A5)', () => {
    const east = toTenantLocal('2026-01-10T13:30:00Z', 'Australia/Sydney');
    const west = toTenantLocal('2026-01-10T13:30:00Z', 'Australia/Perth');
    assert.deepEqual([east.date, east.time, east.offset], ['2026-01-11', '00:30', '+11:00']);
    assert.deepEqual([west.date, west.time, west.offset], ['2026-01-10', '21:30', '+08:00']);
  });

  it('follows Sydney DST transitions (AEDT +11 <-> AEST +10)', () => {
    // 2026-04-05 03:00 AEDT (= 2026-04-04T16:00Z) -> 02:00 AEST (clocks back one hour)
    assert.deepEqual([toTenantLocal('2026-04-04T15:30:00Z', 'Australia/Sydney').dateTime, toTenantLocal('2026-04-04T15:30:00Z', 'Australia/Sydney').offset], ['2026-04-05 02:30', '+11:00']);
    assert.deepEqual([toTenantLocal('2026-04-04T16:30:00Z', 'Australia/Sydney').dateTime, toTenantLocal('2026-04-04T16:30:00Z', 'Australia/Sydney').offset], ['2026-04-05 02:30', '+10:00'], 'the repeated hour');
    assert.equal(toTenantLocal('2026-04-04T17:30:00Z', 'Australia/Sydney').dateTime, '2026-04-05 03:30');
    // 2026-10-04 02:00 AEST (= 2026-10-03T16:00Z) -> 03:00 AEDT (clocks forward, 02:30 does not exist)
    assert.equal(toTenantLocal('2026-10-03T15:30:00Z', 'Australia/Sydney').dateTime, '2026-10-04 01:30');
    assert.equal(toTenantLocal('2026-10-03T15:30:00Z', 'Australia/Sydney').offset, '+10:00');
    assert.equal(toTenantLocal('2026-10-03T16:30:00Z', 'Australia/Sydney').dateTime, '2026-10-04 03:30');
    assert.equal(toTenantLocal('2026-10-03T16:30:00Z', 'Australia/Sydney').offset, '+11:00');
  });

  it('renders midnight as 00:mm (no 24:00) and rejects invalid input', () => {
    assert.equal(toTenantLocal('2026-01-10T13:00:00Z', 'Australia/Sydney').time, '00:00');
    assert.throws(() => toTenantLocal('not a date', 'Australia/Sydney'));
    assert.throws(() => toTenantLocal('2026-01-10T13:00:00Z', 'Mars/Olympus_Mons'));
  });
});

describe('csv escaping', () => {
  it('quotes commas, quotes and newlines; neutralises spreadsheet formulas; keeps plain values verbatim', () => {
    assert.equal(csvField('Alex Lee'), 'Alex Lee');
    assert.equal(csvField('Doe, Jane'), '"Doe, Jane"');
    assert.equal(csvField('say "hi"'), '"say ""hi"""');
    assert.equal(csvField('a\nb'), '"a\nb"');
    assert.equal(csvField('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
    assert.equal(csvField('-5'), "'-5");
    assert.equal(csvField(null), '');
    assert.equal(csvLine(['Alex Lee', 'Safety 101', 'EAST-000002', '2026-01-11', '2026-01-11 00:30']), 'Alex Lee,Safety 101,EAST-000002,2026-01-11,2026-01-11 00:30');
  });
});
