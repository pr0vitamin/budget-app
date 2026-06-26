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
