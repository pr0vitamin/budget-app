export type TransactionKind = 'income' | 'expense' | 'transfer';

/**
 * Auto-classify a transaction's kind from its signed amount: positive = income,
 * else expense. We deliberately do NOT auto-detect transfers from the bank's
 * type (e.g. Akahu `TRANSFER` / `STANDING ORDER`) — most such transactions are
 * real budgeted activity (rent paid by standing order, scheduled bills), and
 * blanket-excluding them hid genuine spending. The user marks the genuine
 * account-to-account / credit-card transfers manually via the reclassify action
 * (see Transaction.kind / Transaction.isReclassified), and that override is
 * preserved across syncs.
 */
export function classifyKind(amount: number): TransactionKind {
  return amount > 0 ? 'income' : 'expense';
}
