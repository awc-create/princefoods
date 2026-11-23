'use client';

/**
 * Contact page editor.
 *
 * This was a "Contact page editor (coming soon)" stub sitting in the nav as a
 * real item, while every word on the Contact page was hardcoded — including
 * the support address, which appeared five times in the source.
 *
 * Deliberately the same shape as the About editor: tabs across the top, a
 * single Save, and the same status wording, so staff learn one pattern.
 */

import type { ContactSettingsDTO } from '@/types/contactSettings';
import { useCallback, useEffect, useState } from 'react';
import s from '../home/HomeClient.module.scss';

type Tab = 'intro' | 'links' | 'offices';

const EMPTY: ContactSettingsDTO = {
  heading: '',
  intro: '',
  replyTime: '',
  supportEmail: '',
  badges: [],
  quickLinks: [],
  officesHeading: '',
  offices: []
};

function Field({
  label,
  hint,
  children
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={s.field}>
      <span className={s.label}>{label}</span>
      {children}
      {hint && <span className={s.hint}>{hint}</span>}
    </label>
  );
}

const rid = (p: string) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

export default function ContactEditor() {
  const [tab, setTab] = useState<Tab>('intro');
  const [data, setData] = useState<ContactSettingsDTO>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/site/contact', { cache: 'no-store' });
        const json = (await res.json()) as {
          ok: boolean;
          data?: ContactSettingsDTO;
          error?: string;
        };
        if (!mounted) return;
        if (json.ok && json.data) {
          setData(json.data);
          setDirty(false);
        } else if (json.error) {
          setError(json.error);
        }
      } catch {
        if (mounted) setError('Failed to load the Contact page settings.');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const save = useCallback(async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/site/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? 'Save failed');
      setDirty(false);
      setSavedAt(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }, [data]);

  const patch = useCallback((p: Partial<ContactSettingsDTO>) => {
    setData((prev) => ({ ...prev, ...p }));
    setDirty(true);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (dirty && !saving) void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dirty, saving, save]);

  if (loading) return <div style={{ padding: 20 }}>Loading…</div>;

  return (
    <div className={s.wrap}>
      <div className={s.container}>
        <div className={s.header}>
          <h1>Contact Page Editor</h1>
          <div className={s.actions}>
            {!error && dirty && !saving && (
              <span className={`${s.statusText} ${s.statusUnsaved}`}>Unsaved changes</span>
            )}
            {savedAt && !dirty && !error && (
              <span className={`${s.statusText} ${s.statusSaved}`}>All changes saved</span>
            )}
            <button className={s.saveBtn} onClick={save} disabled={saving}>
              {saving ? 'Saving…' : error ? 'Try saving again' : dirty ? 'Save Changes' : 'Saved'}
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              padding: '12px 14px',
              margin: '0 0 14px',
              borderRadius: 10,
              border: '1px solid #fecaca',
              background: '#fef2f2',
              color: '#7f1d1d'
            }}
          >
            <strong>Your changes were NOT saved</strong>
            <div style={{ fontSize: 13.5, marginTop: 2 }}>{error}</div>
          </div>
        )}

        <div className={s.tabs} role="tablist" aria-label="Contact sections">
          {(['intro', 'links', 'offices'] as Tab[]).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={`${s.tab} ${tab === t ? s.tabActive : ''}`}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>

        <div className={s.panel}>
          {tab === 'intro' && (
            <section className={s.section}>
              <div className={s.sectionHeader}>
                <h2>HEADING & INTRO</h2>
              </div>
              <div className={s.sectionBody}>
                <Field label="Heading">
                  <input
                    className={s.input}
                    value={data.heading}
                    onChange={(e) => patch({ heading: e.target.value })}
                  />
                </Field>

                <Field
                  label="Intro paragraph"
                  hint="Write {hours} where the reply time should appear."
                >
                  <textarea
                    className={s.input}
                    rows={3}
                    value={data.intro}
                    onChange={(e) => patch({ intro: e.target.value })}
                  />
                </Field>

                <div className={s.grid2}>
                  <Field label="Reply time" hint="e.g. 24-48 hours">
                    <input
                      className={s.input}
                      value={data.replyTime}
                      onChange={(e) => patch({ replyTime: e.target.value })}
                    />
                  </Field>
                  <Field
                    label="Support email"
                    hint="Shown on the page and used in its error messages."
                  >
                    <input
                      className={s.input}
                      value={data.supportEmail}
                      onChange={(e) => patch({ supportEmail: e.target.value })}
                    />
                  </Field>
                </div>
              </div>
            </section>
          )}

          {tab === 'links' && (
            <section className={s.section}>
              <div className={s.sectionHeader}>
                <h2>BADGES & QUICK LINKS</h2>
              </div>
              <div className={s.sectionBody}>
                <h3 style={{ fontSize: 13, margin: '0 0 8px' }}>Badges</h3>
                {data.badges.map((b, i) => (
                  <div key={b.id} className={s.row}>
                    <input
                      className={s.input}
                      value={b.label}
                      onChange={(e) =>
                        patch({
                          badges: data.badges.map((x, j) =>
                            j === i ? { ...x, label: e.target.value } : x
                          )
                        })
                      }
                    />
                    <button
                      className={s.danger}
                      onClick={() => patch({ badges: data.badges.filter((_, j) => j !== i) })}
                    >
                      Delete
                    </button>
                  </div>
                ))}
                <button
                  className={s.secondary}
                  onClick={() =>
                    patch({ badges: [...data.badges, { id: rid('b'), label: 'New badge' }] })
                  }
                >
                  + Add badge
                </button>

                <h3 style={{ fontSize: 13, margin: '18px 0 8px' }}>Quick links</h3>
                {data.quickLinks.map((l, i) => (
                  <div key={l.id} className={s.card}>
                    <div className={s.grid2}>
                      <Field label="Label">
                        <input
                          className={s.input}
                          value={l.label}
                          onChange={(e) =>
                            patch({
                              quickLinks: data.quickLinks.map((x, j) =>
                                j === i ? { ...x, label: e.target.value } : x
                              )
                            })
                          }
                        />
                      </Field>
                      <Field label="Link" hint="e.g. /faq?q=order">
                        <input
                          className={s.input}
                          value={l.href}
                          onChange={(e) =>
                            patch({
                              quickLinks: data.quickLinks.map((x, j) =>
                                j === i ? { ...x, href: e.target.value } : x
                              )
                            })
                          }
                        />
                      </Field>
                    </div>
                    <div className={s.rowRight}>
                      <button
                        className={s.danger}
                        onClick={() =>
                          patch({ quickLinks: data.quickLinks.filter((_, j) => j !== i) })
                        }
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  className={s.secondary}
                  onClick={() =>
                    patch({
                      quickLinks: [
                        ...data.quickLinks,
                        { id: rid('q'), label: 'New link', href: '/faq' }
                      ]
                    })
                  }
                >
                  + Add quick link
                </button>
              </div>
            </section>
          )}

          {tab === 'offices' && (
            <section className={s.section}>
              <div className={s.sectionHeader}>
                <h2>OFFICES</h2>
              </div>
              <div className={s.sectionBody}>
                <Field label="Section heading">
                  <input
                    className={s.input}
                    value={data.officesHeading}
                    onChange={(e) => patch({ officesHeading: e.target.value })}
                  />
                </Field>

                {data.offices.map((o, i) => {
                  const upd = (p: Partial<typeof o>) =>
                    patch({
                      offices: data.offices.map((x, j) => (j === i ? { ...x, ...p } : x))
                    });
                  return (
                    <div key={o.id} className={s.card}>
                      <div className={s.grid2}>
                        <Field label="Name">
                          <input
                            className={s.input}
                            value={o.name}
                            onChange={(e) => upd({ name: e.target.value })}
                          />
                        </Field>
                        <Field label="Email">
                          <input
                            className={s.input}
                            value={o.email}
                            onChange={(e) => upd({ email: e.target.value })}
                          />
                        </Field>
                      </div>

                      <Field label="Address" hint="One line per line.">
                        <textarea
                          className={s.input}
                          rows={2}
                          value={o.lines.join('\n')}
                          onChange={(e) =>
                            upd({ lines: e.target.value.split('\n').map((x) => x.trim()) })
                          }
                        />
                      </Field>

                      <div className={s.grid2}>
                        <Field label="Flag image" hint="e.g. /assets/uk-flag.avif">
                          <input
                            className={s.input}
                            value={o.flagUrl}
                            onChange={(e) => upd({ flagUrl: e.target.value })}
                          />
                        </Field>
                        <Field label="Flag description" hint="For screen readers.">
                          <input
                            className={s.input}
                            value={o.flagAlt}
                            onChange={(e) => upd({ flagAlt: e.target.value })}
                          />
                        </Field>
                      </div>

                      <div className={s.rowRight}>
                        <button
                          className={s.danger}
                          onClick={() =>
                            patch({ offices: data.offices.filter((_, j) => j !== i) })
                          }
                        >
                          Delete office
                        </button>
                      </div>
                    </div>
                  );
                })}

                <button
                  className={s.secondary}
                  onClick={() =>
                    patch({
                      offices: [
                        ...data.offices,
                        {
                          id: rid('o'),
                          name: 'New office',
                          lines: [''],
                          email: '',
                          flagUrl: '',
                          flagAlt: ''
                        }
                      ]
                    })
                  }
                >
                  + Add office
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
