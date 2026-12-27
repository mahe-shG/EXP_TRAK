import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractJsonObject,
  extractJsonPayload,
  normalizeQuickEntryEnvelope,
  normalizeRupeeNumber,
} from '../src/utils/aiParse.ts';

describe('aiParse utils', () => {
  it('coerces rupee strings with symbols and commas into numbers', () => {
    assert.equal(normalizeRupeeNumber(250), 250);
    assert.equal(normalizeRupeeNumber('250'), 250);
    assert.equal(normalizeRupeeNumber('₹1,250.50'), 1250.5);
    assert.equal(normalizeRupeeNumber('  ₹ 99 '), 99);
    assert.equal(normalizeRupeeNumber(''), '');
    assert.equal(normalizeRupeeNumber('abc'), 'abc');
  });

  it('extracts JSON objects and arrays from fenced or prose-wrapped output', () => {
    assert.equal(
      extractJsonPayload('```json\n{"items":[{"type":"expense"}]}\n```'),
      '{"items":[{"type":"expense"}]}'
    );
    assert.equal(
      extractJsonPayload('Sure! Here you go: [{"type":"expense"}] Thanks.'),
      '[{"type":"expense"}]'
    );
    assert.equal(
      extractJsonObject('Result:\n```json\n{"target":"expenses"}\n```'),
      '{"target":"expenses"}'
    );
    assert.equal(
      extractJsonObject('Answer is {"message":"Hey there"} ok'),
      '{"message":"Hey there"}'
    );
  });

  it('wraps raw arrays and single entry objects into an items envelope', () => {
    const single = { type: 'expense', amountRupees: 40 };
    assert.deepEqual(normalizeQuickEntryEnvelope(single), { items: [single] });
    assert.deepEqual(normalizeQuickEntryEnvelope([single]), { items: [single] });
    assert.deepEqual(normalizeQuickEntryEnvelope({ items: [single] }), {
      items: [single],
    });
    assert.deepEqual(normalizeQuickEntryEnvelope({ foo: 'bar' }), {
      foo: 'bar',
    });
  });
});
