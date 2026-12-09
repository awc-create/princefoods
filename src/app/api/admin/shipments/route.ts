// src/app/api/admin/shipments/route.ts
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { NextResponse, type NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/require-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const status = url.searchParams.get('status')?.trim() ?? null;
  const carrier = url.searchParams.get('carrier')?.trim() ?? null;
  const q = url.searchParams.get('q')?.trim() ?? '';
  const page = Math.max(1, Number(url.searchParams.get('page') ?? '1'));
  // The list sends `take`; `pageSize` is kept so an older caller still works.
  const sizeRaw = url.searchParams.get('take') ?? url.searchParams.get('pageSize') ?? '50';
  const pageSize = Math.min(200, Math.max(10, Number(sizeRaw) || 50));
  const skip = (page - 1) * pageSize;

  // Every clause goes into AND. The search and the has-label filter both want
  // an OR of their own, and assigning where.OR twice would silently drop one.
  const and: Prisma.ShipmentWhereInput[] = [];

  if (status) and.push({ status });
  if (carrier) and.push({ carrier: { contains: carrier, mode: 'insensitive' } });

  // "Has label" was offered in the UI and in the dashboard's
  // /admin/shipments?hasLabel=1 link, but nothing here read it, so choosing it
  // changed nothing.
  const hasLabel = (url.searchParams.get('hasLabel') ?? '').trim();
  if (hasLabel === '1') {
    and.push({ OR: [{ NOT: { labelBase64: null } }, { NOT: { labelUrl: null } }] });
  } else if (hasLabel === '0') {
    and.push({ labelBase64: null, labelUrl: null });
  }

  if (q) {
    and.push({
      OR: [
        { waybill: { contains: q, mode: 'insensitive' } },
        { trackingNumber: { contains: q, mode: 'insensitive' } },
        { order: { is: { id: { contains: q, mode: 'insensitive' } } } },
        { order: { is: { displayId: { contains: q, mode: 'insensitive' } } } }
      ]
    });
  }

  const where: Prisma.ShipmentWhereInput = and.length ? { AND: and } : {};

  const [rows, total] = await Promise.all([
    prisma.shipment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: pageSize,
      select: {
        id: true,
        orderId: true,
        carrier: true,
        serviceCode: true,
        waybill: true,
        trackingNumber: true,
        trackingUrl: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        labelUrl: true,
        labelMime: true,
        shippedAt: true,
        trackingEmailSentAt: true,
        // labelBase64 is deliberately not selected: it can be a megabyte per
        // row and the list only needs to know whether one exists. That flag is
        // fetched separately below.
        order: { select: { id: true, displayId: true, contactEmail: true, status: true } }
      }
    }),
    prisma.shipment.count({ where })
  ]);

  // Which shipments have a stored label, without pulling the base64 down.
  const withLabel = new Set(
    (
      await prisma.shipment.findMany({
        where: { id: { in: rows.map((r) => r.id) }, NOT: { labelBase64: null } },
        select: { id: true }
      })
    ).map((r) => r.id)
  );

  // The key is `shipments`: that is what the list page reads. It used to be
  // `rows`, so the page loaded, found nothing under the name it expected and
  // showed "No shipments found" however many shipments existed.
  return NextResponse.json({
    ok: true,
    page,
    pageSize,
    total,
    shipments: rows.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      carrier: r.carrier,
      serviceCode: r.serviceCode,
      waybill: r.waybill,
      trackingNumber: r.trackingNumber,
      trackingUrl: r.trackingUrl,
      status: r.status,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      shippedAt: r.shippedAt,
      trackingEmailSentAt: r.trackingEmailSentAt,
      // The page tests `labelBase64 ?? labelUrl` for truthiness, so a short
      // marker is enough to say "a label is stored" without shipping the PDF.
      labelBase64: withLabel.has(r.id) ? 'stored' : null,
      labelUrl: r.labelUrl,
      labelMime: r.labelMime,
      order: r.order
    }))
  });
}
