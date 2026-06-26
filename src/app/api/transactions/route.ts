import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getAuthedUserId } from '@/lib/auth';
import { classifyKind } from '@/lib/domain/classify';
import { validateAllocations } from '@/lib/transactions/validateAllocations';

// GET /api/transactions?status=&kind=&unallocated=true
export async function GET(request: Request) {
  const userId = await getAuthedUserId();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const kind = searchParams.get('kind');
  const unallocated = searchParams.get('unallocated') === 'true';

  const transactions = await prisma.transaction.findMany({
    where: {
      userId,
      ...(status ? { status } : {}),
      ...(kind ? { kind } : {}),
      ...(unallocated ? { allocations: { none: {} } } : {}),
    },
    orderBy: { date: 'desc' },
    include: { allocations: { include: { bucket: { select: { id: true, name: true, color: true } } } } },
  });
  return NextResponse.json(transactions);
}

// POST — manual transaction entry. Body: { amount, date, merchant?, description?, kind? }
export async function POST(request: Request) {
  const userId = await getAuthedUserId();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json();
  const amount = Number(body.amount);
  if (Number.isNaN(amount) || !body.date) {
    return NextResponse.json({ error: 'amount and date are required' }, { status: 400 });
  }
  const kind = body.kind ?? classifyKind({ amount });

  const allocations: { bucketId: string; amount: number }[] = Array.isArray(body.allocations) ? body.allocations : [];

  if (allocations.length > 0 && kind !== 'expense') {
    return NextResponse.json({ error: 'Only expenses can be allocated' }, { status: 400 });
  }

  if (allocations.length === 0) {
    const transaction = await prisma.transaction.create({
      data: {
        userId, source: 'manual', amount, date: new Date(body.date),
        merchant: body.merchant ?? null, description: body.description ?? null, kind, status: 'confirmed',
      },
    });
    return NextResponse.json(transaction, { status: 201 });
  }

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
}
