import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getAuthedUserId } from '@/lib/auth';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthedUserId();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;

  const existing = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await request.json();
  const reclassifying = body.kind && body.kind !== existing.kind;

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
  return NextResponse.json(transaction);
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthedUserId();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;

  const existing = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // Deletable: manual entries, plus bank rows that never came from the confirmed
  // feed (`externalId === null` — i.e. rows created from Akahu's pending feed).
  // Those can be left orphaned when a pending fails to reconcile with its settled
  // twin, and sync can never recreate them: identity matching needs an
  // externalId/hash, and the pending feed no longer reports them. A row WITH an
  // externalId is still off-limits — deleting it would just re-import next sync.
  const deletable = existing.source === 'manual' || existing.externalId === null;
  if (!deletable) {
    return NextResponse.json(
      { error: 'Synced transactions cannot be deleted — they would return on the next sync' },
      { status: 400 }
    );
  }
  await prisma.transaction.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
