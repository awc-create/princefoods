'use client';

/**
 * Contact messages from the public Contact page, and the conversation with
 * each sender.
 *
 * Deliberately the same shape as the Customer Questions page: a filter row, a
 * list that opens into a reply box, and plain language about whether the
 * customer was actually emailed.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import styles from './page.module.scss';

type Status = 'NEW' | 'ANSWERED' | 'CLOSED';
type Filter = 'open' | 'answered' | 'all';

interface Msg {
  id: string;
  author: 'CUSTOMER' | 'STAFF';
  body: string;
  staffEmail: string | null;
  createdAt: number;
}

interface Thread {
  id: string;
  ref: string;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  subject: string | null;
  status: Status;
  hasAccount: boolean;
  createdAt: number;
  updatedAt: number;
  messages: Msg[];
}

const STATUS_LABEL: Record<Status, string> = {
  NEW: 'Needs a reply',
  ANSWERED: 'Replied',
  CLOSED: 'Closed'
};

function when(ms: number) {
  return new Date(ms).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function AdminMessagesPage() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/messages', { cache: 'no-store' });
      const json = (await res.json()) as { ok: boolean; threads?: Thread[]; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error ?? 'Could not load messages.');
        setState('error');
        return;
      }
      setThreads(json.threads ?? []);
      setError(null);
      setState('ready');
    } catch {
      setError('Could not reach the server.');
      setState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(
    () => ({
      open: threads.filter((t) => t.status === 'NEW').length,
      answered: threads.filter((t) => t.status === 'ANSWERED').length,
      all: threads.length
    }),
    [threads]
  );

  const shown = useMemo(() => {
    if (filter === 'open') return threads.filter((t) => t.status === 'NEW');
    if (filter === 'answered') return threads.filter((t) => t.status === 'ANSWERED');
    return threads;
  }, [threads, filter]);

  return (
    <div className={styles.wrap}>
      <header className={styles.header}>
        <h1>Contact Messages</h1>
        <p className={styles.sub}>
          {state === 'ready'
            ? counts.open > 0
              ? `${counts.open} waiting for a reply.`
              : 'Nothing waiting for a reply.'
            : 'Messages sent from the contact page.'}
        </p>
      </header>

      {state === 'loading' && <p className={styles.muted}>Loading…</p>}

      {state === 'error' && (
        <div role="alert" className={styles.error}>
          <strong>Couldn’t load messages.</strong>
          <span>{error}</span>
          <button type="button" className={styles.retry} onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      {state === 'ready' && (
        <>
          <div className={styles.filters} role="group" aria-label="Filter messages">
            {(['open', 'answered', 'all'] as Filter[]).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                className={`${styles.filter} ${filter === f ? styles.filterOn : ''}`}
                onClick={() => setFilter(f)}
              >
                {f === 'open' ? 'Needs a reply' : f === 'answered' ? 'Replied' : 'Everything'}
                <span className={styles.count}>{counts[f]}</span>
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <div className={styles.empty}>
              {filter === 'open'
                ? 'Nothing waiting. Every message has been answered.'
                : 'Nothing here yet.'}
            </div>
          ) : (
            <ul className={styles.list}>
              {shown.map((t) => (
                <Row
                  key={t.id}
                  t={t}
                  open={openId === t.id}
                  onToggle={() => setOpenId(openId === t.id ? null : t.id)}
                  onChanged={load}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Row({
  t,
  open,
  onToggle,
  onChanged
}: {
  t: Thread;
  open: boolean;
  onToggle: () => void;
  onChanged: () => void | Promise<void>;
}) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  /** Irreversible, and takes the messages with it, so it asks first. */
  async function destroy() {
    if (!window.confirm('Delete this message and its replies permanently? This cannot be undone.'))
      return;
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch(`/api/admin/messages?id=${encodeURIComponent(t.id)}`, {
        method: 'DELETE'
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setResult({ kind: 'err', text: json.error ?? 'Could not delete that.' });
        return;
      }
      await onChanged();
    } catch {
      setResult({ kind: 'err', text: 'Couldn’t reach the server. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  async function send(payload: Record<string, unknown>) {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch('/api/admin/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: t.id, ...payload })
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        emailed?: boolean;
        emailError?: string | null;
      };

      if (!res.ok || !json.ok) {
        setResult({ kind: 'err', text: json.error ?? 'That didn’t send. Please try again.' });
        return;
      }

      if (payload.close) {
        setResult({ kind: 'ok', text: 'Closed.' });
      } else if (json.emailError) {
        setResult({
          kind: 'warn',
          text: `Reply saved, but the email didn’t send: ${json.emailError}`
        });
      } else if (json.emailed) {
        setResult({ kind: 'ok', text: 'Reply sent and emailed.' });
        setReply('');
      }

      await onChanged();
    } catch {
      setResult({ kind: 'err', text: 'Couldn’t reach the server. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  const first = t.messages.find((m) => m.author === 'CUSTOMER');

  return (
    <li className={`${styles.row} ${open ? styles.rowOpen : ''}`}>
      <button type="button" className={styles.head} onClick={onToggle} aria-expanded={open}>
        <span className={styles.headMain}>
          <span className={styles.subject}>{t.subject || first?.body.slice(0, 80) || t.name}</span>
          <span className={styles.meta}>
            <span className={`${styles.pill} ${styles[`pill${t.status}`]}`}>
              {STATUS_LABEL[t.status]}
            </span>
            <span>#{t.ref}</span>
            <span>
              {t.name} ({t.email}){t.hasAccount && ' · has an account'}
            </span>
            <time>{when(t.createdAt)}</time>
          </span>
        </span>
        <span className={styles.chev} aria-hidden>
          {open ? '▴' : '▾'}
        </span>
      </button>

      {open && (
        <div className={styles.body}>
          {(t.phone || t.address) && (
            <p className={styles.contactLine}>
              {t.phone && <>Phone: {t.phone} </>}
              {t.address && <>· Address: {t.address}</>}
            </p>
          )}

          <ol className={styles.thread}>
            {t.messages.map((m) => (
              <li
                key={m.id}
                className={m.author === 'STAFF' ? styles.bubbleStaff : styles.bubbleCustomer}
              >
                <span className={styles.bubbleWho}>
                  {m.author === 'STAFF' ? (m.staffEmail ?? 'Prince Foods') : t.name}
                  <time>{when(m.createdAt)}</time>
                </span>
                <p className={styles.bubbleBody}>{m.body}</p>
              </li>
            ))}
          </ol>

          <label className={styles.field}>
            <span className={styles.label}>Your reply</span>
            <textarea
              className={styles.textarea}
              rows={5}
              maxLength={5000}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder="Write your reply…"
            />
          </label>

          {result && (
            <p
              className={`${styles.result} ${
                result.kind === 'err'
                  ? styles.resultErr
                  : result.kind === 'warn'
                    ? styles.resultWarn
                    : styles.resultOk
              }`}
              role="status"
            >
              {result.text}
            </p>
          )}

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              disabled={busy || !reply.trim()}
              onClick={() => void send({ reply })}
            >
              {busy ? 'Sending…' : 'Send reply'}
            </button>
            {t.status !== 'CLOSED' && (
              <button
                type="button"
                className={styles.ghost}
                disabled={busy}
                onClick={() => void send({ close: true })}
                title="Marks it dealt with, keeping the conversation"
              >
                Close
              </button>
            )}

            <button
              type="button"
              className={`${styles.ghost} ${styles.ghostDanger}`}
              disabled={busy}
              onClick={() => void destroy()}
              title="Removes it permanently. Use for spam or test submissions."
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
