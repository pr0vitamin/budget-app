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
