'use client';

/**
 * Everything the customer has sent us and everything we've sent back: answers
 * to FAQ questions, and contact threads they can carry on replying to.
 *
 * One list rather than separate "questions" and "contact" tabs. People don't
 * remember which form they used, so splitting it would make them hunt.
 *
 * Opening the tab marks everything read, which clears the badge in the tab
 * bar: they have, by definition, just seen it.
 */

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import styles from './MessagesTab.module.scss';

interface Entry {
  author: 'CUSTOMER' | 'STAFF';
  body: string;
  at: number;
}

interface Message {
  kind: 'question' | 'contact';
  id: string;
  title: string;
  ref: string | null;
  canReply: boolean;
  unread: boolean;
  updatedAt: number;
  entries: Entry[];
}

function when(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

export default function MessagesTab({ onRead }: { onRead?: () => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/account/messages', { cache: 'no-store' });
      const json = (await res.json()) as { ok: boolean; messages?: Message[] };
      if (!res.ok || !json.ok) {
        setState('error');
        return;
      }
      setMessages(json.messages ?? []);
      setState('ready');
      return json.messages ?? [];
    } catch {
      setState('error');
    }
    return [];
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await load();
      if (cancelled) return;
      // Clear the unread flag only once they're actually on screen.
      if ((list ?? []).some((m) => m.unread)) {
        await fetch('/api/account/messages', { method: 'POST' });
        onRead?.();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load, onRead]);

  if (state === 'loading') return <p className={styles.muted}>Loading your messages…</p>;

  if (state === 'error') {
    return (
      <p className={styles.muted}>
        We couldn’t load your messages just now. Please refresh, or email{' '}
        <a href="mailto:support@prince-foods.com">support@prince-foods.com</a>.
      </p>
    );
  }

  if (messages.length === 0) {
    return (
      <div className={styles.empty}>
        <h3 className={styles.emptyTitle}>No messages yet</h3>
        <p className={styles.muted}>
          Ask us anything on the <Link href="/faq">FAQ page</Link> or send us a note from{' '}
          <Link href="/contact">Contact</Link>, and the reply will appear here as well as in your
          inbox.
        </p>
      </div>
    );
  }

  return (
    <ul className={styles.list}>
      {messages.map((m) => (
        <Thread key={`${m.kind}-${m.id}`} m={m} onReplied={() => void load()} />
      ))}
    </ul>
  );
}

function Thread({ m, onReplied }: { m: Message; onReplied: () => void }) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send() {
    const body = reply.trim();
    if (!body) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch('/api/account/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId: m.id, reply: body })
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setErr(json.error ?? 'That didn’t send. Please try again.');
        return;
      }
      setReply('');
      onReplied();
    } catch {
      setErr('Couldn’t reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const awaitingUs = m.entries[m.entries.length - 1]?.author === 'CUSTOMER';

  return (
    <li className={`${styles.item} ${m.unread ? styles.itemUnread : ''}`}>
      <div className={styles.itemHead}>
        <span className={styles.title}>{m.title}</span>
        <span className={styles.tags}>
          <span className={styles.kindTag}>
            {m.kind === 'question' ? 'FAQ question' : 'Message'}
          </span>
          {m.ref && <span className={styles.ref}>#{m.ref}</span>}
          {m.unread && <span className={styles.newDot}>New</span>}
        </span>
      </div>

      <ol className={styles.entries}>
        {m.entries.map((e, i) => (
          <li
            key={i}
            className={e.author === 'STAFF' ? styles.fromStaff : styles.fromCustomer}
          >
            <span className={styles.who}>
              {e.author === 'STAFF' ? 'Prince Foods' : 'You'}
              <time className={styles.date}>{when(e.at)}</time>
            </span>
            <p className={styles.body}>{e.body}</p>
          </li>
        ))}
      </ol>

      {awaitingUs && m.kind === 'contact' && (
        <p className={styles.pending}>We’ve got this and we’ll reply as soon as we can.</p>
      )}

      {m.kind === 'question' && m.entries.length === 1 && (
        <p className={styles.pending}>We’ve got this one and we’ll reply as soon as we can.</p>
      )}

      {m.canReply && (
        <div className={styles.replyBox}>
          <textarea
            className={styles.replyInput}
            rows={3}
            maxLength={5000}
            value={reply}
            placeholder="Reply…"
            disabled={busy}
            onChange={(e) => setReply(e.target.value)}
          />
          {err && <p className={styles.err}>{err}</p>}
          <button
            type="button"
            className={styles.replyBtn}
            disabled={busy || !reply.trim()}
            onClick={() => void send()}
          >
            {busy ? 'Sending…' : 'Send reply'}
          </button>
        </div>
      )}

      {/* FAQ answers have no thread to continue, so point at the route that
          does rather than leaving a dead end. */}
      {m.kind === 'question' && m.entries.length > 1 && (
        <p className={styles.followUp}>
          Need more on this? <Link href="/contact">Send us a message</Link>.
        </p>
      )}
    </li>
  );
}
