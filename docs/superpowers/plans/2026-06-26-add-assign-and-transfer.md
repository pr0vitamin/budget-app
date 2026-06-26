# Add-and-assign transactions + transfer exclusion — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user (1) exclude the synced credit-card bill payment from the budget by marking it a `transfer`, and (2) add a manual transaction and assign it to cats (with full split) in a single step.

**Architecture:** Feature 1 reuses the existing `transfer` kind (already excluded from all budget math and preserved across re-sync) — only UI/endpoint glue is needed. Feature 2 extracts the split UI from `AllocationModal` into a shared `AllocationEditor`, adds a pure `resolveAllocations` helper and a shared server-side `validateAllocations`, and extends `POST /api/transactions` to create a transaction and its allocations atomically.

**Tech Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Prisma 7 · TanStack Query · Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-06-26-add-assign-and-transfer-design.md`

---

## File structure

| File | Responsibility | Change |
|------|----------------|--------|
| `src/app/api/transactions/[id]/route.ts` | PATCH clears allocations when kind→transfer | Modify |
| `src/components/transactions/TransactionList.tsx` | "Transfer" badge; transfer not shown as unallocated | Modify |
| `src/components/transactions/AllocationModal.tsx` | Transfer actions; use `AllocationEditor` + `resolveAllocations` | Modify |
| `src/lib/domain/split.ts` | Add pure `resolveAllocations` | Modify |
| `src/lib/domain/split.test.ts` | Tests for `resolveAllocations` | Modify |
| `src/components/transactions/AllocationEditor.tsx` | Shared split/cat-picker UI (presentational) | Create |
| `src/components/transactions/AllocationEditor.test.tsx` | Editor component tests | Create |
| `src/lib/transactions/validateAllocations.ts` | Shared server validation (owned buckets + sum) | Create |
| `src/lib/transactions/validateAllocations.test.ts` | Tests for the helper | Create |
| `src/app/api/transactions/[id]/allocate/route.ts` | Use shared `validateAllocations` | Modify |
| `src/app/api/transactions/route.ts` | POST accepts `allocations[]`, atomic create | Modify |
| `src/lib/api.ts` | `createTransaction` accepts `allocations` | Modify |
| `src/components/transactions/TransactionForm.tsx` | Embed `AllocationEditor`; submit with allocations | Modify |

---

# FEATURE 1 — Exclude the card-bill payment (mark as transfer)

### Task 1: PATCH clears allocations when a transaction becomes a transfer

**Files:**
- Modify: `src/app/api/transactions/[id]/route.ts`

The PATCH handler already accepts `kind`. A `transfer` must never contribute to a bucket, so when `kind` transitions to `transfer`, delete its allocations in the same write.

- [ ] **Step 1: Replace the PATCH body's update with a transfer-aware version**

In `src/app/api/transactions/[id]/route.ts`, replace the existing `const transaction = await prisma.transaction.update({ ... });` block in the `PATCH` function with:

```ts
  const becomingTransfer = body.kind === 'transfer' && existing.kind !== 'transfer';

  const [transaction] = await prisma.$transaction([
    prisma.transaction.update({
      where: { id },
      data: {
        kind: body.kind ?? undefined,
        merchant: body.merchant === undefined ? undefined : body.merchant,
        description: body.description === undefined ? undefined : body.description,
        isReclassified: reclassifying ? true : undefined,
        // Clearing needsReview is an explicit user action.
        needsReview: typeof body.needsReview === 'boolean' ? body.needsReview : undefined,
      },
    }),
    // A transfer is excluded from the budget; it must not carry allocations.
    ...(becomingTransfer
      ? [prisma.allocation.deleteMany({ where: { transactionId: id } })]
      : []),
  ]);
```

- [ ] **Step 2: Manual verification (no automated route harness in this repo)**

Run: `npx tsc --noEmit`
Expected: no type errors.

Reason: this repo has no API-route test harness; route correctness is covered by the domain/component tests and the typecheck. The behaviour is exercised end-to-end via the UI in Task 3.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/transactions/[id]/route.ts
git commit -m "feat: clear allocations when a transaction is reclassified as transfer"
```

---

### Task 2: "Transfer" badge in the transaction list

**Files:**
- Modify: `src/components/transactions/TransactionList.tsx`

- [ ] **Step 1: Derive `isTransfer` in the row map**

In `src/components/transactions/TransactionList.tsx`, find the line `const isAllocated = t.allocations.length > 0;` and add directly below it:

```tsx
                            const isTransfer = t.kind === 'transfer';
```

- [ ] **Step 2: Add the Transfer badge**

Find the `isIncome &&` badge block (the green "Income" span) and add this block immediately after its closing `)}`:

```tsx
                                            {isTransfer && (
                                                <span className="text-xs px-1.5 py-0.5 bg-gray-100 text-gray-600 rounded font-medium flex-shrink-0">
                                                    Transfer
                                                </span>
                                            )}
```

- [ ] **Step 3: Stop showing a transfer as "unallocated"**

In the icon block, change the icon className condition and glyph so a transfer is neutral, not an orange "?". Replace:

```tsx
                                        {isIncome ? '💰' : isAllocated ? '✓' : '?'}
```

with:

```tsx
                                        {isIncome ? '💰' : isTransfer ? '↔' : isAllocated ? '✓' : '?'}
```

And in the same icon `div`'s className, replace `: 'bg-orange-100 text-orange-600'` with:

```tsx
                                            : isTransfer
                                                ? 'bg-gray-100 text-gray-500'
                                                : 'bg-orange-100 text-orange-600'
```

- [ ] **Step 4: Verify typecheck and tests**

Run: `npx tsc --noEmit && npx vitest run src/components/transactions`
Expected: typecheck clean; existing component tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/transactions/TransactionList.tsx
git commit -m "feat: show a Transfer badge and neutral icon for transfer transactions"
```

---

### Task 3: Mark-as-transfer / treat-as-expense actions in the modal

**Files:**
- Modify: `src/components/transactions/AllocationModal.tsx`
- Modify: `src/app/transactions/page.tsx`

The modal currently keys "income vs allocate" off `amount >= 0`. A transfer (negative amount) must show a transfer state, not the allocate UI. Add a `kind` to the transaction prop and a reclassify callback.

- [ ] **Step 1: Add `kind` and `onReclassify` to the modal props**

In `src/components/transactions/AllocationModal.tsx`, in the `transaction` object type inside `AllocationModalProps`, add `kind` after `amount`:

```tsx
        amount: number;
        kind: 'income' | 'expense' | 'transfer';
```

And add a new optional prop after `onDelete?`:

```tsx
    onReclassify?: (transactionId: string, kind: 'expense' | 'transfer') => Promise<void>;
```

- [ ] **Step 2: Compute transfer state and gate the allocate UI**

Find `const isIncome = transaction.amount >= 0;` and replace with:

```tsx
    const isTransfer = transaction.kind === 'transfer';
    const isIncome = transaction.amount >= 0;
    const showAllocate = !isIncome && !isTransfer;
```

Then in the JSX, change every `{!isIncome && ...}` guard that wraps allocation UI to use `showAllocate` instead. Specifically replace `{!isIncome && !isSplitMode &&` → `{showAllocate && !isSplitMode &&`, `{!isIncome && isSplitMode &&` → `{showAllocate && isSplitMode &&`, `{!isIncome && transaction.merchant &&` → `{showAllocate && transaction.merchant &&`, the current-allocation display guard `{!isIncome && transaction.allocations` → `{showAllocate && transaction.allocations`, and the footer `{!isIncome && (` (the Allocate button) → `{showAllocate && (`.

- [ ] **Step 3: Add a reclassify action block**

Immediately before the closing `</div>` of the transaction-summary box (the `<div className="bg-gray-50 rounded-xl p-4 mb-4">` block, just after the `{isEditing ? (...) : (...)}` expression), add:

```tsx
                    {onReclassify && !isIncome && (
                        <div className="mt-3 pt-3 border-t border-gray-200">
                            {isTransfer ? (
                                <button
                                    onClick={async () => { await onReclassify(transaction.id, 'expense'); onClose(); }}
                                    disabled={isSubmitting}
                                    className="px-3 py-1 text-sm text-indigo-600 hover:bg-indigo-50 rounded-lg disabled:opacity-50"
                                >
                                    ↩ Treat as expense
                                </button>
                            ) : (
                                <button
                                    onClick={async () => { await onReclassify(transaction.id, 'transfer'); onClose(); }}
                                    disabled={isSubmitting}
                                    className="px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 rounded-lg disabled:opacity-50"
                                >
                                    ↔ Exclude from budget (transfer)
                                </button>
                            )}
                        </div>
                    )}
```

- [ ] **Step 4: Add a transfer explanation block**

Immediately after the income explanation block (`{isIncome && ( ... )}`), add:

```tsx
                {isTransfer && (
                    <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 mb-4">
                        <p className="text-sm font-medium text-gray-700 mb-1">↔ Transfer</p>
                        <p className="text-xs text-gray-600">
                            Excluded from your budget (e.g. a credit-card bill payment for spending you already itemised).
                        </p>
                    </div>
                )}
```

- [ ] **Step 5: Wire it on the page**

In `src/app/transactions/page.tsx`, add this import near the top with the other `@/lib/query/mutations` import:

```tsx
import { useAllocate } from '@/lib/query/mutations';
import { useReclassify } from '@/lib/query/mutations';
```

(If the existing import already imports from that module, instead extend it: `import { useAllocate, useReclassify } from '@/lib/query/mutations';`.)

Inside `TransactionsPage`, after `const allocate = useAllocate();`, add:

```tsx
  const reclassify = useReclassify();
```

After the `onDelete` function, add:

```tsx
  const onReclassify = async (id: string, kind: 'expense' | 'transfer') => {
    await reclassify.mutateAsync({ id, kind });
    qc.invalidateQueries({ queryKey: qk.transactions('all') });
    setActive(null);
  };
```

Then in the `<AllocationModal ... />` JSX, add the prop:

```tsx
          onReclassify={onReclassify}
```

- [ ] **Step 6: Update the modal test fixture for the new required `kind`**

In `src/components/transactions/AllocationModal.test.tsx`, the `txn` fixture already includes `kind: 'expense' as const` — confirm it is present. Run the tests:

Run: `npx tsc --noEmit && npx vitest run src/components/transactions/AllocationModal.test.tsx`
Expected: typecheck clean; tests PASS.

- [ ] **Step 7: Commit**

```bash
git add src/components/transactions/AllocationModal.tsx src/app/transactions/page.tsx
git commit -m "feat: mark a transaction as transfer (exclude from budget) from the modal"
```

---

# FEATURE 2 — Add and assign in one step (with full split)

### Task 4: Pure `resolveAllocations` helper

**Files:**
- Modify: `src/lib/domain/split.ts`
- Test: `src/lib/domain/split.test.ts`

This centralises the "draft rows → signed allocation amounts + validity" logic the modal does inline, so the modal and the add-form share it.

- [ ] **Step 1: Write the failing test**

Append to `src/lib/domain/split.test.ts`:

```ts
import { resolveAllocations } from './split';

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
});
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx vitest run src/lib/domain/split.test.ts`
Expected: FAIL — `resolveAllocations` is not exported.

- [ ] **Step 3: Implement `resolveAllocations`**

Append to `src/lib/domain/split.ts`:

```ts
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
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/lib/domain/split.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/domain/split.ts src/lib/domain/split.test.ts
git commit -m "feat: add resolveAllocations helper shared by allocate + add flows"
```

---

### Task 5: Extract the shared `AllocationEditor` component

**Files:**
- Create: `src/components/transactions/AllocationEditor.tsx`
- Test: `src/components/transactions/AllocationEditor.test.tsx`

A presentational editor: amount + buckets + current rows in, row changes out. No transaction id, no submit, no API.

- [ ] **Step 1: Write the failing test**

Create `src/components/transactions/AllocationEditor.test.tsx`:

```tsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AllocationEditor, type AllocationRow } from './AllocationEditor';

const buckets = [
  { id: 'pet', name: 'Pet', color: '#f00', groupName: 'Life', balance: 12.5 },
  { id: 'groceries', name: 'Groceries', color: '#0f0', groupName: 'Life', balance: 0 },
];

it('selecting a cat emits a single row with that bucket and a null amount', () => {
  const onChange = vi.fn();
  render(
    <AllocationEditor amount={-12.9} buckets={buckets} value={[{ bucketId: '', amount: null }]} onChange={onChange} />
  );
  fireEvent.click(screen.getByRole('button', { name: /Pet/i }));
  const rows = onChange.mock.calls.at(-1)![0] as AllocationRow[];
  expect(rows).toEqual([{ bucketId: 'pet', amount: null }]);
});

it('shows the cat options from the provided buckets', () => {
  render(
    <AllocationEditor amount={-12.9} buckets={buckets} value={[{ bucketId: '', amount: null }]} onChange={vi.fn()} />
  );
  expect(screen.getByRole('button', { name: /Pet/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Groceries/i })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx vitest run src/components/transactions/AllocationEditor.test.tsx`
Expected: FAIL — module `./AllocationEditor` does not exist.

- [ ] **Step 3: Create the component**

Create `src/components/transactions/AllocationEditor.tsx`:

```tsx
'use client';

import { useState } from 'react';
import { computeAutoRemainder, validateSplit } from '@/lib/domain/split';

export interface EditorBucket {
    id: string;
    name: string;
    color: string;
    groupName: string;
    balance: number;
}

export interface AllocationRow {
    bucketId: string;
    amount: number | null; // null = not yet entered (auto-remainder candidate)
}

interface AllocationEditorProps {
    amount: number; // signed transaction amount
    buckets: EditorBucket[];
    value: AllocationRow[];
    onChange: (rows: AllocationRow[]) => void;
}

export function AllocationEditor({ amount, buckets, value, onChange }: AllocationEditorProps) {
    const [searchTerm, setSearchTerm] = useState('');

    const isSplitMode = value.length > 1;
    const selectedBucket = value[0]?.bucketId ? buckets.find((b) => b.id === value[0].bucketId) : null;

    const filteredBuckets = buckets.filter(
        (b) =>
            b.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            b.groupName.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const handleBucketSelect = (bucketId: string) => onChange([{ bucketId, amount: null }]);
    const handleAddSplit = () => onChange([...value, { bucketId: '', amount: null }]);
    const handleRemoveSplit = (index: number) => {
        if (value.length > 1) onChange(value.filter((_, i) => i !== index));
    };
    const handleSplitAmountChange = (index: number, raw: string) => {
        const parsed = raw === '' ? null : parseFloat(raw);
        const next = [...value];
        next[index] = { ...next[index], amount: parsed === null || isNaN(parsed) ? null : parsed };
        onChange(next);
    };
    const handleSplitBucketChange = (index: number, bucketId: string) => {
        const next = [...value];
        next[index] = { ...next[index], bucketId };
        onChange(next);
    };

    // Auto-remainder + live remaining (signed to match the transaction).
    const signedDrafts = value.map((a) => ({
        bucketId: a.bucketId,
        amount: a.amount === null ? null : amount < 0 ? -Math.abs(a.amount) : Math.abs(a.amount),
    }));
    const autoRemainder = computeAutoRemainder(amount, signedDrafts);
    const resolvedForValidation = signedDrafts.map((d, i) =>
        d.amount === null && autoRemainder?.bucketId === value[i].bucketId
            ? { amount: autoRemainder.amount }
            : { amount: d.amount ?? 0 }
    );
    const { remaining } = validateSplit(amount, resolvedForValidation);

    return (
        <>
            {!isSplitMode && (
                <>
                    <input
                        type="text"
                        placeholder="Search cats..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full px-4 py-3 border border-gray-300 rounded-xl mb-3 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <div className="grid grid-cols-2 gap-2 mb-4 max-h-48 overflow-y-auto">
                        {filteredBuckets.map((bucket) => (
                            <button
                                key={bucket.id}
                                type="button"
                                onClick={() => handleBucketSelect(bucket.id)}
                                className={`p-3 rounded-xl text-left transition-colors ${
                                    selectedBucket?.id === bucket.id
                                        ? 'bg-indigo-500 text-white'
                                        : 'bg-gray-100 hover:bg-gray-200 text-gray-800'
                                }`}
                            >
                                <div className="w-4 h-4 rounded-full mb-1" style={{ backgroundColor: bucket.color }} />
                                <p className="font-medium text-sm truncate">{bucket.name}</p>
                                <div className="flex items-center justify-between gap-1">
                                    <p className={`text-xs truncate ${selectedBucket?.id === bucket.id ? 'text-indigo-200' : 'text-gray-500'}`}>
                                        {bucket.groupName}
                                    </p>
                                    <p
                                        className={`text-xs font-semibold whitespace-nowrap ${
                                            selectedBucket?.id === bucket.id
                                                ? 'text-white'
                                                : bucket.balance < 0
                                                    ? 'text-red-600'
                                                    : 'text-gray-700'
                                        }`}
                                    >
                                        ${bucket.balance.toFixed(2)}
                                    </p>
                                </div>
                            </button>
                        ))}
                    </div>
                    <button type="button" onClick={handleAddSplit} className="text-indigo-600 text-sm font-medium mb-4">
                        + Split between multiple cats
                    </button>
                </>
            )}

            {isSplitMode && (
                <div className="space-y-3 mb-4">
                    {value.map((alloc, index) => {
                        const isAutoRow = alloc.amount === null && autoRemainder?.bucketId === alloc.bucketId;
                        const displayAmount = isAutoRow
                            ? Math.abs(autoRemainder!.amount).toFixed(2)
                            : alloc.amount !== null
                                ? alloc.amount.toString()
                                : '';
                        return (
                            <div key={index} className="flex gap-2 items-center">
                                <select
                                    value={alloc.bucketId}
                                    onChange={(e) => handleSplitBucketChange(index, e.target.value)}
                                    className="flex-1 min-w-0 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                    <option value="">Select cat...</option>
                                    {buckets.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name} ({b.groupName}) — ${b.balance.toFixed(2)}
                                        </option>
                                    ))}
                                </select>
                                <div className="relative w-28 shrink-0">
                                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-500">$</span>
                                    <input
                                        type="number"
                                        inputMode="decimal"
                                        value={displayAmount}
                                        onChange={(e) => handleSplitAmountChange(index, e.target.value)}
                                        placeholder={isAutoRow ? 'auto' : '0.00'}
                                        readOnly={isAutoRow}
                                        className={`w-full pl-6 pr-2 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 ${isAutoRow ? 'bg-indigo-50 border-indigo-300 text-indigo-700' : 'border-gray-300'}`}
                                        step="0.01"
                                    />
                                </div>
                                {value.length > 1 && (
                                    <button type="button" onClick={() => handleRemoveSplit(index)} className="text-red-500 hover:text-red-600">
                                        ×
                                    </button>
                                )}
                            </div>
                        );
                    })}
                    <button type="button" onClick={handleAddSplit} className="text-indigo-600 text-sm font-medium">
                        + Add another cat
                    </button>
                    <div className={`text-sm font-medium px-2 ${Math.abs(remaining) < 0.01 ? 'text-green-600' : remaining !== 0 ? 'text-amber-600' : 'text-gray-500'}`}>
                        Remaining: ${Math.abs(remaining).toFixed(2)}
                        {autoRemainder && <span className="text-indigo-500 ml-2 text-xs">(will auto-fill)</span>}
                    </div>
                </div>
            )}
        </>
    );
}
```

- [ ] **Step 4: Run the editor tests**

Run: `npx vitest run src/components/transactions/AllocationEditor.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/transactions/AllocationEditor.tsx src/components/transactions/AllocationEditor.test.tsx
git commit -m "feat: extract presentational AllocationEditor (split/cat-picker UI)"
```

---

### Task 6: Refactor `AllocationModal` to use the editor + `resolveAllocations`

**Files:**
- Modify: `src/components/transactions/AllocationModal.tsx`

Replace the inline simple/split UI and the inline submit resolution with the shared pieces. Behaviour and the existing `AllocationModal.test.tsx` must stay green.

- [ ] **Step 1: Import the editor and helper**

At the top of `src/components/transactions/AllocationModal.tsx`, replace `import { computeAutoRemainder, validateSplit } from '@/lib/domain/split';` with:

```tsx
import { resolveAllocations } from '@/lib/domain/split';
import { AllocationEditor } from './AllocationEditor';
```

Delete the now-unused local `AllocationRow` interface (the editor exports its own; the modal keeps using `{ bucketId: string; amount: number | null }` via the editor's type) — change `const [allocations, setAllocations] = useState<AllocationRow[]>([]);` to:

```tsx
    const [allocations, setAllocations] = useState<{ bucketId: string; amount: number | null }[]>([]);
```

- [ ] **Step 2: Delete the inline editor logic now living in the component**

Remove these now-duplicated pieces from `AllocationModal` (the editor owns them): `searchTerm` state, `filteredBuckets`, `handleBucketSelect`, `handleAddSplit`, `handleRemoveSplit`, `handleSplitAmountChange`, `handleSplitBucketChange`, the `signedDrafts`/`autoRemainder`/`resolvedForValidation`/`remaining` block, and `setSearchTerm('')` inside the open-reset effect. Also remove the now-unused `const isSplitMode = allocations.length > 1;` and `const selectedBucket = ...;` declarations near the bottom of the component (they were only used by the inline UI and the old disabled guard).

- [ ] **Step 3: Replace `handleSubmit`'s resolution with `resolveAllocations`**

Replace the body of `handleSubmit` (from `const filled = ...` through the `validateSplit` check) with:

```tsx
        const { signedRows, valid } = resolveAllocations(transaction.amount, allocations);
        if (signedRows.length === 0) {
            setError('Please select at least one cat');
            return;
        }
        if (!valid) {
            setError(`Allocations must sum to $${Math.abs(transaction.amount).toFixed(2)}`);
            return;
        }

        setIsSubmitting(true);
        setError(null);
        try {
            await onAllocate(transaction.id, signedRows, createRule, transaction.merchant);
            onClose();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to allocate');
        } finally {
            setIsSubmitting(false);
        }
```

- [ ] **Step 4: Replace the inline simple+split JSX with the editor**

Delete the entire `{showAllocate && !isSplitMode && ( ... )}` block and the `{showAllocate && isSplitMode && ( ... )}` block (from Task 3 step 2 these use `showAllocate`). Replace both with a single block in the same position:

```tsx
                {showAllocate && (
                    <div className="mb-4">
                        <AllocationEditor
                            amount={transaction.amount}
                            buckets={buckets}
                            value={allocations}
                            onChange={setAllocations}
                        />
                    </div>
                )}
```

- [ ] **Step 5: Fix the Allocate button's disabled guard**

The footer Allocate button used `!selectedBucket && !isSplitMode`. Replace its `disabled={...}` with:

```tsx
                            disabled={isSubmitting || !allocations.some((a) => a.bucketId)}
```

- [ ] **Step 6: Verify the existing modal tests still pass**

Run: `npx tsc --noEmit && npx vitest run src/components/transactions/AllocationModal.test.tsx`
Expected: typecheck clean; all 4 existing tests PASS (single-bucket allocate still emits `-12.90`).

- [ ] **Step 7: Commit**

```bash
git add src/components/transactions/AllocationModal.tsx
git commit -m "refactor: AllocationModal uses shared AllocationEditor + resolveAllocations"
```

---

### Task 7: Shared server-side `validateAllocations`; use it in the allocate endpoint

**Files:**
- Create: `src/lib/transactions/validateAllocations.ts`
- Test: `src/lib/transactions/validateAllocations.test.ts`
- Modify: `src/app/api/transactions/[id]/allocate/route.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/transactions/validateAllocations.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';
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
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx vitest run src/lib/transactions/validateAllocations.test.ts`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement the helper**

Create `src/lib/transactions/validateAllocations.ts`:

```ts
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
```

- [ ] **Step 4: Run the helper tests**

Run: `npx vitest run src/lib/transactions/validateAllocations.test.ts`
Expected: PASS.

- [ ] **Step 5: Use the helper in the allocate endpoint**

In `src/app/api/transactions/[id]/allocate/route.ts`, replace the block from `// All buckets must belong to the user.` through the `if (!valid) { ... }` check with:

```ts
  const { validateAllocations } = await import('@/lib/transactions/validateAllocations');
  const check = await validateAllocations(
    Number(transaction.amount),
    allocations,
    (bucketIds) => prisma.bucket.count({ where: { id: { in: bucketIds }, group: { userId } } })
  );
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }
```

Also remove the now-redundant early `if (allocations.length === 0)` guard above it (the helper covers it) and the now-unused `import { validateSplit } from '@/lib/domain/split';` line.

- [ ] **Step 6: Verify typecheck and existing tests**

Run: `npx tsc --noEmit && npx vitest run`
Expected: typecheck clean; full suite PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/transactions/validateAllocations.ts src/lib/transactions/validateAllocations.test.ts "src/app/api/transactions/[id]/allocate/route.ts"
git commit -m "feat: shared validateAllocations helper; allocate endpoint uses it"
```

---

### Task 8: `POST /api/transactions` accepts allocations atomically; form assigns at add-time

**Files:**
- Modify: `src/app/api/transactions/route.ts`
- Modify: `src/lib/api.ts`
- Modify: `src/components/transactions/TransactionForm.tsx`

- [ ] **Step 1: Extend the POST handler**

In `src/app/api/transactions/route.ts`, replace the `const transaction = await prisma.transaction.create({ ... }); return NextResponse.json(transaction, { status: 201 });` tail of the `POST` function with:

```ts
  const allocations: { bucketId: string; amount: number }[] = Array.isArray(body.allocations) ? body.allocations : [];

  if (allocations.length === 0) {
    const transaction = await prisma.transaction.create({
      data: {
        userId, source: 'manual', amount, date: new Date(body.date),
        merchant: body.merchant ?? null, description: body.description ?? null, kind, status: 'confirmed',
      },
    });
    return NextResponse.json(transaction, { status: 201 });
  }

  const { validateAllocations } = await import('@/lib/transactions/validateAllocations');
  const check = await validateAllocations(
    amount,
    allocations,
    (bucketIds) => prisma.bucket.count({ where: { id: { in: bucketIds }, group: { userId } } })
  );
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  const transaction = await prisma.transaction.create({
    data: {
      userId, source: 'manual', amount, date: new Date(body.date),
      merchant: body.merchant ?? null, description: body.description ?? null, kind, status: 'confirmed',
      allocations: { create: allocations.map((a) => ({ bucketId: a.bucketId, amount: a.amount })) },
    },
    include: { allocations: { include: { bucket: { select: { id: true, name: true, color: true } } } } },
  });
  return NextResponse.json(transaction, { status: 201 });
```

(The nested `allocations: { create: [...] }` is created in the same Prisma write as the transaction — atomic.)

- [ ] **Step 2: Verify typecheck**

Run: `npx tsc --noEmit`
Expected: clean.

- [ ] **Step 3: Extend the API client**

In `src/lib/api.ts`, replace the `createTransaction` line with:

```ts
  createTransaction: (data: { amount: number; date: string; merchant?: string; kind?: string; allocations?: { bucketId: string; amount: number }[] }) =>
    http<Transaction>('/api/transactions', { method: 'POST', body: JSON.stringify(data) }),
```

- [ ] **Step 4: Integrate the editor into the add form**

In `src/components/transactions/TransactionForm.tsx`:

Add imports at the top:

```tsx
import { useOverview } from '@/lib/query/hooks';
import { AllocationEditor, type AllocationRow } from './AllocationEditor';
import { resolveAllocations } from '@/lib/domain/split';
```

Add state inside the component (after the existing `useState` calls):

```tsx
    const { data: overview } = useOverview();
    const buckets = (overview?.groups ?? []).flatMap((g) =>
        g.buckets.map((b) => ({ id: b.id, name: b.name, color: b.color, groupName: g.name, balance: b.balance }))
    );
    const [rows, setRows] = useState<AllocationRow[]>([{ bucketId: '', amount: null }]);
```

Replace the `handleSubmit` body's `try { await api.createTransaction({...}); ... }` so the allocations are computed and sent. Replace the `await api.createTransaction({ amount: ..., merchant: ..., date, kind: ... });` call with:

```tsx
            const signedAmount = isExpense ? -numericAmount : numericAmount;
            const started = isExpense && rows.some((r) => r.bucketId);
            let allocations: { bucketId: string; amount: number }[] | undefined;
            if (started) {
                const resolved = resolveAllocations(signedAmount, rows);
                if (resolved.signedRows.length === 0 || !resolved.valid) {
                    setIsSubmitting(false);
                    return; // submit button is disabled in this state; guard defensively
                }
                allocations = resolved.signedRows;
            }
            await api.createTransaction({
                amount: signedAmount,
                merchant: merchant.trim(),
                date,
                kind: isExpense ? 'expense' : 'income',
                allocations,
            });
```

(Remove the old `amount: isExpense ? -numericAmount : numericAmount` argument since `signedAmount` replaces it.)

Add the editor to the form JSX, immediately before the `{/* Actions */}` block, shown only for expenses:

```tsx
                    {isExpense && buckets.length > 0 && (
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-2">Assign to cats (optional)</label>
                            <AllocationEditor
                                amount={isExpense ? -(parseFloat(amount) || 0) : parseFloat(amount) || 0}
                                buckets={buckets}
                                value={rows}
                                onChange={setRows}
                            />
                        </div>
                    )}
```

Block submit when assignment is started but unbalanced — replace the submit button's `disabled={...}` with:

```tsx
                            disabled={
                                isSubmitting || !amount || !merchant.trim() ||
                                (isExpense && rows.some((r) => r.bucketId) &&
                                    !resolveAllocations(-(parseFloat(amount) || 0), rows).valid)
                            }
```

- [ ] **Step 5: Verify typecheck and full suite**

Run: `npx tsc --noEmit && npx vitest run`
Expected: typecheck clean; all tests PASS.

- [ ] **Step 6: Manual smoke (optional, recommended)**

Run the app, open Transactions → ＋ Add transaction. Add an expense, assign it across two cats with auto-remainder, submit; confirm it appears allocated and the cat balances drop. Add an expense with no cat selected; confirm it's created unallocated.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/transactions/route.ts src/lib/api.ts src/components/transactions/TransactionForm.tsx
git commit -m "feat: assign cats (with split) while adding a transaction, atomically"
```

---

## Final verification

- [ ] Run the whole suite and typecheck: `npx tsc --noEmit && npx vitest run` — all PASS.
- [ ] Manual: mark a synced expense as transfer → it gets a Transfer badge, leaves the inbox count, and survives a sync (kind stays transfer).
- [ ] Manual: add a split expense in one step; add an unassigned expense; both behave per spec.
