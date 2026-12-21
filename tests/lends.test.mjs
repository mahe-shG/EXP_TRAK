import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addRepayment,
  createLend,
  deleteLend,
  settleLend,
} from '../src/db/lends.ts';

function createMockDb() {
  let nextPersonId = 1;
  let nextLendId = 1;
  let nextRepaymentId = 1;

  const people = [];
  const lends = [];
  const repayments = [];

  const db = {
    async withTransactionAsync(fn) {
      await fn();
    },
    async getFirstAsync(sql, params = []) {
      if (sql.includes('FROM people WHERE LOWER(name)')) {
        const needle = String(params[0]).toLowerCase();
        return people.find((p) => p.name.toLowerCase() === needle) ?? null;
      }
      if (sql.includes('FROM lends WHERE id = ?')) {
        const id = Number(params[0]);
        return lends.find((l) => l.id === id) ?? null;
      }
      if (sql.includes('paid_total FROM repayments')) {
        const lendId = Number(params[0]);
        const paid_total = repayments
          .filter((r) => r.lend_id === lendId)
          .reduce((sum, r) => sum + r.amount, 0);
        return { paid_total };
      }
      throw new Error(`Unhandled getFirstAsync: ${sql}`);
    },
    async runAsync(sql, params = []) {
      if (sql.startsWith('INSERT INTO people')) {
        const id = nextPersonId++;
        people.push({ id, name: String(params[0]) });
        return { lastInsertRowId: id, changes: 1 };
      }
      if (sql.startsWith('INSERT INTO lends')) {
        const id = nextLendId++;
        lends.push({
          id,
          person_id: Number(params[0]),
          direction: params[1],
          amount: Number(params[2]),
          note: params[3] ?? null,
          date: String(params[4]),
          due_date: params[5] ?? null,
          status: 'pending',
          waived_amount: 0,
          settled_at: null,
        });
        return { lastInsertRowId: id, changes: 1 };
      }
      if (sql.startsWith('INSERT INTO repayments')) {
        const id = nextRepaymentId++;
        repayments.push({
          id,
          lend_id: Number(params[0]),
          amount: Number(params[1]),
          date: String(params[2]),
        });
        return { lastInsertRowId: id, changes: 1 };
      }
      if (sql.includes('UPDATE lends') && sql.includes('waived_amount = 0')) {
        const lend = lends.find((l) => l.id === Number(params[1]));
        if (lend) {
          lend.status = 'settled';
          lend.waived_amount = 0;
          lend.settled_at = String(params[0]);
        }
        return { lastInsertRowId: 0, changes: lend ? 1 : 0 };
      }
      if (sql.includes('UPDATE lends') && sql.includes('waived_amount = ?')) {
        const lend = lends.find((l) => l.id === Number(params[2]));
        if (lend) {
          lend.status = 'settled';
          lend.waived_amount = Number(params[0]);
          lend.settled_at = String(params[1]);
        }
        return { lastInsertRowId: 0, changes: lend ? 1 : 0 };
      }
      if (sql.startsWith('DELETE FROM repayments WHERE lend_id')) {
        const lendId = Number(params[0]);
        for (let i = repayments.length - 1; i >= 0; i--) {
          if (repayments[i].lend_id === lendId) repayments.splice(i, 1);
        }
        return { lastInsertRowId: 0, changes: 1 };
      }
      if (sql.startsWith('DELETE FROM lends WHERE id')) {
        const lendId = Number(params[0]);
        const idx = lends.findIndex((l) => l.id === lendId);
        if (idx >= 0) lends.splice(idx, 1);
        return { lastInsertRowId: 0, changes: idx >= 0 ? 1 : 0 };
      }
      throw new Error(`Unhandled runAsync: ${sql}`);
    },
  };

  return { db, people, lends, repayments };
}

describe('lends domain logic', () => {
  it('handles partial repayment, prevents overpayment, and auto-settles at 0', async () => {
    const { db } = createMockDb();
    const { lendId } = await createLend(db, {
      personName: 'Rahul',
      direction: 'lent',
      amount: 100000,
      date: '2026-12-01',
    });

    const partial = await addRepayment(db, {
      lendId,
      amount: 40000,
      date: '2026-12-05',
    });
    assert.deepEqual(partial, { pendingAmount: 60000, status: 'pending' });

    await assert.rejects(
      () => addRepayment(db, { lendId, amount: 70000, date: '2026-12-06' }),
      /remaining pending amount/
    );

    const finalPay = await addRepayment(db, {
      lendId,
      amount: 60000,
      date: '2026-12-10',
    });
    assert.deepEqual(finalPay, { pendingAmount: 0, status: 'settled' });
  });

  it('records waived amount on early settle and stays idempotent', async () => {
    const { db, lends } = createMockDb();
    const { lendId } = await createLend(db, {
      personName: 'Aman',
      direction: 'lent',
      amount: 50000,
      date: '2026-12-01',
    });
    await addRepayment(db, { lendId, amount: 20000, date: '2026-12-03' });

    const settled = await settleLend(db, lendId);
    assert.deepEqual(settled, { waivedAmount: 30000, status: 'settled' });
    assert.equal(lends[0].waived_amount, 30000);

    const again = await settleLend(db, lendId);
    assert.equal(again.status, 'settled');
    assert.equal(again.waivedAmount, 30000);
  });

  it('deletes child repayments before deleting a lend', async () => {
    const { db, lends, repayments } = createMockDb();
    const { lendId } = await createLend(db, {
      personName: 'Neha',
      direction: 'borrowed',
      amount: 25000,
      date: '2026-12-01',
    });
    await addRepayment(db, { lendId, amount: 10000, date: '2026-12-02' });

    await deleteLend(db, lendId);
    assert.equal(lends.length, 0);
    assert.equal(repayments.length, 0);
  });
});
