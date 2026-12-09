// src/app/api/checkout/test/route.ts
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { evaluateOffers } from '@/lib/offers-engine';
import { getOffers } from '@/lib/offers-store';
import { prisma } from '@/lib/prisma';
import { getToken } from 'next-auth/jwt';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

type Role = 'HEAD' | 'STAFF' | 'VIEWER';

interface LineIn {
  productId?: string | null;
  sku?: string | null;
  name: string;
  unitPrice: number; // pence
  quantity: number;
  imageUrl?: string | null;
}

interface AddrIn {
  firstName?: string | null;
  lastName?: string | null;
  line1: string;
  line2?: string | null;
  city?: string | null; // ✅ align: optional
  town?: string | null; // ✅ align: Post Town (required for GB)
  postcode: string;
  country: string;
  phoneE164?: string | null; // ✅ align: required for courier
}

interface PlaceOrderBody {
  items: LineIn[];
  contactEmail: string;
  shippingAddress: AddrIn;
  billingSameAsShipping?: boolean;
  billingAddress?: AddrIn;
  currency?: string;
  notes?: string | null;
  totals?: {
    shipping?: number;
    discount?: number;
    tax?: number;
  };
}

function bad(msg: string, code = 400) {
  return NextResponse.json({ ok: false, error: msg }, { status: code });
}

const isLine = (l: unknown): l is LineIn =>
  !!l &&
  typeof l === 'object' &&
  typeof (l as LineIn).name === 'string' &&
  Number.isFinite((l as LineIn).unitPrice) &&
  Number.isFinite((l as LineIn).quantity);

const isAddr = (a: unknown): a is AddrIn =>
  !!a &&
  typeof a === 'object' &&
  typeof (a as AddrIn).line1 === 'string' &&
  typeof (a as AddrIn).postcode === 'string' &&
  typeof (a as AddrIn).country === 'string';

function nonEmpty(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function requireCourierFields(addr: AddrIn, label: 'shipping' | 'billing') {
  if (!nonEmpty(addr.firstName)) return `${label}: firstName is required.`;
  if (!nonEmpty(addr.lastName)) return `${label}: lastName is required.`;
  if (!nonEmpty(addr.line1)) return `${label}: line1 is required.`;
  if (!nonEmpty(addr.postcode)) return `${label}: postcode is required.`;
  if (!nonEmpty(addr.country)) return `${label}: country is required.`;
  if (!nonEmpty(addr.phoneE164)) return `${label}: phoneE164 is required.`;

  const cc = addr.country.trim().toUpperCase();
  if (cc === 'GB' && !nonEmpty(addr.town))
    return `${label}: town (Post Town) is required for UK addresses.`;

  return null;
}

// Short, human-friendly order code (avoids 0/O and 1/I)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeDisplayId(len = 8) {
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

function isUniqueDisplayIdCollision(err: unknown) {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: string }).code === 'P2002' &&
    Array.isArray((err as { meta?: { target?: string[] } }).meta?.target) &&
    (err as { meta?: { target?: string[] } }).meta!.target!.includes('displayId')
  );
}

export async function POST(req: NextRequest) {
  // ---------- 1) AuthZ: HEAD/STAFF only ----------
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  const role = (token?.role ?? 'VIEWER') as Role;
  // HEAD only. This places a complete order without any payment, so it is a
  // way to make the books show a sale that never happened. STAFF were allowed
  // here; they no longer are.
  if (!token || role !== 'HEAD') return bad('FORBIDDEN', 403);

  // ---------- 2) Parse & validate body ----------
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return bad('INVALID_JSON');
  }

  const body = raw as Partial<PlaceOrderBody>;

  const items = Array.isArray(body.items) ? body.items.filter(isLine) : [];
  const contactEmail = (body.contactEmail ?? '').trim();

  const shipping = body.shippingAddress;
  const billingSame = body.billingSameAsShipping ?? true;
  const billing = (billingSame ? shipping : body.billingAddress) ?? null;

  const currency = (body.currency ?? 'GBP').toUpperCase();
  const notes = body.notes ?? null;

  if (!items.length) return bad('NO_ITEMS');
  if (!contactEmail) return bad('NO_EMAIL');
  if (!isAddr(shipping)) return bad('INVALID_SHIPPING');
  if (!billing || !isAddr(billing)) return bad('INVALID_BILLING');

  // ✅ courier-required fields (aligned to UI rules)
  const shipErr = requireCourierFields(shipping, 'shipping');
  if (shipErr) return bad(shipErr);

  const billErr = requireCourierFields(billing, 'billing');
  if (billErr) return bad(billErr);

  // ---------- 3) Evaluate offers + add free items ----------
  // Fetch product categories for matching
  const productIds = items.map((i) => i.productId).filter(Boolean) as string[];
  const products = productIds.length
    ? await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, categoryId: true, price: true }
      })
    : [];

  // ✅ SECURITY: validate prices against DB
  const priceById = new Map(products.map((p) => [p.id, Math.round((p.price ?? 0) * 100)]));
  for (const it of items) {
    if (!it.productId) continue;
    const dbPricePence = priceById.get(it.productId);
    if (dbPricePence && dbPricePence > 0 && it.unitPrice !== dbPricePence) {
      return bad(`Price mismatch for item: expected ${dbPricePence}p, got ${it.unitPrice}p.`);
    }
  }

  // Expand child → parent category for offer matching
  const childCatIds = [...new Set(products.map((p) => p.categoryId).filter(Boolean) as string[])];
  const parentCatMap = new Map<string, string>();
  if (childCatIds.length) {
    const cats = await prisma.category.findMany({
      where: { id: { in: childCatIds }, parentId: { not: null } },
      select: { id: true, parentId: true }
    });
    for (const c of cats) {
      if (c.parentId) parentCatMap.set(c.id, c.parentId);
    }
  }
  const catById = new Map(
    products.map((p) => [
      p.id,
      p.categoryId ? (parentCatMap.get(p.categoryId) ?? p.categoryId) : null
    ])
  );

  const offersAll = await getOffers();
  const offerResult = evaluateOffers(offersAll, {
    lines: items.map((it) => ({
      productId: it.productId ?? undefined,
      name: it.name,
      unitPricePence: Math.trunc(it.unitPrice),
      qty: Math.max(1, Math.trunc(it.quantity)),
      categoryId: it.productId ? (catById.get(it.productId) ?? undefined) : undefined
    }))
  });

  // Merge free items from BOGOF into the items list
  const allItems = [...items];
  for (const a of offerResult.autoAdd) {
    allItems.push({
      productId: a.productId ?? null,
      sku: a.sku ?? null,
      name: a.name,
      unitPrice: 0,
      quantity: Math.max(1, Math.trunc(a.qty)),
      imageUrl: null
    });
  }

  // ---------- 4) Recompute totals on server ----------
  const subtotal = allItems
    .filter((it) => it.unitPrice > 0)
    .reduce((sum, it) => {
      return sum + Math.max(0, Math.trunc(it.unitPrice)) * Math.max(1, Math.trunc(it.quantity));
    }, 0);

  const shippingTotal = Number.isFinite(body.totals?.shipping)
    ? Math.max(0, Math.trunc(body.totals!.shipping!))
    : 0;
  const discountTotal = Number.isFinite(body.totals?.discount)
    ? Math.max(0, Math.trunc(body.totals!.discount!))
    : 0;
  const taxTotal = Number.isFinite(body.totals?.tax)
    ? Math.max(0, Math.trunc(body.totals!.tax!))
    : 0;

  const grandTotal = subtotal + shippingTotal - discountTotal + taxTotal;
  if (grandTotal <= 0) return bad('TOTAL_LEQ_ZERO');

  // ---------- 5) Create order + lines + addresses + test payment ----------
  try {
    let created: { id: string; displayId: string } | null = null;
    let lastErr: unknown;

    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const displayId = makeDisplayId(8);

        created = await prisma.order.create({
          data: {
            displayId,
            contactEmail,
            currency,

            // ✅ enums as strings (Prisma accepts these)
            status: 'PAID',
            paymentStatus: 'CAPTURED',

            subtotal,
            shippingTotal,
            discountTotal,
            taxTotal,
            grandTotal,
            notes,

            // ✅ align: store town + phone for both addresses
            shippingAddress: {
              create: {
                firstName: shipping.firstName ?? null,
                lastName: shipping.lastName ?? null,
                line1: shipping.line1,
                line2: shipping.line2 ?? null,
                city: shipping.city ?? '',
                town: shipping.town ?? null,
                postcode: shipping.postcode,
                country: shipping.country.toUpperCase(),
                phoneE164: shipping.phoneE164 ?? null,
                kind: 'SHIPPING'
              }
            },
            billingAddress: {
              create: {
                firstName: billing.firstName ?? null,
                lastName: billing.lastName ?? null,
                line1: billing.line1,
                line2: billing.line2 ?? null,
                city: billing.city ?? '',
                town: billing.town ?? null,
                postcode: billing.postcode,
                country: billing.country.toUpperCase(),
                phoneE164: billing.phoneE164 ?? null,
                kind: 'BILLING'
              }
            },

            items: {
              create: allItems.map((it) => ({
                productId: it.productId ?? null,
                sku: it.sku ?? null,
                name: it.name,
                imageUrl: it.imageUrl ?? null,
                unitPrice: Math.trunc(it.unitPrice),
                quantity: Math.max(1, Math.trunc(it.quantity)),
                lineTotal: Math.trunc(it.unitPrice) * Math.max(1, Math.trunc(it.quantity))
              }))
            },

            paymentProvider: 'test',
            paymentIntentId: null
          },
          select: { id: true, displayId: true }
        });

        break;
      } catch (err) {
        lastErr = err;
        if (isUniqueDisplayIdCollision(err)) continue;
        throw err;
      }
    }

    if (!created) throw lastErr;

    await prisma.payment.create({
      data: {
        orderId: created.id,
        provider: 'test',
        intentId: `test_${created.id}`,
        chargeId: `test_${created.id}_ch`,
        amountPence: grandTotal,
        currency,

        // ✅ enums as strings
        status: 'CAPTURED',

        idempotencyKey: `test-${created.id}`
      }
    });

    return NextResponse.json(
      { ok: true, orderId: created.id, displayId: created.displayId },
      { status: 200 }
    );
  } catch (err: unknown) {
    const message =
      (err as { message?: string })?.message ?? (typeof err === 'string' ? err : 'Unknown error');
    console.error('TEST ORDER CREATE FAILED:', message);

    if (process.env.NODE_ENV !== 'production') {
      return NextResponse.json({ ok: false, error: 'DB_ERROR', detail: message }, { status: 500 });
    }
    return bad('Server error', 500);
  }
}
