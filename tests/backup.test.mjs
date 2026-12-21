import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { backupPayloadSchema } from '../src/services/backupSchemas.ts';

describe('backupPayloadSchema validation', () => {
  it('accepts a valid v2 backup payload and preserves integer paise', () => {
    const payload = {
      schemaVersion: 2,
      exportedAt: '2026-12-21T00:00:00.000Z',
      app: 'EXP_TRAK',
      tables: {
        expenses: [
          {
            id: 1,
            amount: 4500,
            type: 'expense',
            category: 'Food',
            note: 'Chai',
            payment_mode: 'upi',
            date: '2026-12-21',
            created_at: '2026-12-21T08:00:00.000Z',
          },
        ],
        people: [{ id: 1, name: 'Rahul' }],
        lends: [
          {
            id: 1,
            person_id: 1,
            direction: 'lent',
            amount: 50000,
            note: null,
            date: '2026-12-01',
            due_date: '2026-12-30',
            status: 'pending',
            waived_amount: 0,
            settled_at: null,
          },
        ],
        repayments: [],
        budgets: [],
        recurring_rules: [],
        settings: [{ key: 'theme_mode', value: 'dark' }],
        category_corrections: [],
        ai_log: [],
      },
    };

    const result = backupPayloadSchema.safeParse(payload);
    assert.equal(result.success, true);
    if (result.success) {
      assert.equal(result.data.tables.expenses[0].amount, 4500);
      assert.equal(result.data.tables.lends[0].waived_amount, 0);
    }
  });

  it('defaults missing v2 tables and columns for v1 backups', () => {
    const v1Payload = {
      schemaVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      app: 'EXP_TRAK',
      tables: {
        expenses: [],
        people: [{ id: 1, name: 'Aman' }],
        lends: [
          {
            id: 1,
            person_id: 1,
            direction: 'lent',
            amount: 10000,
            note: null,
            date: '2026-01-01',
            due_date: null,
            status: 'pending',
          },
        ],
        repayments: [],
        settings: [],
        category_corrections: [],
      },
    };

    const result = backupPayloadSchema.safeParse(v1Payload);
    assert.equal(result.success, true);
    if (result.success) {
      assert.deepEqual(result.data.tables.budgets, []);
      assert.deepEqual(result.data.tables.recurring_rules, []);
      assert.deepEqual(result.data.tables.ai_log, []);
      assert.equal(result.data.tables.lends[0].waived_amount, 0);
      assert.equal(result.data.tables.lends[0].settled_at, null);
    }
  });

  it('rejects float amounts and wrong app identifiers', () => {
    const badAmount = {
      schemaVersion: 2,
      exportedAt: '2026-12-21T00:00:00.000Z',
      app: 'EXP_TRAK',
      tables: {
        expenses: [
          {
            id: 1,
            amount: 45.5,
            type: 'expense',
            category: 'Food',
            note: null,
            payment_mode: 'upi',
            date: '2026-12-21',
            created_at: '2026-12-21T08:00:00.000Z',
          },
        ],
        people: [],
        lends: [],
        repayments: [],
        settings: [],
        category_corrections: [],
      },
    };
    assert.equal(backupPayloadSchema.safeParse(badAmount).success, false);
    assert.equal(
      backupPayloadSchema.safeParse({ ...badAmount, app: 'OTHER' }).success,
      false
    );
  });
});
