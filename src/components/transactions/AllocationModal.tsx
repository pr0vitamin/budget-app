'use client';

import { useState, useEffect } from 'react';
import { resolveAllocations } from '@/lib/domain/split';
import { AllocationEditor } from './AllocationEditor';

interface Bucket {
    id: string;
    name: string;
    color: string;
    groupName: string;
    balance: number;
}

interface AllocationModalProps {
    isOpen: boolean;
    onClose: () => void;
    buckets: Bucket[];
    transaction: {
        id: string;
        merchant: string | null;
        description: string | null;
        amount: number;
        kind: 'income' | 'expense' | 'transfer';
        date: string;
        source?: string;
        allocations?: Array<{
            bucket: { id: string; name: string; color: string };
            amount: number;
        }>;
    };
    onAllocate: (
        transactionId: string,
        allocations: { bucketId: string; amount: number }[],
        createRule: boolean,
        merchant: string | null
    ) => Promise<void>;
    onEdit?: (transactionId: string, data: { amount: number }) => Promise<void>;
    onDelete?: (transactionId: string) => Promise<void>;
    onReclassify?: (transactionId: string, kind: 'expense' | 'transfer') => Promise<void>;
}

export function AllocationModal({
    isOpen,
    onClose,
    buckets,
    transaction,
    onAllocate,
    onEdit,
    onDelete,
    onReclassify,
}: AllocationModalProps) {
    const [allocations, setAllocations] = useState<{ bucketId: string; amount: number | null }[]>([]);
    const [createRule, setCreateRule] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isEditing, setIsEditing] = useState(false);
    const [editedAmount, setEditedAmount] = useState('');

    // Reset state when modal opens with new transaction
    useEffect(() => {
        if (isOpen && transaction) {
            setAllocations([{ bucketId: '', amount: null }]);
            setCreateRule(false);
            setError(null);
            setIsEditing(false);
            setEditedAmount(Math.abs(transaction.amount).toFixed(2));
        }
    }, [isOpen, transaction]);

    const handleSaveEdit = async () => {
        if (!onEdit) return;
        const newAmount = parseFloat(editedAmount);
        if (isNaN(newAmount) || newAmount <= 0) {
            setError('Please enter a valid amount');
            return;
        }
        setIsSubmitting(true);
        try {
            // Invert if original was negative (expense)
            const finalAmount = transaction.amount < 0 ? -newAmount : newAmount;
            await onEdit(transaction.id, { amount: finalAmount });
            setIsEditing(false);
            onClose();
        } catch {
            setError('Failed to update transaction');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDelete = async () => {
        if (!onDelete) return;
        if (!confirm('Delete this transaction? This cannot be undone.')) return;
        setIsSubmitting(true);
        try {
            await onDelete(transaction.id);
            onClose();
        } catch {
            setError('Failed to delete transaction');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleReclassify = async (kind: 'expense' | 'transfer') => {
        if (!onReclassify) return;
        setIsSubmitting(true);
        try {
            await onReclassify(transaction.id, kind);
            onClose();
        } catch {
            setError('Failed to update transaction');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSubmit = async () => {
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
    };

    if (!isOpen) return null;

    const isTransfer = transaction.kind === 'transfer';
    const isIncome = transaction.amount >= 0;
    const showAllocate = !isIncome && !isTransfer;

    const merchantName = transaction.merchant ?? transaction.description ?? 'Transaction';

    return (
        <div className="fixed inset-0 bg-black/50 flex items-end justify-center z-50">
            <div className="bg-white w-full max-w-lg rounded-t-3xl p-6 animate-slide-up max-h-[85vh] overflow-y-auto">
                {/* Header */}
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xl font-bold text-gray-800">
                        {isIncome ? 'Transaction Details' : 'Allocate Transaction'}
                    </h2>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-2xl">
                        ×
                    </button>
                </div>

                {/* Transaction summary */}
                <div className="bg-gray-50 rounded-xl p-4 mb-4">
                    <p className="font-medium text-gray-800">{merchantName}</p>

                    {isEditing ? (
                        <div className="mt-2">
                            <div className="flex items-center gap-2">
                                <span className="text-xl font-bold text-gray-900">$</span>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    value={editedAmount}
                                    onChange={(e) => setEditedAmount(e.target.value)}
                                    className="text-xl font-bold text-gray-900 bg-white border border-gray-300 rounded-lg px-3 py-2 w-32 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    autoFocus
                                />
                            </div>
                            <div className="flex gap-2 mt-3">
                                <button
                                    onClick={() => setIsEditing(false)}
                                    className="px-3 py-1 text-sm text-gray-600 hover:bg-gray-200 rounded-lg"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleSaveEdit}
                                    disabled={isSubmitting}
                                    className="px-3 py-1 text-sm bg-indigo-500 text-white rounded-lg hover:bg-indigo-600 disabled:opacity-50"
                                >
                                    {isSubmitting ? 'Saving...' : 'Save'}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <>
                            <p className="text-2xl font-bold text-gray-900">
                                ${Math.abs(transaction.amount).toFixed(2)}
                            </p>
                            <p className="text-sm text-gray-500">
                                {new Date(transaction.date).toLocaleDateString('en-NZ', {
                                    weekday: 'short',
                                    day: 'numeric',
                                    month: 'short',
                                })}
                            </p>

                            {/* Edit/Delete — the parent decides which apply to this
                                transaction (edit: manual only; delete: manual or an
                                orphaned row with no externalId). */}
                            {(onEdit || onDelete) && (
                                <div className="flex gap-2 mt-3 pt-3 border-t border-gray-200">
                                    {onEdit && (
                                        <button
                                            onClick={() => setIsEditing(true)}
                                            className="px-3 py-1 text-sm text-indigo-600 hover:bg-indigo-50 rounded-lg flex items-center gap-1"
                                        >
                                            ✏️ Edit Amount
                                        </button>
                                    )}
                                    {onDelete && (
                                        <button
                                            onClick={handleDelete}
                                            disabled={isSubmitting}
                                            className="px-3 py-1 text-sm text-red-600 hover:bg-red-50 rounded-lg flex items-center gap-1"
                                        >
                                            🗑️ Delete
                                        </button>
                                    )}
                                </div>
                            )}
                        </>
                    )}

                    {onReclassify && !isIncome && (
                        <div className="mt-3 pt-3 border-t border-gray-200">
                            {isTransfer ? (
                                <button
                                    onClick={() => handleReclassify('expense')}
                                    disabled={isSubmitting}
                                    className="px-3 py-1 text-sm text-indigo-600 hover:bg-indigo-50 rounded-lg disabled:opacity-50"
                                >
                                    ↩ Treat as expense
                                </button>
                            ) : (
                                <button
                                    onClick={() => handleReclassify('transfer')}
                                    disabled={isSubmitting}
                                    className="px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 rounded-lg disabled:opacity-50"
                                >
                                    ↔ Exclude from budget (transfer)
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {/* Income explanation */}
                {isIncome && !isTransfer && (
                    <div className="bg-green-50 border border-green-200 rounded-xl p-4 mb-4">
                        <p className="text-sm font-medium text-green-800 mb-1">💰 Income Transaction</p>
                        <p className="text-xs text-green-700">
                            Income is automatically added to your &quot;Available to Budget&quot; pool. No allocation needed.
                        </p>
                    </div>
                )}

                {isTransfer && (
                    <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 mb-4">
                        <p className="text-sm font-medium text-gray-700 mb-1">↔ Transfer</p>
                        <p className="text-xs text-gray-600">
                            Excluded from your budget (e.g. a credit-card bill payment for spending you already itemised).
                        </p>
                    </div>
                )}

                {/* Current allocation display */}
                {showAllocate && transaction.allocations && transaction.allocations.length > 0 && (
                    <div className="bg-green-50 border border-green-200 rounded-xl p-4 mb-4">
                        <p className="text-sm font-medium text-green-800 mb-2">✓ Currently allocated to:</p>
                        <div className="space-y-2">
                            {transaction.allocations.map((alloc, idx) => (
                                <div key={idx} className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div
                                            className="w-3 h-3 rounded-full"
                                            style={{ backgroundColor: alloc.bucket.color }}
                                        />
                                        <span className="font-medium text-green-800">{alloc.bucket.name}</span>
                                    </div>
                                    <span className="text-green-700 font-medium">
                                        ${Math.abs(alloc.amount).toFixed(2)}
                                    </span>
                                </div>
                            ))}
                        </div>
                        <p className="text-xs text-green-600 mt-2">Select a different cat below to change the allocation</p>
                    </div>
                )}

                {error && (
                    <div className="bg-red-50 text-red-600 px-4 py-2 rounded-lg mb-4 text-sm">
                        {error}
                    </div>
                )}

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

                {/* Create rule checkbox */}
                {showAllocate && transaction.merchant && (
                    <label className="flex items-center gap-2 mb-4 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={createRule}
                            onChange={(e) => setCreateRule(e.target.checked)}
                            className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-sm text-gray-700">
                            Always allocate &quot;{transaction.merchant}&quot; to this cat
                        </span>
                    </label>
                )}

                {/* Actions */}
                <div className="flex gap-3">
                    <button
                        onClick={onClose}
                        className="flex-1 py-3 text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
                    >
                        {isIncome ? 'Close' : 'Cancel'}
                    </button>
                    {showAllocate && (
                        <button
                            onClick={handleSubmit}
                            disabled={isSubmitting || !allocations.some((a) => a.bucketId)}
                            className="flex-1 py-3 bg-indigo-500 text-white font-medium rounded-xl hover:bg-indigo-600 transition-colors disabled:opacity-50"
                        >
                            {isSubmitting ? 'Allocating...' : 'Allocate'}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
