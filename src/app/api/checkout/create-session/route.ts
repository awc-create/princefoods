// src/app/api/checkout/create-session/route.ts
import { rateLimit } from '@/lib/rate-limit';
import { getClientIp, tooManyRequests } from '@/lib/rate-limit-response';
import { prisma } from '@/lib/prisma';
import { siteUrl } from '@/lib/site-url';
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  // Each call creates a Stripe Checkout session. Unlimited, it is a way to run
  // up API usage and litter the Stripe dashboard.
  const __ip = getClientIp(req);
  const __limit = rateLimit(`create-session:${__ip}`, { limit: 10, windowSecs: 600 });
  if (!__limit.allowed) return tooManyRequests(__limit);

  try {
    const { orderId } = (await req.json()) as { orderId: string };
    if (!orderId) return NextResponse.json({ error: 'Missing orderId' }, { status: 400 });

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true }
    });
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

    const secret = process.env.STRIPE_SECRET_KEY?.trim();
    if (!secret) return NextResponse.json({ error: 'Stripe not configured' }, { status: 500 });
    const stripe = new Stripe(secret);

    const line_items: Stripe.Checkout.SessionCreateParams.LineItem[] = order.items.map((it) => ({
      quantity: it.quantity,
      price_data: {
        currency: order.currency.toLowerCase(),
        unit_amount: it.unitPrice,
        product_data: {
          name: it.name,
          ...(it.imageUrl ? { images: [it.imageUrl] } : {}),
          ...(it.sku ? { metadata: { sku: it.sku } } : {})
        }
      }
    }));

    // ✅ add shipping line item
    if (order.shippingTotal > 0) {
      line_items.push({
        quantity: 1,
        price_data: {
          currency: order.currency.toLowerCase(),
          unit_amount: order.shippingTotal,
          product_data: { name: 'Shipping' }
        }
      });
    }

    const base = siteUrl();

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      client_reference_id: order.id,
      customer_email: order.contactEmail,
      // /checkout/success does not exist — it never did, so every customer who
      // paid landed on a 404 with their basket still full. The real page is
      // /order-confirmation/[id], which also clears the cart on mount.
      success_url: `${base}/order-confirmation/${order.id}?d=${encodeURIComponent(order.displayId)}`,
      cancel_url: `${base}/checkout?cancel=1`,
      line_items,
      metadata: {
        orderId: order.id,
        displayId: order.displayId
      },
      payment_intent_data: {
        metadata: {
          orderId: order.id,
          displayId: order.displayId
        }
      }
    });

    await prisma.order.update({
      where: { id: order.id },
      data: { paymentRef: session.id, paymentProvider: 'stripe' }
    });

    return NextResponse.json({ id: session.id, url: session.url });
  } catch (e) {
    console.error('[create-session] error', e);
    return NextResponse.json({ error: 'Failed to create session' }, { status: 500 });
  }
}
