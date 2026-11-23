import { sendAdminPush } from '@/lib/push';
import { rateLimit } from '@/lib/rate-limit';
import { getClientIp, tooManyRequests } from '@/lib/rate-limit-response';
import { requireAdmin } from '@/lib/require-admin';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Send a test push to the admins' registered devices.
 *
 * This was completely unauthenticated: anyone who knew the URL could push a
 * notification to every admin device, as fast as they liked. It needs an
 * admin session, and a limit on top so a signed-in account cannot be used to
 * spam colleagues either.
 */
export async function POST(req: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  const ip = getClientIp(req);
  const limit = rateLimit(`push-test:${ip}`, { limit: 5, windowSecs: 300 });
  if (!limit.allowed) return tooManyRequests(limit);

  await sendAdminPush('Test notification', 'If you see this, push works.');
  return NextResponse.json({ ok: true });
}
