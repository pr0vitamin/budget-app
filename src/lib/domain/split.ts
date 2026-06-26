const round2 = (n: number): number => Math.round(n * 100) / 100;

export interface DraftAllocation {
  bucketId: string;
  amount: number | null; // null = not yet entered
}

/**
 * When exactly one bucket in the split has no amount entered, return that
 * bucket filled with the remaining amount. Otherwise return null (ambiguous
 * or already complete). Used to auto-fill the last bucket in a split.
 */
export function computeAutoRemainder(
  transactionAmount: number,
  drafts: DraftAllocation[]
): { bucketId: string; amount: number } | null {
  const unentered = drafts.filter((d) => d.amount === null);
  if (unentered.length !== 1) return null;

  const enteredTotal = drafts.reduce((s, d) => s + (d.amount ?? 0), 0);
  const remainder = round2(transactionAmount - enteredTotal);
  return { bucketId: unentered[0].bucketId, amount: remainder };
}

/**
 * Validate that a set of allocation amounts sums to the transaction amount,
 * within a one-cent tolerance for floating-point noise.
 */
export function validateSplit(
  transactionAmount: number,
  allocations: { amount: number }[]
): { valid: boolean; remaining: number } {
  const total = allocations.reduce((s, a) => s + a.amount, 0);
  const remaining = round2(transactionAmount - total);
  return { valid: Math.abs(remaining) < 0.01, remaining };
}

/**
 * Resolve draft allocation rows (amounts entered as positive magnitudes, one
 * row optionally left null for auto-remainder) into signed allocation amounts
 * matching the transaction's sign, and report whether they sum to the amount.
 * Shared by the allocate modal and the add-transaction form.
 */
export function resolveAllocations(
  transactionAmount: number,
  rows: DraftAllocation[]
): { signedRows: { bucketId: string; amount: number }[]; valid: boolean; remaining: number } {
  const sign = (n: number): number => (transactionAmount < 0 ? -Math.abs(n) : Math.abs(n));
  const signedDrafts: DraftAllocation[] = rows.map((r) => ({
    bucketId: r.bucketId,
    amount: r.amount === null ? null : sign(r.amount),
  }));
  const auto = computeAutoRemainder(transactionAmount, signedDrafts);

  const filled = signedDrafts.map((d) =>
    d.amount === null && auto && d.bucketId === auto.bucketId
      ? { bucketId: d.bucketId, amount: auto.amount }
      : d
  );
  const signedRows = filled.filter(
    (r): r is { bucketId: string; amount: number } => !!r.bucketId && r.amount !== null && r.amount !== 0
  );
  const { valid, remaining } = validateSplit(transactionAmount, signedRows);
  return { signedRows, valid, remaining };
}
