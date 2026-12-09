import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/require-admin';
import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/* These counts used to read ChatThread, a table nothing ever wrote to, so the
   conversation column on the customers page was permanently zero. They now
   read the contact threads that the Contact page actually creates. */
interface GroupByUserId {
  userId: string | null;
  _count: { _all: number };
}
interface GroupByEmail {
  email: string;
  _count: { _all: number };
}
interface LatestThread {
  userId: string | null;
  email: string;
  lastCustomerAt: Date | null;
  lastStaffAt: Date | null;
}

export async function GET(req: NextRequest) {
  // This had no authentication of any kind. It returns the whole customer
  // list — names, email addresses, order counts, last activity — a hundred at
  // a time, to anyone who asked. It sits under /api/customers rather than
  // /api/admin, so the prebuild guard that checks every admin route never
  // covered it.
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('search') ?? '').trim();
  const page = Math.max(1, Number(searchParams.get('page') ?? '1'));
  const limit = Math.min(100, Number(searchParams.get('limit') ?? '20'));
  const skip = (page - 1) * limit;

  const roleFilter = searchParams.get('role') as 'HEAD' | 'STAFF' | 'VIEWER' | null;
  const sourceFilter = searchParams.get('source') as 'LOCAL' | 'WIX' | null;
  const status = searchParams.get('status'); // 'restricted' | 'anonymized' | 'active' | 'all'

  const where: Prisma.UserWhereInput = {};

  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
      { phoneRaw: { contains: q, mode: 'insensitive' } }
    ];
  }
  if (roleFilter) where.role = roleFilter;
  if (sourceFilter) where.source = sourceFilter;

  if (status === 'restricted') {
    where.deletedAt = { not: null };
  } else if (status === 'anonymized') {
    where.isAnonymized = true;
  } else if (status !== 'all') {
    where.deletedAt = null;
  }

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        email: true,
        phoneRaw: true,
        role: true,
        createdAt: true,
        deletedAt: true,
        isAnonymized: true
      }
    }),
    prisma.user.count({ where })
  ]);

  const userIds = users.map((u) => u.id);
  const emails = users.map((u) => u.email);

  const [threadsByUserId, threadsByEmail] = await Promise.all([
    prisma.contactThread.groupBy({
      by: ['userId'],
      _count: { _all: true },
      where: { userId: { in: userIds } }
    }) as unknown as Promise<GroupByUserId[]>,
    prisma.contactThread.groupBy({
      by: ['email'],
      _count: { _all: true },
      where: { email: { in: emails } }
    }) as unknown as Promise<GroupByEmail[]>
  ]);

  const latestByUserId = (await prisma.contactThread.findMany({
    where: { OR: [{ userId: { in: userIds } }, { email: { in: emails } }] },
    select: { userId: true, email: true, lastCustomerAt: true, lastStaffAt: true },
    orderBy: [{ lastCustomerAt: 'desc' }, { lastStaffAt: 'desc' }]
  })) as LatestThread[];

  const items = users.map((u) => {
    // A signed-in sender matches on userId; a guest who used the same address
    // matches on email. Counting both would double-count a signed-in sender,
    // so prefer the id and fall back to the address.
    const byId = threadsByUserId.find((t) => t.userId === u.id)?._count._all ?? 0;
    const byEmail = threadsByEmail.find((t) => t.email === u.email)?._count._all ?? 0;
    const conversations = byId || byEmail;

    const latest = latestByUserId.find((t) => t.userId === u.id || t.email === u.email);
    const lastActivity = latest
      ? new Date(
          Math.max(latest.lastCustomerAt?.getTime() ?? 0, latest.lastStaffAt?.getTime() ?? 0)
        ).toLocaleString('en-GB')
      : null;

    return {
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phoneRaw ?? undefined,
      role: u.role,
      createdAt: u.createdAt,
      conversations,
      lastActivity,
      restricted: u.deletedAt != null,
      anonymized: u.isAnonymized ?? false
    };
  });

  return NextResponse.json({
    items,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
}
