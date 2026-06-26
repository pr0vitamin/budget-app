import { validateSplit } from '@/lib/domain/split';

export type AllocationInput = { bucketId: string; amount: number };
export type ValidateResult = { ok: true } | { ok: false; error: string };

/**
 * Shared validation for writing allocations: every bucket is owned by the user
 * and the amounts sum to the transaction amount. `countOwned` returns how many
 * of the given bucket ids belong to the user (injected so this stays pure/
 * testable; callers pass a Prisma-backed counter).
 */
export async function validateAllocations(
  transactionAmount: number,
  allocations: AllocationInput[],
  countOwned: (bucketIds: string[]) => Promise<number>
): Promise<ValidateResult> {
  if (allocations.length === 0) return { ok: false, error: 'allocations required' };

  const uniqueIds = [...new Set(allocations.map((a) => a.bucketId))];
  const owned = await countOwned(uniqueIds);
  if (owned !== uniqueIds.length) return { ok: false, error: 'Unknown bucket' };

  const { valid, remaining } = validateSplit(transactionAmount, allocations);
  if (!valid) {
    return { ok: false, error: `Allocations must sum to the transaction amount; remaining ${remaining}` };
  }
  return { ok: true };
}
