import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDaysISO,
  isOverdue,
  isValidISODate,
  parseISOStrict,
  shiftMonthISO,
  todayISO,
} from '../src/utils/dates.ts';

describe('date utils', () => {
  it('validates strict YYYY-MM-DD dates and rejects impossible ones', () => {
    assert.ok(parseISOStrict('2026-12-21'));
    assert.ok(parseISOStrict('2024-02-29'));
    assert.equal(parseISOStrict('2026-02-29'), null);
    assert.equal(parseISOStrict('2026-02-30'), null);
    assert.equal(parseISOStrict('21-12-2026'), null);
    assert.equal(parseISOStrict('2026-1-5'), null);
    assert.equal(isValidISODate('2026-13-01'), false);
    assert.equal(isValidISODate('2026-04-30'), true);
  });

  it('computes overdue flags strictly against local todayISO', () => {
    assert.equal(isOverdue(null), false);
    assert.equal(isOverdue(undefined), false);
    assert.equal(isOverdue('invalid'), false);
    assert.equal(isOverdue(todayISO()), false);
    assert.equal(isOverdue(addDaysISO(-1)), true);
    assert.equal(isOverdue(addDaysISO(1)), false);
  });

  it('adds days and shifts months safely across year boundaries', () => {
    assert.equal(addDaysISO(7, '2026-12-28'), '2027-01-04');
    assert.equal(addDaysISO(-2, '2026-03-01'), '2026-02-27');
    assert.equal(shiftMonthISO('2026-12', 1), '2027-01');
    assert.equal(shiftMonthISO('2026-01', -1), '2025-12');
    assert.throws(() => shiftMonthISO('2026-13', 1));
  });
});
