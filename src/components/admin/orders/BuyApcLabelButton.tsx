// src/components/admin/orders/BuyApcLabelButton.tsx
'use client';

import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import css from './BuyApcLabel.module.scss';

type ItemType = 'PARCEL' | 'LIQUIDS';
type ApcMode = 'live' | 'test';

interface Props {
  orderId: string;
  mode?: ApcMode; // ✅ NEW
  productCode?: string | null;
  weightGrams?: number | null;
  deliveryPreview?: {
    name?: string | null;
    phone?: string | null;
    mobile?: string | null;
    email?: string | null;
    address1?: string | null;
    address2?: string | null;
    city?: string | null; // locality
    town?: string | null; // post town (APC City)
    county?: string | null;
    instructions?: string | null;
    postcode?: string | null;
    countryCode?: string | null;
  } | null;
  onDone?: () => void;
}

interface ShipmentLite {
  id: string;
  waybill: string | null;
  trackingUrl: string | null;
  serviceCode: string | null;
}
interface ApiOk {
  ok: true;
  shipment: ShipmentLite;
  label: { mime: string | null; base64: string | null };
}
interface ApiErr {
  ok: false;
  error: string;
}
type ApiResponse = ApiOk | ApiErr;

interface ApcWarehouseSettings {
  companyName: string;
  contactName: string;
  phone: string;
  email: string;
  address1: string;
  address2: string;
  city: string; // post town for pickup
  postcode: string;
  countryCode: string;
}

interface ShippingSettingsResponse {
  ok: boolean;
  data?: Partial<ApcWarehouseSettings> | null;
  apc?: Partial<ApcWarehouseSettings> | null;
  error?: string;
}

/* -----------------------
   helpers (safe json)
------------------------ */
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}
function hasFalseOk(v: unknown): v is { ok: false } {
  return isRecord(v) && 'ok' in v && (v as Record<string, unknown>).ok === false;
}
function hasStringError(v: unknown): v is { error: string } {
  return isRecord(v) && typeof (v as { error?: unknown }).error === 'string';
}

async function postJson(
  url: string,
  body?: unknown,
  extraHeaders?: Record<string, string>
): Promise<ApiResponse> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(extraHeaders ?? {}) },
    body: JSON.stringify(body ?? {}),
    cache: 'no-store'
  });

  const text = await res.text();
  const parsed: unknown = text ? JSON.parse(text) : {};

  if (!res.ok || hasFalseOk(parsed)) {
    const msg = hasStringError(parsed) ? parsed.error : res.statusText || 'Request failed';
    throw new Error(msg);
  }

  return parsed as ApiResponse;
}

function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${da}`;
}
function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

/* -----------------------
   APC formatting helpers
------------------------ */
const stripCommas = (s: string) =>
  s
    .replace(/,+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

const limit = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);
const upper = (s: string) => s.toUpperCase();
const digitsOnly = (s?: string) => (s ? s.replace(/[^\d]/g, '') : '');

const normalizePhone = (p?: string) => {
  const d = digitsOnly(p);
  return d.length >= 6 && d.length <= 15 ? d : '';
};

const normalizePostcode = (pc?: string) => upper((pc ?? '').trim()).replace(/\s{2,}/g, ' ');
const normalizeAddress1 = (line?: string) => limit(stripCommas((line ?? '').trim()), 64);
const cleanFreeText = (s?: string) => stripCommas((s ?? '').trim());

/* =========================
   UI helpers
   Styling lives in BuyApcLabel.module.scss. This file previously carried
   around forty inline style objects, which is why the dialog looked unlike
   the rest of the admin and was awkward to change.
========================= */

function Field({
  label,
  hint,
  error,
  required,
  children
}: {
  label: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className={css.field}>
      <span className={css.label}>
        {label}
        {required && <span className={css.req}>*</span>}
      </span>
      {children}
      {error ? (
        <span className={css.err}>{error}</span>
      ) : hint ? (
        <span className={css.hint}>{hint}</span>
      ) : null}
    </label>
  );
}

/* =========================
   APC Services types
========================= */
interface ApcService {
  Carrier: string;
  ServiceName: string;
  ProductCode: string;
  MinTransitDays?: string;
  MaxTransitDays?: string;
  TotalCost?: string;
  Currency?: string;
  ItemType?: string;
}

type ServicesApiResponse = { ok: true; services: ApcService[] } | { ok: false; error: string };

export default function BuyApcLabelButton({
  orderId,
  mode = 'live', // ✅ default
  productCode,
  weightGrams,
  deliveryPreview,
  onDone
}: Props) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  // ✅ store shipment id + waybill once purchased
  const [shipmentId, setShipmentId] = useState<string | null>(null);
  const [waybill, setWaybill] = useState<string | null>(null);

  /** True once APC has issued a label, so the form gives way to the result. */
  const purchased = Boolean(shipmentId ?? waybill);

  // header form state
  const [codeInput, setCodeInput] = useState<string>(productCode ?? '');
  const [weightInput, setWeightInput] = useState<string>(
    weightGrams != null ? String(weightGrams) : ''
  );
  const [itemType, setItemType] = useState<ItemType>('PARCEL');

  // collection date (min = tomorrow)
  const tomorrowISO = useMemo(() => toISODate(addDays(new Date(), 1)), []);
  const [collectionDateISO, setCollectionDateISO] = useState<string>(tomorrowISO);

  // pickup (editable)
  const [pickup, setPickup] = useState<ApcWarehouseSettings>({
    companyName: '',
    contactName: '',
    phone: '',
    email: '',
    address1: '',
    address2: '',
    city: '',
    postcode: '',
    countryCode: 'GB'
  });

  // delivery (editable)
  interface DeliveryForm {
    name: string;
    phone: string; // primary
    mobile: string; // optional secondary
    email: string;
    address1: string;
    address2: string;
    city: string; // locality
    town: string; // post town (APC City)
    county: string;
    instructions: string;
    postcode: string;
    countryCode: string;
  }
  const [delivery, setDelivery] = useState<DeliveryForm | null>(null);

  // goods (editable)
  interface GoodsForm {
    valuePounds: string;
    description: string;
    fragile: boolean;
    security: boolean;
    increasedLiability: boolean;
  }
  const [goods, setGoods] = useState<GoodsForm>({
    valuePounds: '15',
    description: 'Food and drink',
    fragile: false,
    security: false,
    increasedLiability: false
  });

  // Disclosure state for the two "advanced" sections.
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showMoreDelivery, setShowMoreDelivery] = useState(false);

  // APC services dropdown state
  const [services, setServices] = useState<ApcService[]>([]);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [servicesError, setServicesError] = useState<string | null>(null);

  // keep some defaults for reset
  const defaultsRef = useRef<{
    codeInput: string;
    weightInput: string;
    itemType: ItemType;
    collectionDateISO: string;
    pickup: ApcWarehouseSettings;
    delivery: DeliveryForm | null;
    goods: GoodsForm;
  } | null>(null);

  const prettyKg = useMemo(() => {
    const raw = weightInput.trim();
    if (!raw) return 'auto';
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return '-';
    return `${(n / 1000).toFixed(2)} kg`;
  }, [weightInput]);

  function closeModal() {
    setOpen(false);
    setMsg(null);
    setWaybill(null);
    setShipmentId(null);
    setServicesError(null);
  }

  // Seed delivery from parent preview (if provided)
  useEffect(() => {
    if (!deliveryPreview) return;

    setDelivery({
      name: (deliveryPreview.name ?? '').trim(),
      phone: (deliveryPreview.phone ?? '').trim(),
      mobile: (deliveryPreview.mobile ?? '').trim(),
      email: (deliveryPreview.email ?? '').trim(),
      address1: (deliveryPreview.address1 ?? '').trim(),
      address2: (deliveryPreview.address2 ?? '').trim(),
      city: (deliveryPreview.city ?? '').trim(),
      town: (deliveryPreview.town ?? '').trim() || (deliveryPreview.city ?? '').trim(),
      county: (deliveryPreview.county ?? '').trim(),
      instructions: (deliveryPreview.instructions ?? '').trim(),
      postcode: normalizePostcode(deliveryPreview.postcode ?? undefined),
      countryCode: upper(deliveryPreview.countryCode ?? 'GB')
    });
  }, [deliveryPreview]);

  // Prefill pickup from shipping settings, and delivery from order shipping endpoint
  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    async function loadAll() {
      try {
        // pickup settings
        const res = await fetch('/api/admin/settings/shipping', { cache: 'no-store' });
        const data = (await res.json()) as ShippingSettingsResponse;
        const s = data.data ?? data.apc;

        if (!cancelled && data.ok && s) {
          setPickup((prev) => ({
            companyName: (s.companyName ?? prev.companyName) || '',
            contactName: (s.contactName ?? prev.contactName) || '',
            phone: (s.phone ?? prev.phone) || '',
            email: (s.email ?? prev.email) || '',
            address1: (s.address1 ?? prev.address1) || '',
            address2: (s.address2 ?? prev.address2) || '',
            city: (s.city ?? prev.city) || '',
            postcode: (s.postcode ?? prev.postcode) || '',
            countryCode: upper(s.countryCode ?? prev.countryCode ?? 'GB')
          }));
        }
      } catch {
        // user can type
      }

      // delivery (only if not already seeded)
      if (!delivery) {
        try {
          const res2 = await fetch(`/api/admin/orders/${orderId}/shipping`, { cache: 'no-store' });
          const data2 = (await res2.json()) as {
            ok: boolean;
            shipping: {
              firstName?: string | null;
              lastName?: string | null;
              phoneE164?: string | null;
              line1?: string | null;
              line2?: string | null;
              city?: string | null;
              town?: string | null;
              postcode?: string | null;
              country?: string | null;
              email?: string | null;
            } | null;
          };

          if (!cancelled && data2.ok && data2.shipping) {
            const s = data2.shipping;
            const fullName =
              [s.firstName ?? '', s.lastName ?? ''].filter(Boolean).join(' ').trim() || 'Customer';

            const town = (s.town ?? '').trim();
            const locality = (s.city ?? '').trim();

            setDelivery({
              name: fullName,
              phone: (s.phoneE164 ?? '').trim(),
              mobile: '',
              email: (s.email ?? '').trim(),
              address1: (s.line1 ?? '').trim(),
              address2: (s.line2 ?? '').trim(),
              city: locality,
              town: town || locality,
              county: '',
              instructions: '',
              postcode: normalizePostcode(s.postcode ?? undefined),
              countryCode: upper(s.country ?? 'GB')
            });
          }
        } catch {
          // ignore
        }
      }

      defaultsRef.current ??= {
        codeInput: productCode ?? '',
        weightInput: weightGrams != null ? String(weightGrams) : '',
        itemType: 'PARCEL',
        collectionDateISO: tomorrowISO,
        pickup: {
          companyName: '',
          contactName: '',
          phone: '',
          email: '',
          address1: '',
          address2: '',
          city: '',
          postcode: '',
          countryCode: 'GB'
        },
        delivery: null,
        goods: {
          valuePounds: '15',
          description: 'Food and drink',
          fragile: false,
          security: false,
          increasedLiability: false
        }
      };
    }

    void loadAll();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderId]);

  function validate(): string | null {
    // Pickup
    if (!pickup.companyName.trim()) return 'Pickup: Company Name is required.';
    if (!pickup.address1.trim()) return 'Pickup: Address Line 1 is required.';
    if (!pickup.city.trim()) return 'Pickup: Town/City (post town) is required.';
    if (!pickup.postcode.trim()) return 'Pickup: Postcode is required.';
    const pickupPhone = normalizePhone(pickup.phone);
    if (!pickupPhone) return 'Pickup: Phone must be 6–15 digits.';

    // Delivery
    if (!delivery) return 'Delivery: Missing shipping address.';
    if (!delivery.name.trim()) return 'Delivery: Name is required.';
    if (!delivery.address1.trim()) return 'Delivery: Address Line 1 is required.';
    if (!delivery.postcode.trim()) return 'Delivery: Postcode is required.';
    const cc = upper(delivery.countryCode || 'GB');
    if (cc === 'GB' && !delivery.town.trim())
      return 'Delivery: Town (Royal Mail post town) is required for UK addresses.';

    const primary = normalizePhone(delivery.phone);
    const secondary = normalizePhone(delivery.mobile);
    if (!primary && !secondary) return 'Delivery: Provide a valid Phone or Mobile (6–15 digits).';

    // Weight
    if (weightInput.trim() !== '') {
      const n = Number(weightInput);
      if (!Number.isFinite(n) || n <= 0) return 'Weight must be a positive number in grams.';
    }

    // Goods value
    const val = Number(goods.valuePounds || '0');
    if (!Number.isFinite(val) || val < 1) return 'Declared Value must be at least £1.';

    return null;
  }

  function resolveWeightGramsForServiceCall(): number {
    const w = weightInput.trim();
    if (w) {
      const n = Number(w);
      if (Number.isFinite(n) && n > 0) return Math.floor(n);
    }
    if (weightGrams && weightGrams > 0) return Math.floor(weightGrams);
    return 1000; // default 1kg
  }

  async function loadApcServices() {
    if (!delivery) {
      setServicesError('Delivery: Missing shipping address.');
      return;
    }

    const pickupPostcode = normalizePostcode(pickup.postcode);
    const deliveryPostcode = normalizePostcode(delivery.postcode);

    if (!pickupPostcode) {
      setServicesError('Pickup postcode is required to load services.');
      return;
    }
    if (!deliveryPostcode) {
      setServicesError('Delivery postcode is required to load services.');
      return;
    }

    setServicesLoading(true);
    setServicesError(null);

    try {
      const res = await fetch(`/api/admin/orders/${orderId}/shipments/apc/services`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-apc-env': mode }, // ✅ NEW
        cache: 'no-store',
        body: JSON.stringify({
          collectionDateISO,
          pickupPostcode,
          deliveryPostcode,
          weightGrams: resolveWeightGramsForServiceCall(),
          itemType
        })
      });

      const data = (await res.json()) as ServicesApiResponse;

      if (!res.ok || data.ok === false) {
        throw new Error(data.ok === false ? data.error : 'Failed to load services');
      }

      const list = (data.services ?? []).filter((s) => !!s?.ProductCode);

      const sorted = [...list].sort((a, b) => {
        const na = Number(a.TotalCost ?? '');
        const nb = Number(b.TotalCost ?? '');
        const va = Number.isFinite(na) ? na : Number.POSITIVE_INFINITY;
        const vb = Number.isFinite(nb) ? nb : Number.POSITIVE_INFINITY;
        return va - vb;
      });

      setServices(sorted);

      if (!codeInput.trim() && sorted.length > 0) {
        setCodeInput(upper(sorted[0].ProductCode));
      }
    } catch (e) {
      setServices([]);
      setServicesError(e instanceof Error ? e.message : 'Failed to load services');
    } finally {
      setServicesLoading(false);
    }
  }

  // Optional: auto-load once when modal opens and we have delivery + postcodes
  useEffect(() => {
    if (!open) return;
    if (!delivery) return;
    if (services.length > 0) return;

    const pickupPostcode = normalizePostcode(pickup.postcode);
    const deliveryPostcode = normalizePostcode(delivery.postcode);

    if (!pickupPostcode || !deliveryPostcode) return;

    void loadApcServices();
    // `pickup.postcode` matters here: the warehouse settings are fetched
    // asynchronously and usually resolve after the delivery address, so with
    // only [open, delivery] this never re-ran once the postcode arrived and
    // the list stayed empty.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, delivery, pickup.postcode, collectionDateISO, itemType]);

  const serviceOptions = useMemo(() => {
    return services.map((s) => {
      const code = upper(s.ProductCode);
      const cost =
        s.TotalCost && String(s.TotalCost).trim()
          ? `${String(s.TotalCost).trim()} ${s.Currency ?? 'GBP'}`
          : null;

      const transit =
        s.MinTransitDays || s.MaxTransitDays
          ? `${s.MinTransitDays ?? '?'}–${s.MaxTransitDays ?? '?'}d`
          : null;

      return {
        code,
        name: s.ServiceName,
        price: cost,
        transit
      };
    });
  }, [services]);

  function purchase() {
    const error = validate();
    if (error) {
      setMsg(error);
      return;
    }
    if (!delivery) {
      setMsg('Delivery: Missing shipping address.');
      return;
    }

    setMsg(null);

    startTransition(async () => {
      try {
        const companyName = pickup.companyName.trim();
        const contactRaw = pickup.contactName.trim();
        const contactName = contactRaw === '' ? companyName : contactRaw;

        const pickupPhone = normalizePhone(pickup.phone);

        const deliveryPrimary = normalizePhone(delivery.phone);
        const deliverySecondary = normalizePhone(delivery.mobile);
        const deliveryPhone = deliveryPrimary || deliverySecondary;

        const countryCode = upper(pickup.countryCode || 'GB');
        const deliveryCountry = upper(delivery.countryCode || 'GB');

        const payload = {
          productCode: codeInput.trim() === '' ? undefined : upper(codeInput.trim()),
          weightGrams:
            weightInput.trim() === ''
              ? undefined
              : Number.isFinite(Number(weightInput))
                ? Number(weightInput)
                : undefined,
          itemType,
          collectionDateISO,

          pickupOverride: {
            companyName: cleanFreeText(companyName),
            contactName: cleanFreeText(contactName),
            phone: pickupPhone,
            email: (pickup.email ?? '').trim(),
            address1: normalizeAddress1(pickup.address1),
            address2: cleanFreeText(pickup.address2),
            city: cleanFreeText(pickup.city),
            postcode: normalizePostcode(pickup.postcode),
            countryCode
          },

          deliveryOverride: {
            name: cleanFreeText(delivery.name),
            phone: deliveryPhone,
            mobile: deliverySecondary || '',
            email: (delivery.email ?? '').trim(),
            address1: normalizeAddress1(delivery.address1),
            address2: cleanFreeText(delivery.address2),
            city: cleanFreeText(delivery.city),
            town: cleanFreeText(delivery.town),
            county: cleanFreeText(delivery.county),
            instructions: cleanFreeText(delivery.instructions),
            postcode: normalizePostcode(delivery.postcode),
            countryCode: deliveryCountry
          },

          goodsOverride: {
            valuePounds: Number(goods.valuePounds || '0'),
            description: cleanFreeText(goods.description) || 'Goods',
            fragile: !!goods.fragile,
            security: !!goods.security,
            increasedLiability: !!goods.increasedLiability
          }
        };

        const res = await postJson(
          `/api/admin/orders/${orderId}/labels/purchase/apc`,
          payload,
          { 'x-apc-env': mode } // ✅ NEW
        );

        if (res.ok !== true) throw new Error('Unexpected response');

        setShipmentId(res.shipment.id);
        setWaybill(res.shipment.waybill);

        setMsg(`✅ Label purchased • Waybill: ${res.shipment.waybill ?? '-'}`);

        onDone?.();
      } catch (e) {
        setMsg(e instanceof Error ? e.message : 'Failed to buy label.');
      }
    });
  }

  /* =========================
     Derived state for the UI
  ========================= */

  /** Everything APC needs from the warehouse before services can be quoted. */
  const warehouseReady = Boolean(
    pickup.companyName.trim() &&
      pickup.address1.trim() &&
      pickup.city.trim() &&
      pickup.postcode.trim() &&
      normalizePhone(pickup.phone)
  );

  const pickupLine = [
    pickup.companyName.trim(),
    pickup.address1.trim(),
    pickup.city.trim(),
    normalizePostcode(pickup.postcode)
  ]
    .filter(Boolean)
    .join(', ');

  /**
   * Per-field problems, so the form can say what is wrong next to the field
   * rather than only as one line at the bottom after pressing Purchase.
   */
  const fieldErrors = useMemo(() => {
    const e: Record<string, string> = {};
    if (!delivery) return e;

    if (!delivery.name.trim()) e.name = 'Required';
    if (!delivery.address1.trim()) e.address1 = 'Required';
    if (!delivery.postcode.trim()) e.postcode = 'Required';
    if (upper(delivery.countryCode || 'GB') === 'GB' && !delivery.town.trim()) {
      e.town = 'Required for UK addresses';
    }
    if (!normalizePhone(delivery.phone) && !normalizePhone(delivery.mobile)) {
      e.phone = 'Phone or mobile needed (6-15 digits)';
    }
    if (weightInput.trim() !== '') {
      const n = Number(weightInput);
      if (!Number.isFinite(n) || n <= 0) e.weight = 'Must be a positive number of grams';
    }
    const val = Number(goods.valuePounds || '0');
    if (!Number.isFinite(val) || val < 1) e.value = 'At least £1';

    return e;
  }, [delivery, weightInput, goods.valuePounds]);

  /**
   * APC does not always return TotalCost — the TEST API returns none at all.
   * When that happens the price column is simply blank, which reads as "free"
   * rather than "unknown", and sorting cheapest-first silently does nothing.
   * Say so once instead.
   */
  const noPrices = services.length > 0 && serviceOptions.every((o) => !o.price);

  /** Price of the chosen service, so the button says what it will cost. */
  const selectedPrice =
    serviceOptions.find((o) => o.code === upper(codeInput.trim()))?.price ?? null;

  const blocker = validate();
  const canPurchase = !isPending && !blocker && warehouseReady && !purchased;

  const setD = (patch: Partial<DeliveryForm>) =>
    setDelivery((prev) => (prev ? { ...prev, ...patch } : prev));

  /* =========================
     Render
  ========================= */
  return (
    <>
      {/* The mode belongs on the button, not just inside the modal. Both
          triggers sit side by side on the order page, and the live one spends
          real money: without the tag they are the same button twice. */}
      <button
        type="button"
        className={`${css.trigger} ${mode === 'test' ? css.triggerTest : css.triggerLive}`}
        onClick={() => {
          setOpen(true);
          setMsg(null);
          setWaybill(null);
          setShipmentId(null);
          setServicesError(null);
        }}
        title={
          mode === 'test'
            ? 'Buy an APC label against the TEST API. Nothing is charged.'
            : 'Buy a real APC label. This charges the APC account.'
        }
      >
        🚚 Buy APC Label
        <span className={`${css.envTag} ${mode === 'live' ? css.envTagLive : ''}`}>
          {mode === 'test' ? 'TEST' : 'LIVE'}
        </span>
      </button>

      {!open ? null : (
        <div className={css.overlay} role="dialog" aria-modal="true" aria-labelledby="apc-title">
          <div className={css.scrim} onClick={closeModal} />

          <div className={css.modal}>
            {/* ── Header ── */}
            <div className={css.header}>
              <div>
                <h2 id="apc-title" className={css.title}>
                  Buy APC Label
                  <span className={`${css.envTag} ${mode === 'live' ? css.envTagLive : ''}`}>
                    {mode === 'test' ? 'TEST' : 'LIVE'}
                  </span>
                </h2>
                <p className={css.sub}>
                  Order <span className={css.mono}>{orderId}</span>
                </p>
              </div>
              <button className={css.close} aria-label="Close" onClick={closeModal}>
                ✕
              </button>
            </div>

            {/* ── Body ── */}
            <div className={css.body}>
              {/* Purchased: the form is done, so lead with the result. */}
              {purchased && (
                <div className={`${css.banner} ${css.bannerOk}`}>
                  <span className={css.bannerTitle}>Label purchased</span>
                  <span>
                    Waybill <span className={css.mono}>{waybill ?? '-'}</span>. The label is on
                    the order, and tracking can be emailed from there.
                  </span>
                </div>
              )}

              {/* The single most common reason this screen does not work. */}
              {!warehouseReady && (
                <div className={`${css.banner} ${css.bannerWarn}`}>
                  <span className={css.bannerTitle}>Collection address not set up</span>
                  <span>
                    APC needs the warehouse address before it can quote a service. Add it once in
                    Settings and every label will use it.
                  </span>
                  <a className={css.linkBtn} href="/admin/settings?tab=shipping" style={{ justifySelf: 'start' }}>
                    Open shipping settings
                  </a>
                </div>
              )}

              {msg && !purchased && (
                <div className={`${css.banner} ${css.bannerErr}`}>
                  <span>{msg}</span>
                </div>
              )}

              {/* ── Collection from ── */}
              <section className={css.card}>
                <div className={css.cardHead}>
                  <h3 className={css.cardTitle}>Collection from</h3>
                </div>
                <div className={css.pickupRow}>
                  <span className={css.pickupAddr}>
                    {pickupLine || 'No collection address saved yet.'}
                  </span>
                  <a className={css.linkBtn} href="/admin/settings?tab=shipping">
                    Edit in settings
                  </a>
                </div>
              </section>

              {/* ── Parcel ── */}
              <section className={css.card}>
                <div className={css.cardHead}>
                  <h3 className={css.cardTitle}>Parcel</h3>
                </div>
                <div className={css.grid3}>
                  <Field label="Weight (grams)" hint={prettyKg} error={fieldErrors.weight}>
                    <input
                      className={`${css.input} ${fieldErrors.weight ? css.inputErr : ''}`}
                      inputMode="numeric"
                      value={weightInput}
                      onChange={(e) => setWeightInput(e.target.value)}
                      placeholder="e.g. 1000"
                    />
                  </Field>

                  <Field label="Item type">
                    <select
                      className={css.select}
                      value={itemType}
                      onChange={(e) => setItemType(e.target.value as ItemType)}
                    >
                      <option value="PARCEL">Parcel</option>
                      <option value="LIQUIDS">Liquids</option>
                    </select>
                  </Field>

                  <Field label="Collection date" hint="No past dates">
                    <input
                      className={css.input}
                      type="date"
                      min={tomorrowISO}
                      value={collectionDateISO}
                      onChange={(e) => setCollectionDateISO(e.target.value)}
                    />
                  </Field>
                </div>
              </section>

              {/* ── Service ── */}
              <section className={css.card}>
                <div className={css.cardHead}>
                  <h3 className={css.cardTitle}>Service</h3>
                  <button
                    type="button"
                    className={css.advancedToggle}
                    onClick={() => void loadApcServices()}
                    disabled={servicesLoading || !warehouseReady}
                  >
                    {servicesLoading ? 'Loading…' : 'Refresh prices'}
                  </button>
                </div>

                {servicesLoading && <p className={css.hint}>Asking APC for available services…</p>}

                {!servicesLoading && servicesError && (
                  <div className={`${css.banner} ${css.bannerErr}`}>
                    <span>{servicesError}</span>
                  </div>
                )}

                {!servicesLoading && !servicesError && services.length === 0 && (
                  <p className={css.hint}>
                    {warehouseReady
                      ? 'No services returned for this route, weight and date. Try a different collection date, or type a code under Advanced.'
                      : 'Add the collection address above to see prices.'}
                  </p>
                )}

                {noPrices && (
                  <p className={css.hint}>
                    APC didn’t return prices for these services
                    {mode === 'test' ? ' (the test API usually doesn’t)' : ''}, so the cost is
                    not shown. Transit times are still accurate.
                  </p>
                )}

                {services.length > 0 && (
                  <div className={css.serviceList}>
                    {serviceOptions.map((o) => {
                      const selected = upper(codeInput.trim()) === o.code;
                      return (
                        <button
                          type="button"
                          key={o.code}
                          className={`${css.service} ${selected ? css.serviceOn : ''}`}
                          aria-pressed={selected}
                          onClick={() => setCodeInput(o.code)}
                        >
                          <span>
                            <span className={css.serviceName}>{o.name}</span>
                            <br />
                            <span className={css.serviceCode}>{o.code}</span>
                          </span>
                          <span className={css.serviceMeta}>
                            {o.price && <span className={css.servicePrice}>{o.price}</span>}
                            {o.transit && (
                              <>
                                <br />
                                {o.transit}
                              </>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className={css.advanced}>
                  <button
                    type="button"
                    className={css.advancedToggle}
                    aria-expanded={showAdvanced}
                    onClick={() => setShowAdvanced((v) => !v)}
                  >
                    {showAdvanced ? '▾' : '▸'} Advanced
                  </button>

                  {showAdvanced && (
                    <div style={{ marginTop: 10 }}>
                      <Field
                        label="Product code"
                        hint="Only if APC gave you a specific code. Overrides the choice above."
                      >
                        <input
                          className={css.input}
                          value={codeInput}
                          onChange={(e) => setCodeInput(upper(e.target.value))}
                          placeholder="e.g. APCND16"
                        />
                      </Field>
                    </div>
                  )}
                </div>
              </section>

              {/* ── Deliver to ── */}
              <section className={css.card}>
                <div className={css.cardHead}>
                  <h3 className={css.cardTitle}>Deliver to</h3>
                </div>

                {!delivery ? (
                  <p className={css.hint}>Loading the delivery address from the order…</p>
                ) : (
                  <>
                    <div className={css.grid2}>
                      <Field label="Name" required error={fieldErrors.name}>
                        <input
                          className={`${css.input} ${fieldErrors.name ? css.inputErr : ''}`}
                          value={delivery.name}
                          onChange={(e) => setD({ name: e.target.value })}
                        />
                      </Field>
                      <Field
                        label="Email"
                        hint="Defaults to the order contact email"
                      >
                        <input
                          className={css.input}
                          value={delivery.email}
                          onChange={(e) => setD({ email: e.target.value })}
                        />
                      </Field>
                    </div>

                    <div className={css.grid2} style={{ marginTop: 12 }}>
                      <Field label="Phone" required error={fieldErrors.phone} hint="Digits only">
                        <input
                          className={`${css.input} ${fieldErrors.phone ? css.inputErr : ''}`}
                          value={delivery.phone}
                          onChange={(e) => setD({ phone: e.target.value })}
                        />
                      </Field>
                      <Field label="Mobile" hint="Backup number, optional">
                        <input
                          className={css.input}
                          value={delivery.mobile}
                          onChange={(e) => setD({ mobile: e.target.value })}
                        />
                      </Field>
                    </div>

                    <div className={css.grid2} style={{ marginTop: 12 }}>
                      <Field label="Address line 1" required error={fieldErrors.address1}>
                        <input
                          className={`${css.input} ${fieldErrors.address1 ? css.inputErr : ''}`}
                          value={delivery.address1}
                          onChange={(e) => setD({ address1: e.target.value })}
                        />
                      </Field>
                      <Field label="Address line 2" hint="Optional">
                        <input
                          className={css.input}
                          value={delivery.address2}
                          onChange={(e) => setD({ address2: e.target.value })}
                        />
                      </Field>
                    </div>

                    <div className={css.grid3} style={{ marginTop: 12 }}>
                      <Field
                        label="Town"
                        required
                        error={fieldErrors.town}
                        hint="Royal Mail post town"
                      >
                        <input
                          className={`${css.input} ${fieldErrors.town ? css.inputErr : ''}`}
                          value={delivery.town}
                          onChange={(e) => setD({ town: e.target.value })}
                        />
                      </Field>
                      <Field label="Postcode" required error={fieldErrors.postcode}>
                        <input
                          className={`${css.input} ${fieldErrors.postcode ? css.inputErr : ''}`}
                          value={delivery.postcode}
                          onChange={(e) => setD({ postcode: upper(e.target.value) })}
                        />
                      </Field>
                      <Field label="Country" hint="2-letter code">
                        <input
                          className={css.input}
                          value={delivery.countryCode}
                          onChange={(e) => setD({ countryCode: upper(e.target.value) })}
                        />
                      </Field>
                    </div>

                    <div className={css.advanced}>
                      <button
                        type="button"
                        className={css.advancedToggle}
                        aria-expanded={showMoreDelivery}
                        onClick={() => setShowMoreDelivery((v) => !v)}
                      >
                        {showMoreDelivery ? '▾' : '▸'} Locality, county and driver instructions
                      </button>

                      {showMoreDelivery && (
                        <div className={css.grid3} style={{ marginTop: 10 }}>
                          <Field label="Locality" hint="Borough, optional">
                            <input
                              className={css.input}
                              value={delivery.city}
                              onChange={(e) => setD({ city: e.target.value })}
                            />
                          </Field>
                          <Field label="County" hint="Optional">
                            <input
                              className={css.input}
                              value={delivery.county}
                              onChange={(e) => setD({ county: e.target.value })}
                            />
                          </Field>
                          <Field label="Instructions" hint="Notes for the driver">
                            <textarea
                              className={css.textarea}
                              rows={2}
                              value={delivery.instructions}
                              onChange={(e) => setD({ instructions: e.target.value })}
                            />
                          </Field>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </section>

              {/* ── Goods ── */}
              <section className={css.card}>
                <div className={css.cardHead}>
                  <h3 className={css.cardTitle}>Goods</h3>
                </div>
                <div className={css.grid2}>
                  <Field label="Declared value (£)" required error={fieldErrors.value}>
                    <input
                      className={`${css.input} ${fieldErrors.value ? css.inputErr : ''}`}
                      inputMode="decimal"
                      value={goods.valuePounds}
                      onChange={(e) => setGoods({ ...goods, valuePounds: e.target.value })}
                    />
                  </Field>
                  <Field label="Description" hint="Shown to APC">
                    <input
                      className={css.input}
                      value={goods.description}
                      onChange={(e) => setGoods({ ...goods, description: e.target.value })}
                    />
                  </Field>
                </div>

                <div className={css.checks}>
                  <label className={css.check}>
                    <input
                      type="checkbox"
                      checked={goods.fragile}
                      onChange={(e) => setGoods({ ...goods, fragile: e.target.checked })}
                    />
                    Fragile
                  </label>
                  <label className={css.check}>
                    <input
                      type="checkbox"
                      checked={goods.security}
                      onChange={(e) => setGoods({ ...goods, security: e.target.checked })}
                    />
                    Security
                  </label>
                  <label className={css.check}>
                    <input
                      type="checkbox"
                      checked={goods.increasedLiability}
                      onChange={(e) =>
                        setGoods({ ...goods, increasedLiability: e.target.checked })
                      }
                    />
                    Increased liability (charges may apply)
                  </label>
                </div>
              </section>

              {purchased && (
                <section className={css.card}>
                  <div className={css.cardHead}>
                    <h3 className={css.cardTitle}>Label</h3>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {shipmentId && (
                      <a
                        className={css.linkBtn}
                        href={`/api/admin/shipments/${shipmentId}/label`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open label
                      </a>
                    )}
                    <a
                      className={css.linkBtn}
                      href={`/api/admin/orders/${orderId}/labels/latest`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Latest label for this order
                    </a>
                    {waybill && (
                      <a
                        className={css.linkBtn}
                        href={`https://apc-overnight.com/recexpress/tracking/?consignment=${encodeURIComponent(
                          waybill
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Track on APC
                      </a>
                    )}
                  </div>
                </section>
              )}
            </div>

            {/* ── Footer ── */}
            <div className={css.footer}>
              {/* Say what is missing before Purchase is pressed, rather than
                  leaving a disabled button with no explanation. */}
              <span
                className={`${css.footerNote} ${blocker && !purchased ? css.footerNoteErr : ''}`}
              >
                {purchased
                  ? 'Done. You can close this.'
                  : mode === 'live' && !blocker && warehouseReady
                    ? 'This buys a real label and charges the APC account.'
                  : !warehouseReady
                    ? 'Add the collection address to continue.'
                    : (blocker ?? 'Ready to purchase.')}
              </span>

              <div className={css.actions}>
                <button type="button" className={css.ghost} onClick={closeModal}>
                  {purchased ? 'Done' : 'Cancel'}
                </button>
                {!purchased && (
                  <button
                    type="button"
                    className={css.primary}
                    onClick={purchase}
                    disabled={!canPurchase}
                  >
                    {isPending ? (
                      <span className={css.spin}>⏳</span>
                    ) : (
                      <>
                        {mode === 'test' ? 'Purchase test label' : 'Purchase label'}
                        {selectedPrice ? ` · ${selectedPrice}` : ''}
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
