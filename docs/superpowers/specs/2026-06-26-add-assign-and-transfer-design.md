# Add-and-assign transactions, and excluding credit-card payments

_Date: 2026-06-26 · Extends the sync/ledger design in `2026-06-01-budget-app-rebuild-design.md` (see its §4 data model and §8 sync)._

## Motivation

The user has started using a credit card that **cannot** be synced via Akahu. They will record
each card purchase **manually** so it stays separate and itemised against a cat. Two friction points
follow from this:

1. **Add and assign are separate actions.** Adding a manual transaction creates an unallocated row;
   assigning it to a cat is a second trip through the allocate screen. The user wants to assign
   (including splitting across cats) **while** adding.
2. **The monthly card-bill payment double-counts.** Once a month the card is paid off from the bank
   account, and that payment **does** sync. Since the individual purchases are already itemised, the
   bill payment must not also count against the budget — otherwise the same spending lands twice.

## Decisions (from brainstorming)

- The bill payment is **kept but excluded** — reclassified as a `transfer` — rather than deleted.
  `transfer` is already excluded from all budget math, and a user `kind` override already survives
  re-sync, so no delete/tombstone mechanism is needed.
- Add-time assignment supports the **full split** experience (auto-remainder, multiple cats), not
  just a single cat.
- The split editor is **extracted into one shared component** reused by the allocate screen and the
  add form; the create endpoint accepts allocations and writes atomically. No duplicated split logic.

---

## Feature 1 — Exclude the card-bill payment (mark as transfer)

### Rationale

Paying off the card moves money that was already itemised as individual expenses, so the synced bank
payment is a **transfer**, not new spending. The existing model already makes `transfer` invisible to
the budget:

- **Available to Budget** aggregates only `kind: 'income'` transactions.
- **Bucket balance / spending** derive only from `Allocation` rows.
- **Inbox / “needs allocating”** counts only unallocated `kind: 'expense'`.
- The sync update path writes `kind: undefined` (never overwrites the user's `kind`), so a manual
  reclassification **persists across re-syncs**.

So marking the payment `transfer` removes it from every calculation and it stays removed. (The bank
*account* balance from Akahu still reflects the payment leaving — that is account state, separate from
envelope math, and is correct.)

### Changes

- **API client:** add `api.updateTransaction(id, { kind })` calling the existing
  `PATCH /api/transactions/:id` (already accepts `kind` and sets `isReclassified`).
- **PATCH endpoint:** when `kind` transitions **to** `transfer`, also delete that transaction's
  allocations in the same write. A bill payment won't have any, but this guarantees a transfer can
  never contribute to a bucket. (Reclassifying away from `transfer` does nothing special.)
- **UI — `AllocationModal`:** for an expense, add an **“Exclude from budget (transfer)”** action;
  for a transfer, the inverse **“Treat as expense”**. Reclassifying closes the modal and invalidates
  the overview / inbox / transactions caches.
- **UI — `TransactionList`:** a gray **“Transfer”** badge for `kind: 'transfer'`; transfers are not
  shown as unallocated/needing attention.

### Edge cases

- A transfer needs no allocation and is never surfaced in the inbox.
- The action is reversible (transfer ⇄ expense). Switching back to expense leaves it unallocated
  (the user can then allocate it normally).

---

## Feature 2 — Add and assign in one step (with full split)

### Architecture

Extract the split UI from `AllocationModal` into a self-contained **`AllocationEditor`** and reuse it.

**`AllocationEditor`** (`src/components/transactions/AllocationEditor.tsx`)
- **Props:** `amount` (signed number), `buckets` (id/name/group/color/balance), `value`
  (`DraftAllocation[]`), `onChange(value)`. Optional `onValidityChange(valid, remaining)`.
- **Owns:** single-cat mode (with cat search), split mode (add/remove rows), auto-remainder via
  `computeAutoRemainder`, and the live “Remaining” indicator via `validateSplit`.
- **Knows nothing about transaction ids** — amount + cats in, allocation rows + validity out. This is
  the unit boundary: it can be understood and tested without either consumer.

**`AllocationModal`** becomes a thin wrapper around `AllocationEditor`: it keeps the income/transfer
detail views, the create-rule checkbox, and the “mark as transfer” action (Feature 1), and on save
calls the existing `POST /api/transactions/:id/allocate`.

**`TransactionForm`** renders `AllocationEditor` when **Expense** is selected. Assigning is
**optional** — submitting with no allocations creates an unassigned transaction (today's behaviour).
On submit it sends fields **plus** allocations in one request. (Income/transfer show no editor.)

**`POST /api/transactions`** gains an optional `allocations: { bucketId, amount }[]`:
- absent → create an unallocated transaction (unchanged).
- present → validate **all buckets are owned** and the split **sums to the amount**, then create the
  transaction **and** its allocations inside one `prisma.$transaction` (atomic — never a half-created
  unallocated row).

**Shared validation.** Both endpoints must enforce the same rule: every bucket is owned by the user
and the amounts sum to the transaction amount. The pure sum check already exists as `validateSplit`
in `src/lib/domain/split.ts` (keep it there). The ownership check is DB-bound, so extract a small
**server-side** helper (e.g. `src/lib/transactions/validateAllocations.ts`) that both the allocate
endpoint and `POST /api/transactions` call — it runs the owned-bucket count and reuses `validateSplit`
— so the rule lives in exactly one place.

### Data flow (add an expense split across two cats)

```
TransactionForm (amount / merchant / date + AllocationEditor)
  → POST /api/transactions { amount, date, merchant?, kind, allocations: [...] }
  → validate (owned buckets, sum) → prisma.$transaction([create txn, createMany allocations])
  → invalidate overview / inbox / transactions caches → close
```

### Error handling & edges

- If the user starts assigning but rows don't sum, the **Add** button is blocked and the “Remaining”
  indicator shows the gap (same rule as the allocate screen). Auto-remainder fills a single empty row.
- Server re-validates (defense in depth) and returns 400 on unowned bucket or unbalanced split; the
  client mirrors the rule so this is rarely hit.
- Atomic create: any failure rolls back — no orphaned transaction.

---

## Out of scope

- Deleting/tombstoning synced transactions (chose transfer instead).
- Auto-classifying card payments as transfers (the user marks each month's payment manually; a
  rule-based auto-transfer could be a later enhancement).
- Splitting at add-time for income or transfers (only expenses are assignable).

## Testing

- `split.ts` (`computeAutoRemainder`, `validateSplit`) is already unit-tested and now backs both
  flows; add a unit test for the extracted owned-buckets + sum assertion helper.
- Component test for `AllocationEditor` (mirroring `AllocationModal.test.tsx`): single-cat select,
  split add/remove, auto-remainder fill, blocked-when-unbalanced.
- API test for `POST /api/transactions` with allocations: rejects unowned bucket / unbalanced split,
  creates transaction + allocations atomically on success.
- Confirm a `transfer` is excluded from inbox count and Available-to-Budget (existing domain tests
  cover the aggregation; add an explicit transfer-exclusion assertion if missing).
