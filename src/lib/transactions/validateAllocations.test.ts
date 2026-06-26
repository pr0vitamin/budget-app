import { describe, it, expect } from 'vitest';
import { validateAllocations } from './validateAllocations';

const ok = (n: number) => Promise.resolve(n); // stub for owned-bucket count

describe('validateAllocations', () => {
  it('returns ok for owned buckets that sum to the amount', async () => {
    const res = await validateAllocations(-20, [
      { bucketId: 'a', amount: -12 },
      { bucketId: 'b', amount: -8 },
    ], () => ok(2));
    expect(res.ok).toBe(true);
  });

  it('rejects an unowned bucket', async () => {
    const res = await validateAllocations(-20, [{ bucketId: 'a', amount: -20 }], () => ok(0));
    expect(res).toEqual({ ok: false, error: 'Unknown bucket' });
  });

  it('rejects when allocations do not sum to the amount', async () => {
    const res = await validateAllocations(-20, [{ bucketId: 'a', amount: -5 }], () => ok(1));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/sum/i);
  });

  it('rejects an empty allocation list', async () => {
    const res = await validateAllocations(-20, [], () => ok(0));
    expect(res).toEqual({ ok: false, error: 'allocations required' });
  });
});
