// src/app/api/admin/site/contact/route.ts
/**
 * Read and write the Contact page's content.
 *
 * GET is open to any admin so the editor can be opened; saving is a write.
 */
import {
  CONTACT_DEFAULTS,
  CONTACT_SETTINGS_KEY,
  contactRowToDto
} from '@/lib/contact-defaults';
import { toJson } from '@/lib/json';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/require-admin';
import { safeError } from '@/lib/safe-error';
import type { ContactSettingsDTO } from '@/types/contactSettings';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

export async function GET() {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const row = await prisma.appSetting.findUnique({ where: { key: CONTACT_SETTINGS_KEY } });
    return NextResponse.json(
      { ok: true, data: contactRowToDto(row?.value ?? null) },
      { headers: noStore }
    );
  } catch (e) {
    const { message, code } = safeError(e, 'GET /api/admin/site/contact');
    // Still let the editor open on the defaults rather than showing an error
    // page: a read-only or full database should not block editing entirely.
    return NextResponse.json(
      { ok: true, data: CONTACT_DEFAULTS, readOnly: true, warning: message, code },
      { headers: noStore }
    );
  }
}

export async function POST(req: Request) {
  const guard = await requireAdmin({ write: true });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as ContactSettingsDTO;
    const clean = contactRowToDto(body);

    await prisma.appSetting.upsert({
      where: { key: CONTACT_SETTINGS_KEY },
      create: { key: CONTACT_SETTINGS_KEY, value: toJson(clean) },
      update: { value: toJson(clean) }
    });

    try {
      await prisma.notification.create({
        data: {
          kind: 'contact_update',
          title: 'Contact page updated',
          body: `Heading: ${clean.heading}`,
          link: '/admin/site/contact'
        }
      });
    } catch (e) {
      console.error('[site/contact] notification failed', e);
    }

    return NextResponse.json({ ok: true, data: clean }, { headers: noStore });
  } catch (e) {
    const { message, code } = safeError(
      e,
      'POST /api/admin/site/contact',
      'Could not save the Contact page. Please try again.'
    );
    const status = code === 'VALIDATION' ? 400 : 500;
    return NextResponse.json({ ok: false, error: message, code }, { status });
  }
}
