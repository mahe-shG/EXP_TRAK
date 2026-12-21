import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeEditedFields,
  prepareSelectedItems,
  toEditableItem,
} from '../src/utils/quickAdd.ts';

describe('quickAdd utils', () => {
  it('converts parsed quick entries into editable items and validates paise', () => {
    const parsed = {
      type: 'expense',
      amountPaise: 4550,
      category: 'Food',
      paymentMode: 'upi',
      personName: null,
      date: '2026-12-21',
      note: 'Tea and snack',
    };
    const item = toEditableItem(parsed, 0);
    assert.equal(item.amountText, '45.50');

    const ok = prepareSelectedItems([item]);
    assert.equal(ok.error, null);
    assert.equal(ok.prepared[0].amountPaise, 4550);
    assert.deepEqual(computeEditedFields(item, ok.prepared[0]), []);

    item.amountText = '50';
    const edited = prepareSelectedItems([item]);
    assert.equal(edited.error, null);
    assert.deepEqual(computeEditedFields(item, edited.prepared[0]), ['amount']);
  });

  it('rejects empty selection, invalid dates, and missing loan person names', () => {
    const loan = toEditableItem(
      {
        type: 'lent',
        amountPaise: 50000,
        category: 'Other',
        paymentMode: null,
        personName: null,
        date: '2026-12-21',
        note: null,
      },
      0
    );
    assert.match(prepareSelectedItems([loan]).error ?? '', /person name/);

    loan.selected = false;
    assert.match(prepareSelectedItems([loan]).error ?? '', /at least one/);
  });

  it('defaults unspecified expense/income paymentMode to upi and keeps loans null', () => {
    const expense = toEditableItem(
      {
        type: 'expense',
        amountPaise: 2000,
        category: 'Food',
        paymentMode: null,
        personName: null,
        date: '2026-12-21',
        note: 'Chai',
      },
      0
    );
    assert.equal(expense.paymentMode, 'upi');

    const loan = toEditableItem(
      {
        type: 'lent',
        amountPaise: 50000,
        category: 'Other',
        paymentMode: 'cash',
        personName: 'Rahul',
        date: '2026-12-21',
        note: null,
      },
      1
    );
    assert.equal(loan.paymentMode, null);
  });
});
