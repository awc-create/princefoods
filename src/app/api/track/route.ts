// src/app/api/track/route.ts
/**
 * Aggregate product analytics: views and clicks.
 *
 * Deliberately anonymous. Nothing here records WHO viewed or clicked, only
 * that a view or click happened, counted per product per day. That keeps the
 * numbers useful for merchandising without turning into behavioural profiles
 * that would need consent and a retention policy.
 *
 * Previously this endpoint was unauthenticated with no rate limit, no batch
 * cap and no validation, so anyone could inflate any product's figures from a
 * loop — and each event did up to two writes.
 *
 * The `order_line` event was removed. It let the browser post its own
 * quantity and unit price straight into the revenue totals, which is
 * forgeable, and nothing ever sent it. Units and revenue are now written
 * server-side from the Stripe webhook when a payment is actually captured.
 */
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { getClientIp, tooManyRequests } from '@/lib/rate-limit-response';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

type Event =
  | { type: 'product_view'; productId: string }
  | { type: 'product_click'; productId: string };

/** Browsing a category fires a handful of events, so this is generous. */
const RATE = { limit: 120, windowSecs: 60 };

/** One page of products is well under this. */
const MAX_EVENTS = 30;

function isTrackable(e: unknown): e is Event {
  if (!e || typeof e !== 'object') return false;
  const { type, productId } = e as Record<string, unknown>;
  return (
    (type === 'product_view' || type === 'product_click') &&
    typeof productId === 'string' &&
    productId.length > 0 &&
    productId.length <= 64
  );
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const limit = rateLimit(`track:${ip}`, RATE);
  if (!limit.allowed) return tooManyRequests(limit);

  try {
    const parsed = (await req.json()) as unknown;
    const list = (Array.isArray(parsed) ? parsed : [parsed]).filter(isTrackable);
    if (list.length === 0) return NextResponse.json({ ok: true, counted: 0 });

    const now = new Date();
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    // Collapse the batch so a page sending ten events for one product costs
    // one write per counter rather than ten.
    const views = new Map<string, number>();
    const clicks = new Map<string, number>();
    for (const e of list.slice(0, MAX_EVENTS)) {
      const target = e.type === 'product_view' ? views : clicks;
      target.set(e.productId, (target.get(e.productId) ?? 0) + 1);
    }

    // Only count ids that exist. Unknown ids used to throw from
    // `product.update` and abort the whole batch; they are now ignored, which
    // also stops anyone creating daily-stat rows for made-up products.
    const ids = [...new Set([...views.keys(), ...clicks.keys()])];
    const real = await prisma.product.findMany({
      where: { id: { in: ids } },
      select: { id: true }
    });
    const known = new Set(real.map((p) => p.id));

    for (const id of ids) {
      if (!known.has(id)) continue;
      const v = views.get(id) ?? 0;
      const c = clicks.get(id) ?? 0;

      await prisma.product.update({
        where: { id },
        data: {
          ...(v ? { views: { increment: v } } : {}),
          ...(c ? { clicks: { increment: c } } : {})
        }
      });

      await prisma.productDailyStat.upsert({
        where: { productId_day: { productId: id, day } },
        update: {
          ...(v ? { views: { increment: v } } : {}),
          ...(c ? { clicks: { increment: c } } : {})
        },
        create: { productId: id, day, views: v, clicks: c }
      });
    }

    return NextResponse.json({ ok: true, counted: known.size });
  } catch (err) {
    console.error('[api/track] error', err);
    return NextResponse.json({ ok: false, error: 'bad request' }, { status: 400 });
  }
}
