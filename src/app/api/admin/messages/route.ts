// src/app/api/admin/messages/route.ts
/**
 * Contact threads for the admin.
 *
 * GET  — list threads with their messages.
 * POST — reply to a thread (and email the customer), or close it.
 */
import { sendContactReplyEmail } from '@/lib/email';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/require-admin';
import { safeError } from '@/lib/safe-error';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };
const MAX_REPLY = 5000;

export async function GET() {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const threads = await prisma.contactThread.findMany({
      // Waiting-on-us first, then most recently active.
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
      take: 100,
      include: { messages: { orderBy: { createdAt: 'asc' } } }
    });

    return NextResponse.json(
      {
        ok: true,
        threads: threads.map((t) => ({
          id: t.id,
          ref: t.ref,
          name: t.name,
          email: t.email,
          phone: t.phone,
          address: t.address,
          subject: t.subject,
          status: t.status,
          hasAccount: Boolean(t.userId),
          createdAt: t.createdAt.getTime(),
          updatedAt: t.updatedAt.getTime(),
          messages: t.messages.map((m) => ({
            id: m.id,
            author: m.author,
            body: m.body,
            staffEmail: m.staffEmail,
            createdAt: m.createdAt.getTime()
          }))
        }))
      },
      { headers: noStore }
    );
  } catch (e) {
    const { message, code } = safeError(e, 'GET /api/admin/messages');
    return NextResponse.json(
      { ok: false, error: message, code, threads: [] },
      { status: 500, headers: noStore }
    );
  }
}

export async function POST(req: Request) {
  const guard = await requireAdmin({ write: true });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as { id?: string; reply?: string; close?: boolean };
    const id = body.id?.trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Missing thread id.' }, { status: 400 });
    }

    const thread = await prisma.contactThread.findUnique({ where: { id } });
    if (!thread) {
      return NextResponse.json({ ok: false, error: 'Thread not found.' }, { status: 404 });
    }

    if (body.close) {
      await prisma.contactThread.update({ where: { id }, data: { status: 'CLOSED' } });
      return NextResponse.json({ ok: true, status: 'CLOSED' }, { headers: noStore });
    }

    const reply = body.reply?.trim().slice(0, MAX_REPLY);
    if (!reply) {
      return NextResponse.json(
        { ok: false, error: 'Write a reply first, or close the thread.' },
        { status: 400 }
      );
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.contactMessage.create({
        data: { threadId: id, author: 'STAFF', body: reply, staffEmail: guard.user.email ?? null }
      }),
      prisma.contactThread.update({
        where: { id },
        data: {
          status: 'ANSWERED',
          lastStaffAt: now,
          // A new reply is unread again, even if an earlier one was read.
          customerReadAt: null
        }
      })
    ]);

    // After the commit: an email that fails must not roll back a saved reply.
    let emailed = false;
    let emailError: string | null = null;
    try {
      await sendContactReplyEmail({
        to: thread.email,
        name: thread.name,
        ref: thread.ref,
        reply
      });
      emailed = true;
    } catch (e) {
      emailError = safeError(e, 'POST /api/admin/messages (email)').message;
    }

    return NextResponse.json({ ok: true, emailed, emailError }, { headers: noStore });
  } catch (e) {
    const { message, code } = safeError(
      e,
      'POST /api/admin/messages',
      'Could not send that reply. Please try again.'
    );
    return NextResponse.json({ ok: false, error: message, code }, { status: 500 });
  }
}

/**
 * Permanently remove a contact thread and its messages.
 *
 * For spam and test submissions. Closing a thread is the normal way to finish
 * with a real one; this is irreversible, and the messages go with it via the
 * cascade on ContactMessage.
 */
export async function DELETE(req: Request) {
  const guard = await requireAdmin({ write: true });
  if (!guard.ok) return guard.response;

  try {
    const id = new URL(req.url).searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Missing thread id.' }, { status: 400 });
    }

    const { count } = await prisma.contactThread.deleteMany({ where: { id } });
    return NextResponse.json({ ok: true, deleted: count }, { headers: noStore });
  } catch (e) {
    const { message, code } = safeError(
      e,
      'DELETE /api/admin/messages',
      'Could not delete that message. Please try again.'
    );
    return NextResponse.json({ ok: false, error: message, code }, { status: 500 });
  }
}
