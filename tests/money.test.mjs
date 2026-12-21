import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatCompactINR, formatINR, toPaise } from '../src/utils/money.ts';

describe('money utils', () => {
  it('converts rupees to integer paise without floating-point drift', () => {
    assert.equal(toPaise(0), 0);
    assert.equal(toPaise(12.5), 1250);
    assert.equal(toPaise(19.99), 1999);
    assert.equal(toPaise(100.1 + 0.2), 10030);
    assert.equal(toPaise(Number.NaN), 0);
    assert.equal(toPaise(Number.POSITIVE_INFINITY), 0);
  });

  it('formats INR with Indian digit grouping and Unicode minus', () => {
    assert.equal(formatINR(0), '₹0.00');
    assert.equal(formatINR(500), '₹5.00');
    assert.equal(formatINR(123456), '₹1,234.56');
    assert.equal(formatINR(12345600), '₹1,23,456.00');
    assert.equal(formatINR(1000000000), '₹1,00,00,000.00');
    assert.equal(formatINR(-12345600), '−₹1,23,456.00');
  });

  it('formats compact INR with K/L/Cr suffixes and Unicode minus', () => {
    assert.equal(formatCompactINR(0), '₹0');
    assert.equal(formatCompactINR(95000), '₹950');
    assert.equal(formatCompactINR(120000), '₹1.2K');
    assert.equal(formatCompactINR(15000000), '₹1.5L');
    assert.equal(formatCompactINR(2300000000), '₹2.3Cr');
    assert.equal(formatCompactINR(-120000), '−₹1.2K');
    assert.equal(formatCompactINR(Number.NaN), '₹0');
  });
});
