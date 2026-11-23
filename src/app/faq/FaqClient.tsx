'use client';

/**
 * Public FAQ page.
 *
 * Entries are grouped under admin-set section headings, with filter chips to
 * narrow to one section. Previously everything was one flat list split into two
 * columns by index parity, so the admin's ordering became a left/right zigzag
 * and there was no way to say "these three are about delivery".
 *
 * Open state is keyed by the entry's id rather than its position. The old
 * `faq-L-3` style keys meant a shared link broke as soon as anyone reordered
 * or added an FAQ, because the link pointed at a slot, not an answer.
 */

import type { FAQItem, FAQSettingsDTO } from '@/types/faqSettings';
import { useEffect, useMemo, useRef, useState } from 'react';
import styles from './Faq.module.scss';

/* A blank category must fall through to this bucket, so the three places that
   resolve one use `||` rather than `??`: `??` would keep '' as a real section
   name and render a heading with no text. */
/* eslint-disable @typescript-eslint/prefer-nullish-coalescing */
const UNGROUPED = '__ungrouped__';

interface SignedInAs {
  email: string;
  name: string;
}

function highlight(text: string, q: string) {
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className={styles.hl}>{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export default function FaqClient({
  initial,
  signedInAs = null,
  initialQuery = ''
}: {
  initial: FAQSettingsDTO;
  signedInAs?: SignedInAs | null;
  /** Pre-fills the search box, so links like /faq?q=delivery land usefully. */
  initialQuery?: string;
}) {
  const heading = initial.heading;
  const subheading = initial.subheading ?? '';
  const items = initial.items;

  const [query, setQuery] = useState(initialQuery);
  const [section, setSection] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [ask, setAsk] = useState<{
    state: 'idle' | 'sending' | 'sent' | 'error';
    message: string;
  }>({ state: 'idle', message: '' });

  const panelRefs = useRef<Record<string, HTMLDivElement | null>>({});

  /** Section names in the order the admin's positions imply. */
  const sections = useMemo(() => {
    const seen: string[] = [];
    for (const it of items) {
      const c = it.category?.trim() || UNGROUPED;
      if (!seen.includes(c)) seen.push(c);
    }
    // Ungrouped entries read as a catch-all, so they belong last.
    return seen.sort((a, b) => (a === UNGROUPED ? 1 : b === UNGROUPED ? -1 : 0));
  }, [items]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (section && (it.category?.trim() || UNGROUPED) !== section) return false;
      if (!q) return true;
      return `${it.question} ${it.answer}`.toLowerCase().includes(q);
    });
  }, [items, query, section]);

  /** Visible entries, bucketed by section and keeping admin order. */
  const grouped = useMemo(() => {
    const map = new Map<string, FAQItem[]>();
    for (const it of matches) {
      const c = it.category?.trim() || UNGROUPED;
      if (!map.has(c)) map.set(c, []);
      map.get(c)!.push(it);
    }
    return sections
      .filter((s) => map.has(s))
      .map((s) => ({ section: s, entries: map.get(s)! }));
  }, [matches, sections]);
  /* eslint-enable @typescript-eslint/prefer-nullish-coalescing */

  // Open the entry named in the URL hash, on load and on later hash changes.
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.replace('#', '');
      if (!h.startsWith('faq-')) return;
      const id = h.slice(4);
      if (!items.some((i) => i.id === id)) return;
      setOpenId(id);
      setTimeout(() => document.getElementById(h)?.scrollIntoView({ block: 'center' }), 0);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, [items]);

  function toggle(id: string) {
    const next = openId === id ? null : id;
    setOpenId(next);
    if (next) history.replaceState(null, '', `#faq-${next}`);
  }

  async function submitQuestion(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const question = String(fd.get('q') ?? '').trim();

    if (!question) {
      setAsk({ state: 'error', message: 'Please type a question first.' });
      return;
    }

    const email = String(fd.get('email') ?? '').trim();
    const name = String(fd.get('name') ?? '').trim();
    const company = String(fd.get('company') ?? '').trim();

    setAsk({ state: 'sending', message: '' });
    try {
      const res = await fetch('/api/faq/question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, email, name, company })
      });

      // fetch() does NOT throw on 4xx/5xx — without this check a rejected or
      // rate-limited question still told the customer it had been received.
      if (!res.ok) {
        const msg =
          res.status === 429
            ? 'You’ve sent a few questions already. Please try again in a little while.'
            : res.status === 400
              ? 'That email address doesn’t look right. Please check it, or leave it blank.'
              : 'Sorry, we couldn’t send that just now. Please try again later.';
        setAsk({ state: 'error', message: msg });
        return;
      }

      const json = (await res.json().catch(() => ({}))) as { willReply?: boolean };
      form.reset();
      setAsk({
        state: 'sent',
        // Only promise a reply when there's somewhere to send one.
        message: json.willReply
          ? 'Thanks, we’ve got your question and we’ll reply by email.'
          : 'Thanks, we’ve received your question. Add an email next time if you’d like a reply.'
      });
    } catch {
      setAsk({
        state: 'error',
        message: 'Sorry, we couldn’t send that just now. Please check your connection.'
      });
    }
  }

  // Only worth offering filters when there is more than one real section.
  const showFilters = sections.filter((s) => s !== UNGROUPED).length > 1;

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.head}>
          <h1 className={styles.title}>{heading}</h1>
          {subheading && <p className={styles.sub}>{subheading}</p>}

          <div className={styles.tools}>
            <input
              className={styles.search}
              type="search"
              placeholder="Search questions…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search FAQs"
            />
          </div>

          {showFilters && (
            <div className={styles.chips} role="group" aria-label="Filter by section">
              <button
                type="button"
                className={`${styles.chip} ${section === null ? styles.chipOn : ''}`}
                aria-pressed={section === null}
                onClick={() => setSection(null)}
              >
                All
              </button>
              {sections.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`${styles.chip} ${section === s ? styles.chipOn : ''}`}
                  aria-pressed={section === s}
                  onClick={() => setSection(section === s ? null : s)}
                >
                  {s === UNGROUPED ? 'Other' : s}
                </button>
              ))}
            </div>
          )}
        </header>

        {items.length === 0 ? (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>No questions published yet</p>
            <p className={styles.emptyText}>
              We&rsquo;re still putting this page together. If there&rsquo;s something you&rsquo;d
              like to know, ask below and we&rsquo;ll get back to you.
            </p>
          </div>
        ) : grouped.length === 0 ? (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>
              {query ? <>No questions match &ldquo;{query}&rdquo;</> : 'Nothing in this section'}
            </p>
            <p className={styles.emptyText}>
              Try a different word, or ask us directly using the box below.
            </p>
            <button
              type="button"
              className={styles.emptyBtn}
              onClick={() => {
                setQuery('');
                setSection(null);
              }}
            >
              Clear filters
            </button>
          </div>
        ) : (
          grouped.map(({ section: name, entries }) => (
            <section key={name} className={styles.group}>
              {/* A lone ungrouped bucket needs no heading — it IS the page. */}
              {(name !== UNGROUPED || grouped.length > 1) && (
                <h2 className={styles.groupTitle}>{name === UNGROUPED ? 'Other' : name}</h2>
              )}

              <div className={styles.cols}>
                {entries.map((f) => {
                  const expanded = openId === f.id;
                  const domId = `faq-${f.id}`;
                  return (
                    <article
                      key={f.id}
                      id={domId}
                      className={`${styles.item} ${expanded ? styles.expanded : ''}`}
                    >
                      <h3 className={styles.h2}>
                        <button
                          className={styles.trigger}
                          aria-expanded={expanded}
                          aria-controls={`${domId}-panel`}
                          onClick={() => toggle(f.id)}
                        >
                          <span className={styles.q}>{highlight(f.question, query)}</span>
                          <span className={styles.chev} aria-hidden />
                        </button>
                      </h3>

                      <div
                        id={`${domId}-panel`}
                        className={`${styles.panel} ${expanded ? styles.opening : ''}`}
                        role="region"
                        ref={(el) => {
                          panelRefs.current[f.id] = el;
                        }}
                        style={{ maxHeight: expanded ? undefined : '0px' }}
                      >
                        <div className={styles.panelInner}>
                          <p className={styles.answer}>{highlight(f.answer, query)}</p>

                          <div className={styles.rowRight}>
                            <button
                              className={styles.linkBtn}
                              type="button"
                              onClick={() => {
                                const hash = `#${domId}`;
                                history.replaceState(null, '', hash);
                                navigator.clipboard?.writeText(
                                  `${location.origin}${location.pathname}${hash}`
                                );
                              }}
                              aria-label="Copy link to this answer"
                              title="Copy link"
                            >
                              Link
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))
        )}

        {/* Ask-a-question box */}
        <form className={styles.ask} onSubmit={submitQuestion}>
          <h3 className={styles.askTitle}>Didn’t find what you need?</h3>

          {/* Guidance belongs above the fields. It used to sit at the bottom,
              where "leave an email and we'll answer you directly" arrived
              after the person had already decided whether to fill that box. */}
          <p className={styles.askLead}>
            {signedInAs ? (
              <>
                Ask us anything. We’ll reply to <strong>{signedInAs.email}</strong> and the
                answer will appear in your account under Messages.
              </>
            ) : (
              <>Ask us anything. Add your email if you’d like a reply.</>
            )}
          </p>

          {/* Honeypot: positioned off-screen rather than display:none, which
              some bots skip, and kept out of tab order and screen readers. */}
          <div className={styles.hp} aria-hidden>
            <label htmlFor="faq-company">Company</label>
            <input id="faq-company" name="company" tabIndex={-1} autoComplete="off" />
          </div>

          <div className={styles.askRow}>
            <input
              name="q"
              className={styles.askInput}
              placeholder="Ask us a question…"
              maxLength={500}
              disabled={ask.state === 'sending'}
            />
            <button className={styles.askBtn} disabled={ask.state === 'sending'}>
              {ask.state === 'sending' ? 'Sending…' : 'Send'}
            </button>
          </div>

          {!signedInAs && (
            <div className={styles.askContact}>
              <input
                name="name"
                className={styles.askInput}
                placeholder="Your name (optional)"
                maxLength={80}
                autoComplete="name"
                disabled={ask.state === 'sending'}
              />
              <input
                name="email"
                type="email"
                className={styles.askInput}
                placeholder="Your email (optional, for a reply)"
                maxLength={254}
                autoComplete="email"
                disabled={ask.state === 'sending'}
              />
            </div>
          )}

          {ask.message && (
            <p
              className={`${styles.askStatus} ${
                ask.state === 'error' ? styles.askErr : styles.askOk
              }`}
              role="status"
            >
              {ask.message}
            </p>
          )}

          <p className={styles.askHelp}>Popular questions may also be added to this page.</p>
        </form>
      </div>
    </div>
  );
}
