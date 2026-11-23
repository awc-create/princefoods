// src/app/api/shipping/quote/route.ts
import { rateLimit } from '@/lib/rate-limit';
import { getClientIp, tooManyRequests } from '@/lib/rate-limit-response';
import { quoteShipping } from '@/lib/shipping';
import { NextResponse } from 'next/server';
import { safeErrorMessage } from '@/lib/safe-error';

export const dynamic = 'force-dynamic';

function bad(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(req: Request) {
  // Tight: this tells the caller whether a discount code is valid, so without a
  // limit it is a code-guessing oracle.
  const __ip = getClientIp(req);
  const __limit = rateLimit(`promo-quote:${__ip}`, { limit: 20, windowSecs: 300 });
  if (!__limit.allowed) return tooManyRequests(__limit);

  try {
    const body = (await req.json()) as {
      country?: string;
      postcode?: string;
      currency?: string;
      service?: 'STANDARD' | 'EXPRESS';
      items?: Array<{ productId: string | null; quantity: number; unitPricePence: number }>;
    };

    const country = typeof body.country === 'string' ? body.country : '';
    const postcode = typeof body.postcode === 'string' ? body.postcode : '';
    const currency = typeof body.currency === 'string' ? body.currency : 'GBP';
    const service = body.service === 'EXPRESS' ? 'EXPRESS' : 'STANDARD';

    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) return bad('Cart is empty.');

    const result = await quoteShipping({
      country,
      postcode,
      currency,
      service,
      items: items.map((it) => ({
        productId: it.productId ?? null,
        quantity: Math.max(0, Math.trunc(it.quantity ?? 0)),
        unitPricePence: Math.max(0, Math.trunc(it.unitPricePence ?? 0))
      }))
    });

    if (!result.ok) return bad(result.error, 400);
    return NextResponse.json(result);
  } catch (e) {
    const msg = safeErrorMessage(e, '/api/promotions/quote');
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
