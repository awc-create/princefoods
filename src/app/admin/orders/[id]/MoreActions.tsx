'use client';

import { useAdminUi } from '@/components/admin/ui/AdminUiProvider';

import { useEffect, useRef, useState } from 'react';
import CancelDialog from './CancelDialog';
import FulfillDialog from './FulfillDialog';
import ShipDialog from './ShipDialog';

type BusyState = null | 'archive' | 'unarchive';

type ApiEnvelope<T> = T & { ok?: boolean; error?: string };
function isApiEnvelope<T>(v: unknown): v is ApiEnvelope<T> {
  if (!v || typeof v !== 'object') return false;
  const obj = v as Record<string, unknown>;
  return (
    ('ok' in obj ? typeof obj.ok === 'boolean' : true) &&
    ('error' in obj ? typeof obj.error === 'string' : true)
  );
}

/** Robust fetch: tolerates empty or non-JSON bodies */
async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {})
  });

  const text = await res.text();
  let dataUnknown: unknown = {};
  if (text && text.trim().length > 0) {
    try {
      dataUnknown = JSON.parse(text);
    } catch {
      if (!res.ok) throw new Error(text || res.statusText);
      return {} as T;
    }
  }

  if (!isApiEnvelope<T>(dataUnknown)) {
    if (!res.ok) throw new Error(res.statusText);
    return dataUnknown as T;
  }
  const data = dataUnknown as ApiEnvelope<T>;
  if (!res.ok || data.ok === false) throw new Error(data.error ?? res.statusText);
  return data as T;
}

export default function MoreActions({
  orderId,
  contactEmail,
  canFulfill,
  isTestOrder = false,
  hasStripeCapture = false,
  refundableRemainingPence = 0,
  isArchived = false
}: {
  orderId: string;
  contactEmail?: string | null;
  canFulfill: boolean;
  isTestOrder?: boolean;
  hasStripeCapture?: boolean;
  refundableRemainingPence?: number;
  isArchived?: boolean;
}) {
  const [openPrint, setOpenPrint] = useState(false);
  const [openActions, setOpenActions] = useState(false);
  const [busy, setBusy] = useState<BusyState>(null);
  const [openCancel, setOpenCancel] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const { toast } = useAdminUi();

  // Close on click outside / Escape
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current) return;
      if (!wrapRef.current.contains(e.target as Node)) {
        setOpenPrint(false);
        setOpenActions(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpenPrint(false);
        setOpenActions(false);
        setOpenCancel(false);
      }
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const btn: React.CSSProperties = {
    border: '1px solid #222',
    borderRadius: 8,
    padding: '6px 10px',
    background: '#fff',
    cursor: 'pointer',
    font: 'inherit'
  };
  const menu: React.CSSProperties = {
    position: 'absolute',
    top: 'calc(100% + 6px)',
    // Opens rightward from the button's left edge. It was `right: 0`, which
    // anchors a 260px menu to the right edge of a ~90px button, so it
    // extended ~170px to the LEFT — straight under the sidebar, since these
    // buttons sit at the start of the content area.
    left: 0,
    background: '#fff',
    color: '#111',
    border: '1px solid #e2e8f0',
    borderRadius: 10,
    minWidth: 260,
    // Keeps the menu inside the viewport on a narrow window rather than
    // pushing a horizontal scrollbar.
    maxWidth: 'min(320px, calc(100vw - 32px))',
    boxShadow: '0 12px 32px rgba(2,6,23,0.18)',
    // Above cards, sticky headers and anything else on the order page.
    zIndex: 100
  };
  const item: React.CSSProperties = {
    display: 'block',
    padding: 8,
    textDecoration: 'none',
    color: '#111',
    cursor: 'pointer',
    font: 'inherit',
    background: 'transparent',
    border: 'none',
    width: '100%',
    textAlign: 'left'
  };
  const groupTitle: React.CSSProperties = {
    padding: '8px 8px 4px',
    fontSize: 12,
    color: '#666',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '.02em'
  };
  const divider = <hr style={{ borderColor: '#eee', margin: '6px 0' }} />;

  function openCancelRefund() {
    setOpenActions(false);
    setOpenPrint(false);
    setOpenCancel(true);
  }

  async function onArchive() {
    setBusy('archive');
    try {
      await postJson<Record<string, never>>(`/api/admin/orders/${orderId}/archive`, {});
      location.reload();
    } catch (e) {
      toast.error(`Archive failed: ${e instanceof Error ? e.message : 'Unknown error'}`);
    } finally {
      setBusy(null);
      setOpenActions(false);
    }
  }

  async function onUnarchive() {
    setBusy('unarchive');
    try {
      await postJson<Record<string, never>>(`/api/admin/orders/${orderId}/unarchive`, {});
      location.reload();
    } catch (e) {
      toast.error(`Unarchive failed: ${e instanceof Error ? e.message : 'Unknown error'}`);
    } finally {
      setBusy(null);
      setOpenActions(false);
    }
  }

  return (
    <div ref={wrapRef} style={{ display: 'flex', gap: 8, position: 'relative' }}>
      {/* PRINT MENU */}
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          onClick={() => {
            setOpenPrint((v) => !v);
            setOpenActions(false);
          }}
          aria-haspopup="menu"
          aria-expanded={openPrint}
          style={btn}
          title="Print invoices / slips"
        >
          🖨️ Print
        </button>

        {openPrint && (
          <div style={menu} role="menu" aria-label="Print menu">
            <div style={{ padding: 8 }}>
              <div style={groupTitle}>Print</div>

              <a
                href={`/api/admin/orders/${orderId}/print-order`}
                target="_blank"
                rel="noopener noreferrer"
                style={item}
                role="menuitem"
                title="Warehouse picker sheet"
              >
                📦 Order (picker)
              </a>

              <a
                href={`/api/admin/orders/${orderId}/invoice`}
                target="_blank"
                rel="noopener noreferrer"
                style={item}
                role="menuitem"
                title="Invoice / receipt"
              >
                🧾 Invoice / receipt
              </a>

              <a
                href={`/api/admin/orders/${orderId}/packing-slip?v=plain`}
                target="_blank"
                rel="noopener noreferrer"
                style={item}
                role="menuitem"
              >
                🧾 Packing slip
              </a>

              <a
                href={`/api/admin/orders/${orderId}/packing-slip?v=weights`}
                target="_blank"
                rel="noopener noreferrer"
                style={item}
                role="menuitem"
              >
                🧾 Packing slip (weights)
              </a>

              {divider}

              <div style={groupTitle}>Shipping</div>

              {/* ✅ NEW: Shipping label (latest) */}
              <a
                href={`/api/admin/orders/${orderId}/labels/latest`}
                target="_blank"
                rel="noopener noreferrer"
                style={item}
                role="menuitem"
                title="Downloads the most recent shipment label for this order"
              >
                🏷️ Shipping label (latest)
              </a>
            </div>
          </div>
        )}
      </div>

      {/* ACTIONS MENU */}
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          onClick={() => {
            setOpenActions((v) => !v);
            setOpenPrint(false);
          }}
          aria-haspopup="menu"
          aria-expanded={openActions}
          style={btn}
          title="Fulfil, cancel, ship, archive…"
        >
          ⚙️ Actions
        </button>

        {openActions && (
          <div style={{ ...menu, right: 0 }} role="menu" aria-label="Actions menu">
            <div style={{ padding: 8 }}>
              <div style={groupTitle}>Fulfilment</div>
              <div style={{ padding: 6 }}>
                <FulfillDialog
                  orderId={orderId}
                  contactEmail={contactEmail}
                  disabled={!canFulfill || busy !== null}
                />
              </div>

              {divider}

              <div style={groupTitle}>Shipping</div>
              <div style={{ padding: 6 }}>
                <ShipDialog orderId={orderId} contactEmail={contactEmail ?? null} />
              </div>

              {divider}

              <div style={groupTitle}>Order</div>
              <button
                onClick={openCancelRefund}
                disabled={busy !== null}
                style={{ ...item, color: '#b00020' }}
                role="menuitem"
                title="Cancel order or refund via Stripe if applicable"
              >
                ❌ Cancel & refund
              </button>

              {/* Only ever show the one that applies — showing both means one is always wrong. */}
              {isArchived ? (
                <button
                  onClick={onUnarchive}
                  disabled={busy !== null}
                  style={item}
                  role="menuitem"
                  title="Put this order back in the main list"
                >
                  {busy === 'unarchive' ? 'Restoring…' : '🗂️ Restore to main list'}
                </button>
              ) : (
                <button
                  onClick={onArchive}
                  disabled={busy !== null}
                  style={item}
                  role="menuitem"
                  title="Hide from the main list, still searchable under Archived"
                >
                  {busy === 'archive' ? 'Archiving…' : '🗄️ Archive (hide from main list)'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* CANCEL LIGHTBOX */}
      <CancelDialog
        orderId={orderId}
        open={openCancel}
        onClose={() => setOpenCancel(false)}
        isTestOrder={isTestOrder}
        hasStripeCapture={hasStripeCapture}
        refundableRemainingPence={refundableRemainingPence}
      />
    </div>
  );
}
