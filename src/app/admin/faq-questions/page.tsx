'use client';

/**
 * Questions customers have sent from the FAQ page.
 *
 * This used to be a tab inside the FAQ editor, which meant staff only saw
 * waiting questions if they happened to go in to edit the FAQ list. It is its
 * own page now, linked from the notification raised on every submission.
 *
 * It reads the existing /api/admin/site/faq/get endpoint rather than adding a
 * second one. That response also carries the published FAQs, which this page
 * ignores — a small overfetch of a small table, in exchange for one place
 * where the inbox shape is defined.
 */

import FaqInbox from '@/components/admin/faq/FaqInbox';
import type { FAQInboxItem } from '@/types/faqSettings';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import styles from './page.module.scss';

export default function FaqQuestionsPage() {
  const [items, setItems] = useState<FAQInboxItem[]>([]);
  // Section names already used on the FAQ page, so publishing from here reuses
  // them instead of coining near-duplicate headings.
  const [categories, setCategories] = useState<string[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/site/faq/get', { cache: 'no-store' });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { inbox?: FAQInboxItem[]; items?: { category?: string | null }[] };
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setError(json.error ?? 'Could not load questions.');
        setState('error');
        return;
      }
      setItems(json.data?.inbox ?? []);
      setCategories(
        Array.from(
          new Set(
            (json.data?.items ?? [])
              .map((i) => i.category?.trim())
              .filter((c): c is string => Boolean(c))
          )
        ).sort((a, b) => a.localeCompare(b))
      );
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

  const waiting = items.filter((q) => q.status === 'NEW').length;

  return (
    <div className={styles.wrap}>
      <header className={styles.header}>
        <div>
          <h1>Customer Questions</h1>
          <p className={styles.sub}>
            {state === 'ready'
              ? waiting > 0
                ? `${waiting} waiting for an answer.`
                : 'Nothing waiting for an answer.'
              : 'Questions sent from the FAQ page.'}
          </p>
        </div>
        <Link href="/admin/site/faq" className={styles.link}>
          Edit the FAQ page →
        </Link>
      </header>

      {state === 'loading' && <p className={styles.muted}>Loading…</p>}

      {state === 'error' && (
        <div role="alert" className={styles.error}>
          <strong>Couldn’t load questions.</strong>
          <span>{error}</span>
          <button type="button" className={styles.retry} onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      {state === 'ready' && <FaqInbox items={items} onChanged={load} categories={categories} />}
    </div>
  );
}
