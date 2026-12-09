// src/app/api/admin/notifications/clear/route.ts
/**
 * Bulk-clear the notification list.
 *
 * Deleting one at a time was the only option, which is no use once a few
 * hundred have piled up. Two modes:
 *
 *   POST                  → clear the ones already read (the safe default)
 *   POST { all: true }    → clear everything, unread included
 *
 * HEAD only. This is irreversible and removes the record of what the shop was
 * told to look at, so it is not something an ordinary staff account should be
 * able to do to everybody's list.
 */
import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/require-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: Request) {
  const guard = await requireAdmin({ write: true, head: true });
  if (!guard.ok) return guard.response;

  // A body is optional: no body means "clear the read ones".
  const body = (await req.json().catch(() => null)) as { all?: unknown } | null;
  const clearAll = body?.all === true;

  try {
    const res = await prisma.notification.deleteMany({
      where: clearAll ? {} : { NOT: { readAt: null } }
    });

    return NextResponse.json(
      { ok: true, deleted: res.count, scope: clearAll ? 'all' : 'read' },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('POST /api/admin/notifications/clear failed:', err);
    return NextResponse.json({ ok: false, error: 'CLEAR_FAILED' }, { status: 500 });
  }
}
