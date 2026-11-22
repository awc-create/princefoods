// src/app/api/contact/route.ts
/**
 * Messages sent from the public Contact page.
 *
 * This endpoint did not exist. The contact form posted here, got a 404, and
 * the client — which only caught network errors — still told the customer
 * "Thanks, we've got it. We'll reply within 24-48 hours." Every message sent
 * through the site was discarded.
 *
 * A submission now creates a thread with its first message, raises an admin
 * notification, and emails support. The reply lands back on the thread, and a
 * signed-in sender sees it in their account under Messages.
 */
import { authOptions } from '@/lib/auth-options';
import { sendContactReceiptToSupport } from '@/lib/email';
import { toJson } from '@/lib/json';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { getClientIp, tooManyRequests } from '@/lib/rate-limit-response';
import { safeError } from '@/lib/safe-error';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX = { name: 120, email: 254, phone: 40, address: 300, subject: 200, message: 5000 };

/** Loose on purpose: just enough to reject obvious nonsense. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Body {
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  subject?: string;
  message?: string;
  /** Honeypot. Real people never see this field. */
  company?: string;
}

const clip = (v: string | undefined, n: number) => v?.trim().slice(0, n) ?? '';

/**
 * Short, unambiguous reference. No vowels, so a generated ref can't spell
 * something unfortunate, and no 0/O or 1/I to misread over the phone.
 */
function makeRef(): string {
  const alphabet = '23456789BCDFGHJKLMNPQRSTVWXYZ';
  let out = '';
  for (let i = 0; i < 6; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

export async function POST(req: Request) {
  // Unauthenticated endpoint that writes rows and sends mail.
  const ip = getClientIp(req);
  const limit = rateLimit(`contact:${ip}`, { limit: 5, windowSecs: 900 });
  if (!limit.allowed) return tooManyRequests(limit);

  try {
    const body = (await req.json()) as Body;

    // Honeypot: accept silently so a bot learns nothing, but store nothing.
    if (body.company?.trim()) {
      return NextResponse.json({ ok: true });
    }

    const name = clip(body.name, MAX.name);
    const email = clip(body.email, MAX.email).toLowerCase();
    const message = clip(body.message, MAX.message);

    if (!name || !email || !message) {
      return NextResponse.json(
        { ok: false, error: 'Please fill in your name, email and message.' },
        { status: 400 }
      );
    }
    if (!EMAIL_RE.test(email)) {
      return NextResponse.json(
        { ok: false, error: 'That email address does not look right.' },
        { status: 400 }
      );
    }

    // Identify a signed-in sender from the session, never from the body:
    // otherwise anyone could attach their message to someone else's account.
    const session = await getServerSession(authOptions);
    const sessionEmail = session?.user?.email?.toLowerCase() ?? null;
    let userId: string | null = null;
    if (sessionEmail) {
      const user = await prisma.user.findUnique({
        where: { email: sessionEmail },
        select: { id: true }
      });
      userId = user?.id ?? null;
    }

    const subject = clip(body.subject, MAX.subject);

    const thread = await prisma.contactThread.create({
      data: {
        ref: makeRef(),
        name,
        email,
        phone: clip(body.phone, MAX.phone) || null,
        address: clip(body.address, MAX.address) || null,
        subject: subject || null,
        userId,
        messages: { create: [{ author: 'CUSTOMER', body: message }] }
      },
      select: { id: true, ref: true }
    });

    // Notification and email are best-effort: the message is already saved,
    // and failing either must not tell the customer their message was lost.
    try {
      await prisma.notification.create({
        data: {
          kind: 'contact_message',
          title: `New contact message from ${name}`,
          body: (subject || message).slice(0, 140),
          link: '/admin/messages',
          meta: toJson({ threadId: thread.id, ref: thread.ref, email })
        }
      });
    } catch (e) {
      console.error('[contact] notification failed', e);
    }

    try {
      await sendContactReceiptToSupport({
        ref: thread.ref,
        name,
        email,
        phone: clip(body.phone, MAX.phone),
        subject,
        message
      });
    } catch (e) {
      console.error('[contact] support email failed', e);
    }

    return NextResponse.json({ ok: true, ticketId: thread.ref });
  } catch (e) {
    const { message, code } = safeError(
      e,
      'POST /api/contact',
      'We could not send that just now. Please try again, or email support@prince-foods.com.'
    );
    return NextResponse.json({ ok: false, error: message, code }, { status: 500 });
  }
}
