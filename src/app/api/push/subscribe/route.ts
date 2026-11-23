import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/require-admin';
import { safeError } from '@/lib/safe-error';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Register a browser for admin push notifications.
 *
 * This was unauthenticated and took `adminEmail` straight from the request
 * body, so anyone could register their own push endpoint under a staff
 * address and receive every admin notification from then on. It also called
 * `create` unconditionally, so repeat visits grew the table without bound.
 *
 * The address now comes from the session and never from the body, and the
 * same endpoint re-registering updates its row instead of adding another.
 */
export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { subscription } = (await req.json()) as { subscription?: unknown };

    const endpoint =
      subscription && typeof subscription === 'object'
        ? (subscription as { endpoint?: unknown }).endpoint
        : null;

    if (!endpoint || typeof endpoint !== 'string') {
      return NextResponse.json(
        { ok: false, error: 'Missing push subscription.' },
        { status: 400 }
      );
    }

    const adminEmail = guard.user.email;
    if (!adminEmail) {
      return NextResponse.json({ ok: false, error: 'No account email.' }, { status: 400 });
    }

    const endpointJson = JSON.stringify(subscription);

    // No unique constraint on the endpoint, so de-duplicate by hand rather
    // than piling up a row per page load.
    const existing = await prisma.pushSubscription.findFirst({
      where: { adminEmail, endpointJson }
    });

    if (!existing) {
      await prisma.pushSubscription.create({ data: { adminEmail, endpointJson } });
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    const { message, code } = safeError(e, 'POST /api/push/subscribe');
    return NextResponse.json({ ok: false, error: message, code }, { status: 500 });
  }
}
