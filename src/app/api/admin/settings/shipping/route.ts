// src/app/api/admin/settings/shipping/route.ts
import {
  getWarehouseSettings,
  upsertWarehouseSettings,
  type ApcWarehouseSettings
} from '@/lib/admin-settings';
import { NextResponse, type NextRequest } from 'next/server';
import { safeErrorMessage } from '@/lib/safe-error';
import { requireAdmin } from '@/lib/require-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  // Readable by any admin, not HEAD-only.
  //
  // Buying an APC label is `requireAdmin()` (STAFF allowed) and so is loading
  // services, but this read was HEAD-only. A STAFF member opening the label
  // modal got a 401 here, the prefill silently fell back to blank fields, and
  // because services need a pickup postcode the only visible symptom was
  // "No services loaded" — with nothing pointing at permissions.
  //
  // Changing the warehouse address is still HEAD-only (see POST below).
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const data = await getWarehouseSettings();
    return NextResponse.json({ ok: true, data });
  } catch (e) {
    const msg = safeErrorMessage(e, '/api/admin/settings/shipping');
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

type Body = Partial<ApcWarehouseSettings>;

export async function POST(req: NextRequest) {
  const guard = await requireAdmin({ write: true, head: true });
  if (!guard.ok) return guard.response;

  try {
    const b = (await req.json()) as Body;

    // Light validation (you can swap to zod later)
    const missing: string[] = [];
    const reqd: (keyof ApcWarehouseSettings)[] = [
      'companyName',
      'contactName',
      'email',
      'phone',
      'address1',
      'city',
      'postcode',
      'countryCode'
    ];
    for (const k of reqd) {
      const v = b[k];
      if (!v || String(v).trim() === '') missing.push(k);
    }
    if (missing.length) {
      return NextResponse.json(
        { ok: false, error: `Missing ${missing.join(', ')}` },
        { status: 400 }
      );
    }

    // Normalise/format for APC
    const payload: ApcWarehouseSettings = {
      companyName: String(b.companyName!).trim(),
      contactName: String(b.contactName!).trim(),
      email: String(b.email!).trim(),
      phone: String(b.phone!).trim(),
      address1: String(b.address1!).trim(),
      address2: (b.address2 ?? '').trim(),
      city: String(b.city!).trim(),
      postcode: String(b.postcode!).trim().toUpperCase(),
      countryCode: String(b.countryCode!).trim().toUpperCase()
    };

    const saved = await upsertWarehouseSettings(payload);
    return NextResponse.json({ ok: true, data: saved });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Failed to save shipping settings';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
