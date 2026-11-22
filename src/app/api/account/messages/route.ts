// src/app/api/account/messages/route.ts
/**
 * Everything waiting for the signed-in customer in one list: answers to FAQ
 * questions they asked, and contact threads they started.
 *
 * Two sources rather than one table. Merging them would have meant rewriting
 * the FAQ question flow, which already works; a customer does not care which
 * form they used, so the difference is flattened here instead.
 *
 * Scoped to the session user's id throughout. The caller never supplies an id,
 * so there is nothing to tamper with and no way to read someone else's mail.
 */
import { authOptions } from '@/lib/auth-options';
import { prisma } from '@/lib/prisma';
import { safeError } from '@/lib/safe-error';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };
const MAX_REPLY = 5000;

async function currentUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  if (!email) return null;
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  return user?.id ?? null;
}

export async function GET() {
  try {
    const userId = await currentUserId();
    if (!userId) {
      return NextResponse.json(
        { ok: false, error: 'Unauthenticated', messages: [] },
        { status: 401, headers: noStore }
      );
    }

    const [questions, threads] = await Promise.all([
      prisma.faqQuestion.findMany({
        where: { askerUserId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          question: true,
          answer: true,
          status: true,
          createdAt: true,
          answeredAt: true,
          readAt: true
        }
      }),
      prisma.contactThread.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        take: 50,
        include: { messages: { orderBy: { createdAt: 'asc' } } }
      })
    ]);

    const faqMessages = questions.map((q) => ({
      kind: 'question' as const,
      id: q.id,
      // Questions are a single exchange, presented as a two-entry thread so
      // the customer sees one consistent shape.
      title: q.question,
      ref: null as string | null,
      canReply: false,
      unread: q.status === 'ANSWERED' && q.readAt === null,
      updatedAt: (q.answeredAt ?? q.createdAt).getTime(),
      entries: [
        { author: 'CUSTOMER' as const, body: q.question, at: q.createdAt.getTime() },
        ...(q.status === 'ANSWERED' && q.answer
          ? [
              {
                author: 'STAFF' as const,
                body: q.answer,
                at: (q.answeredAt ?? q.createdAt).getTime()
              }
            ]
          : [])
      ]
    }));

    const contactMessages = threads.map((t) => ({
      kind: 'contact' as const,
      id: t.id,
      title: t.subject || 'Your message to us',
      ref: t.ref,
      canReply: t.status !== 'CLOSED',
      unread: Boolean(t.lastStaffAt) && t.customerReadAt === null,
      updatedAt: t.updatedAt.getTime(),
      entries: t.messages.map((m) => ({
        author: m.author,
        body: m.body,
        at: m.createdAt.getTime()
      }))
    }));

    const messages = [...faqMessages, ...contactMessages].sort(
      (a, b) => b.updatedAt - a.updatedAt
    );

    return NextResponse.json({ ok: true, messages }, { headers: noStore });
  } catch (e) {
    const { message, code } = safeError(e, 'GET /api/account/messages');
    return NextResponse.json(
      { ok: false, error: message, code, messages: [] },
      { status: 500, headers: noStore }
    );
  }
}

/**
 * Mark everything read, or add a reply to one of the customer's own contact
 * threads.
 */
export async function POST(req: Request) {
  try {
    const userId = await currentUserId();
    if (!userId) {
      return NextResponse.json({ ok: false, error: 'Unauthenticated' }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as { threadId?: string; reply?: string };

    // ── Reply to a contact thread ──
    if (body.threadId) {
      const reply = body.reply?.trim().slice(0, MAX_REPLY);
      if (!reply) {
        return NextResponse.json({ ok: false, error: 'Write a message first.' }, { status: 400 });
      }

      // The userId in the WHERE is what stops one customer posting into
      // another's thread; an unmatched id simply finds nothing.
      const thread = await prisma.contactThread.findFirst({
        where: { id: body.threadId, userId },
        select: { id: true, status: true }
      });
      if (!thread) {
        return NextResponse.json({ ok: false, error: 'Thread not found.' }, { status: 404 });
      }
      if (thread.status === 'CLOSED') {
        return NextResponse.json(
          { ok: false, error: 'This conversation is closed. Please start a new message.' },
          { status: 409 }
        );
      }

      const now = new Date();
      await prisma.$transaction([
        prisma.contactMessage.create({
          data: { threadId: thread.id, author: 'CUSTOMER', body: reply }
        }),
        prisma.contactThread.update({
          where: { id: thread.id },
          // Back to NEW: the customer has written, so it is waiting on staff.
          data: { status: 'NEW', lastCustomerAt: now }
        })
      ]);

      try {
        await prisma.notification.create({
          data: {
            kind: 'contact_message',
            title: 'Customer replied to a message',
            body: reply.slice(0, 140),
            link: '/admin/messages'
          }
        });
      } catch (e) {
        console.error('[account/messages] notification failed', e);
      }

      return NextResponse.json({ ok: true }, { headers: noStore });
    }

    // ── Mark read ──
    await Promise.all([
      prisma.faqQuestion.updateMany({
        where: { askerUserId: userId, status: 'ANSWERED', readAt: null },
        data: { readAt: new Date() }
      }),
      prisma.contactThread.updateMany({
        where: { userId, customerReadAt: null, lastStaffAt: { not: null } },
        data: { customerReadAt: new Date() }
      })
    ]);

    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    const { message, code } = safeError(e, 'POST /api/account/messages');
    return NextResponse.json({ ok: false, error: message, code }, { status: 500 });
  }
}
