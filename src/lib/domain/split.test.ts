import { describe, it, expect } from 'vitest';
import { computeAutoRemainder, validateSplit, resolveAllocations } from './split';

describe('computeAutoRemainder', () => {
  it('returns the remainder for the single unentered bucket', () => {
    // $12.90 total, Pet entered $4.50, Groceries unentered
    const result = computeAutoRemainder(-12.9, [
      { bucketId: 'pet', amount: -4.5 },
      { bucketId: 'groceries', amount: null },
    ]);
    expect(result).toEqual({ bucketId: 'groceries', amount: -8.4 });
  });

  it('returns null when two or more buckets are unentered', () => {
    const result = computeAutoRemainder(-12.9, [
      { bucketId: 'pet', amount: null },
      { bucketId: 'groceries', amount: null },
    ]);
    expect(result).toBeNull();
  });

  it('returns null when every bucket already has an amount', () => {
    const result = computeAutoRemainder(-12.9, [
      { bucketId: 'pet', amount: -4.5 },
      { bucketId: 'groceries', amount: -8.4 },
    ]);
    expect(result).toBeNull();
  });
});

describe('validateSplit', () => {
  it('accepts allocations that sum to the transaction amount', () => {
    expect(validateSplit(-12.9, [{ amount: -4.5 }, { amount: -8.4 }])).toEqual({
      valid: true,
      remaining: 0,
    });
  });

  it('reports the remaining amount when under-allocated', () => {
    expect(validateSplit(-12.9, [{ amount: -4.5 }])).toEqual({
      valid: false,
      remaining: -8.4,
    });
  });

  it('tolerates floating-point noise within a cent', () => {
    expect(validateSplit(-10, [{ amount: -3.33 }, { amount: -3.33 }, { amount: -3.34 }]).valid).toBe(
      true
    );
  });
});

describe('resolveAllocations', () => {
  it('signs amounts to match an expense and auto-fills a single empty row', () => {
    const res = resolveAllocations(-12.9, [
      { bucketId: 'a', amount: 5 },
      { bucketId: 'b', amount: null },
    ]);
    expect(res.valid).toBe(true);
    expect(res.signedRows).toEqual([
      { bucketId: 'a', amount: -5 },
      { bucketId: 'b', amount: -7.9 },
    ]);
  });

  it('drops empty/zero rows and reports invalid when the rest do not sum', () => {
    const res = resolveAllocations(-20, [
      { bucketId: 'a', amount: 5 },
      { bucketId: '', amount: null },
    ]);
    expect(res.signedRows).toEqual([{ bucketId: 'a', amount: -5 }]);
    expect(res.valid).toBe(false);
    expect(res.remaining).toBeCloseTo(-15, 2);
  });

  it('signs amounts positive for income', () => {
    const res = resolveAllocations(30, [{ bucketId: 'a', amount: 30 }]);
    expect(res.signedRows).toEqual([{ bucketId: 'a', amount: 30 }]);
    expect(res.valid).toBe(true);
  });

  it('does not auto-fill when two or more rows are empty (ambiguous remainder)', () => {
    const res = resolveAllocations(-20, [
      { bucketId: 'a', amount: 5 },
      { bucketId: 'b', amount: null },
      { bucketId: 'c', amount: null },
    ]);
    // No single empty row → no auto-fill; both null rows are dropped.
    expect(res.signedRows).toEqual([{ bucketId: 'a', amount: -5 }]);
    expect(res.valid).toBe(false);
    expect(res.remaining).toBeCloseTo(-15, 2);
  });
});
