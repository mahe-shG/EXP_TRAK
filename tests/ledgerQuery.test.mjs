import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LedgerQuerySpec } from '../src/db/ledgerQuery.ts';

describe('LedgerQuerySpec validation', () => {
  it('accepts valid expense queries and canonicalizes category case', () => {
    const parsed = LedgerQuerySpec.safeParse({
      target: 'EXPENSES',
      type: 'expense',
      category: 'food',
      paymentMode: 'UPI',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      groupBy: 'category',
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.target, 'expenses');
      assert.equal(parsed.data.category, 'Food');
      assert.equal(parsed.data.paymentMode, 'upi');
    }
  });

  it('rejects unknown categories, invalid dates, and bad targets', () => {
    assert.equal(
      LedgerQuerySpec.safeParse({
        target: 'expenses',
        category: 'Spaceships',
        groupBy: 'none',
      }).success,
      false
    );
    assert.equal(
      LedgerQuerySpec.safeParse({
        target: 'expenses',
        startDate: '2026-02-30',
        groupBy: 'none',
      }).success,
      false
    );
    assert.equal(
      LedgerQuerySpec.safeParse({
        target: 'crypto',
        groupBy: 'none',
      }).success,
      false
    );
  });
});
