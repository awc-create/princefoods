import ApcLabelReadyEmail from '@/emails/ApcLabelReadyEmail';
import ChatSLAEmail from '@/emails/ChatSLAEmail';
import OfferEmail from '@/emails/OfferEmail';
import PromotionCodeEmail from '@/emails/PromotionCodeEmail';
import TrackingEmail from '@/emails/TrackingEmail';
import WelcomeEmail from '@/emails/WelcomeEmail';
import { renderAsync } from '@react-email/render';
import { getResendOrThrow } from './resend';

const FROM = process.env.EMAIL_FROM ?? 'Prince Foods <support@prince-foods.com>';
const DEFAULT_TO = process.env.SUPPORT_EMAIL ?? 'support@prince-foods.com';

const SITE_BASE_RAW =
  process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SITE_URL ?? 'https://www.prince-foods.com';
const SITE_BASE = SITE_BASE_RAW.replace(/\/$/, '');

const LOGO_URL = `${SITE_BASE}/assets/logo/logo-full.png`;

export interface CategoryTeaser {
  title: string;
  href: string;
  image: string;
}
export interface ProductTeaser {
  id: string;
  title: string;
  href: string;
  image: string;
  price?: number | null;
}

/** SLA Email */
export async function sendSlaEmailTemplate(params: {
  threadId: string;
  preview: string;
  adminUrl: string;
  minutesOverdue: number;
  to?: string | string[];
}) {
  const html = await renderAsync(
    <ChatSLAEmail
      threadId={params.threadId}
      preview={params.preview}
      adminUrl={params.adminUrl}
      minutesOverdue={params.minutesOverdue}
      brand={{
        primary: '#D62828',
        logoUrl: LOGO_URL,
        supportEmail: DEFAULT_TO
      }}
    />
  );

  const to = Array.isArray(params.to) ? params.to : [params.to ?? DEFAULT_TO];
  const resend = getResendOrThrow();

  const { data, error } = await resend.emails.send({
    from: FROM,
    to,
    subject: `Chat SLA breached • ${params.threadId}`,
    html,
    replyTo: process.env.REPLY_TO ?? DEFAULT_TO,
    tags: [{ name: 'category', value: 'chat-sla' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/** Welcome Email */
export async function sendWelcomeEmail(params: { to: string; name?: string }) {
  const html = await renderAsync(<WelcomeEmail name={params.name} siteUrl={SITE_BASE} />);

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to: params.to,
    subject: 'Welcome to Prince Foods',
    html,
    replyTo: process.env.REPLY_TO ?? process.env.SUPPORT_EMAIL ?? undefined,
    tags: [{ name: 'category', value: 'welcome' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/** Welcome Verify Email */
export async function sendWelcomeVerifyEmail(params: {
  to: string;
  name?: string;
  code: string;
  verifyUrl: string;
  expiresInMinutes?: number;
  categories?: CategoryTeaser[];
  bestSellers?: ProductTeaser[];
}) {
  const html = await renderAsync(
    <WelcomeEmail
      name={params.name}
      siteUrl={SITE_BASE}
      verificationCode={params.code}
      verifyUrl={params.verifyUrl}
      expiresInMinutes={params.expiresInMinutes ?? 15}
      categories={params.categories}
      bestSellers={params.bestSellers}
    />
  );

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to: params.to,
    subject: 'Verify your Prince Foods account',
    html,
    replyTo: process.env.REPLY_TO ?? process.env.SUPPORT_EMAIL ?? undefined,
    tags: [{ name: 'category', value: 'welcome-verify' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/** Shipment / tracking email */
export async function sendTrackingEmail(params: {
  to: string;
  orderId: string;
  displayId?: string | null;
  carrier: string;
  trackingNumber: string;
  trackingUrl?: string;
  products?: ProductTeaser[];
}) {
  const { to, orderId, displayId, carrier, trackingNumber, trackingUrl, products = [] } = params;

  const html = await renderAsync(
    <TrackingEmail
      orderId={orderId}
      displayId={displayId}
      carrier={carrier}
      trackingNumber={trackingNumber}
      trackingUrl={trackingUrl}
      products={products}
      brand={{
        logoUrl: LOGO_URL,
        primary: '#D62828',
        supportEmail: DEFAULT_TO,
        siteUrl: SITE_BASE
      }}
    />
  );

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to,
    subject: `Your Prince Foods order ${displayId ?? orderId} is on its way`,
    html,
    replyTo: process.env.REPLY_TO ?? DEFAULT_TO,
    tags: [
      { name: 'orderId', value: orderId },
      { name: 'kind', value: 'tracking' }
    ]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/** APC label ready email (admin notification) */
export async function sendApcLabelReadyEmail(params: {
  to: string | string[];
  orderId: string;
  displayId?: string | null;
  waybill: string;
  productCode?: string | null;
  trackingUrl?: string | null;
}) {
  const recipients = Array.isArray(params.to) ? params.to : [params.to];

  const html = await renderAsync(
    <ApcLabelReadyEmail
      siteUrl={SITE_BASE}
      orderId={params.orderId}
      displayId={params.displayId}
      waybill={params.waybill}
      productCode={params.productCode ?? null}
      trackingUrl={params.trackingUrl ?? null}
    />
  );

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to: recipients,
    subject: `APC label ready • ${params.displayId ?? params.orderId}`,
    html,
    replyTo: process.env.REPLY_TO ?? DEFAULT_TO,
    tags: [
      { name: 'category', value: 'apc-label-ready' },
      { name: 'orderId', value: params.orderId }
    ]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/** Order cancelled email */
export async function sendOrderCancelledEmail(params: {
  to: string;
  orderId: string;
  displayId?: string | null;
  reason?: string | null;
}) {
  const html = `
  <div style="font-family: system-ui, sans-serif; line-height:1.5; color:#111">
    <h2 style="margin:0 0 12px">Your order ${params.displayId ?? params.orderId} was cancelled</h2>
    ${params.reason ? `<p>Reason: ${params.reason}</p>` : ''}
    <p style="margin:12px 0 0">If this was unexpected, please contact <a href="mailto:${DEFAULT_TO}">${DEFAULT_TO}</a>.</p>
  </div>`;

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to: params.to,
    subject: `Order ${params.displayId ?? params.orderId} cancelled`,
    html,
    replyTo: DEFAULT_TO,
    tags: [{ name: 'category', value: 'order-cancelled' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/** Refund issued email */
export async function sendRefundEmail(params: {
  to: string;
  orderId: string;
  displayId?: string | null;
  amountPence: number;
}) {
  const amount = `£${(params.amountPence / 100).toFixed(2)}`;
  const html = `
  <div style="font-family: system-ui, sans-serif; line-height:1.5; color:#111">
    <h2>Your refund has been issued</h2>
    <p>Order: <strong>${params.displayId ?? params.orderId}</strong></p>
    <p>Amount: <strong>${amount}</strong></p>
    <p style="margin-top:12px;color:#555">It may take a few days to appear on your statement.</p>
  </div>`;

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to: params.to,
    subject: `Refund for order ${params.displayId ?? params.orderId}`,
    html,
    replyTo: DEFAULT_TO,
    tags: [{ name: 'category', value: 'refund' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/** Contact email changed notice */
export async function sendEmailChangedNotice(params: {
  oldEmail?: string | null;
  newEmail: string;
  orderId: string;
  displayId?: string | null;
}) {
  const html = `
  <div style="font-family: system-ui, sans-serif; line-height:1.5; color:#111">
    <h2>Your contact email was updated</h2>
    <p>Order: <strong>${params.displayId ?? params.orderId}</strong></p>
    ${params.oldEmail ? `<p>Previous: ${params.oldEmail}</p>` : ''}
    <p>New: <strong>${params.newEmail}</strong></p>
    <p style="margin-top:12px;color:#555">If you did not request this, please reply immediately.</p>
  </div>`;

  const resend = getResendOrThrow();
  const recipients = [params.newEmail];
  if (params.oldEmail && params.oldEmail !== params.newEmail) recipients.push(params.oldEmail);

  const { data, error } = await resend.emails.send({
    from: FROM,
    to: recipients,
    subject: `Email changed for order ${params.displayId ?? params.orderId}`,
    html,
    replyTo: DEFAULT_TO,
    tags: [{ name: 'category', value: 'order-email-changed' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/**
 * Promo code email
 */
export async function sendPromotionCodeEmail(params: {
  to: string | string[];
  name?: string | null;
  code: string;
  subject: string;
  message?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
}) {
  const recipients = Array.isArray(params.to) ? params.to : [params.to];

  const html = await renderAsync(
    <PromotionCodeEmail
      name={params.name ?? null}
      code={params.code}
      title={params.subject}
      message={params.message ?? null}
      siteUrl={SITE_BASE}
      validFrom={params.startsAt ?? null}
      validTo={params.endsAt ?? null}
      logoUrl={LOGO_URL}
      supportEmail={DEFAULT_TO}
      primary="#D62828"
    />
  );

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to: recipients,
    subject: params.subject,
    html,
    replyTo: process.env.REPLY_TO ?? DEFAULT_TO,
    tags: [{ name: 'category', value: 'promo-code' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

export async function sendOfferEmail(params: {
  to: string | string[];
  title: string;
  message?: string | null;
  offerHeadline: string;
  sectionTitle?: string | null;
  products?: Array<{
    id: string;
    name: string;
    href: string;
    imageUrl?: string | null;
    pricePence?: number | null;
    categoryName?: string | null;
  }>;
  ctaLabel?: string | null;
  ctaHref?: string | null;
  name?: string | null;
}) {
  const recipients = Array.isArray(params.to) ? params.to : [params.to];

  const html = await renderAsync(
    <OfferEmail
      name={params.name ?? null}
      title={params.title}
      message={params.message ?? null}
      offerHeadline={params.offerHeadline}
      sectionTitle={params.sectionTitle ?? null}
      products={params.products ?? []}
      siteUrl={SITE_BASE}
      ctaLabel={params.ctaLabel ?? null}
      ctaHref={params.ctaHref ?? null}
      logoUrl={LOGO_URL}
      supportEmail={DEFAULT_TO}
      primary="#D62828"
    />
  );

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to: recipients,
    subject: params.title,
    html,
    replyTo: process.env.REPLY_TO ?? DEFAULT_TO,
    tags: [{ name: 'category', value: 'offer' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/** Escape user-authored text before putting it in an HTML email body. */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Reply to a question asked through the FAQ page's "ask us" box.
 *
 * Both the question and the answer are free text typed by a person, so both
 * are escaped — an unescaped apostrophe is harmless, but an unescaped `<` from
 * a pasted snippet would mangle the email, and worse from a hostile submitter.
 */
export async function sendFaqAnswerEmail(params: {
  to: string;
  name?: string | null;
  question: string;
  answer: string;
}) {
  const greeting = params.name ? `Hi ${escapeHtml(params.name)},` : 'Hi,';

  const html = `
  <div style="font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; line-height:1.6; color:#111; max-width:560px">
    <p style="margin:0 0 16px">${greeting}</p>
    <p style="margin:0 0 20px">Thanks for getting in touch. Here's the answer to your question.</p>

    <div style="padding:14px 16px; background:#f6f7f9; border-radius:10px; margin:0 0 16px">
      <div style="font-size:12px; text-transform:uppercase; letter-spacing:.06em; color:#6b7280; margin-bottom:6px">You asked</div>
      <div style="font-weight:600">${escapeHtml(params.question)}</div>
    </div>

    <div style="padding:14px 16px; border:1px solid #e5e7eb; border-radius:10px; margin:0 0 20px">
      <div style="font-size:12px; text-transform:uppercase; letter-spacing:.06em; color:#6b7280; margin-bottom:6px">Our answer</div>
      <div style="white-space:pre-wrap">${escapeHtml(params.answer)}</div>
    </div>

    <p style="margin:0 0 20px">
      <a href="${SITE_BASE}/faq" style="color:#c8102e; font-weight:600">See more FAQs</a>
    </p>

    <p style="margin:0; color:#6b7280; font-size:13px">
      Still stuck? Just reply to this email and we'll pick it up.
    </p>
  </div>`;

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to: [params.to],
    subject: 'Re: your question',
    html,
    // Replies should reach support, not a no-reply void.
    replyTo: DEFAULT_TO,
    tags: [{ name: 'category', value: 'faq-answer' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/** Tells the team a contact message arrived, with enough to triage from email. */
export async function sendContactReceiptToSupport(params: {
  ref: string;
  name: string;
  email: string;
  phone?: string;
  subject?: string;
  message: string;
}) {
  const row = (label: string, value: string) =>
    value
      ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;vertical-align:top">${label}</td>
           <td style="padding:4px 0"><strong>${escapeHtml(value)}</strong></td></tr>`
      : '';

  const html = `
  <div style="font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; line-height:1.6; color:#111; max-width:620px">
    <p style="margin:0 0 16px">New message from the contact form.</p>
    <table style="border-collapse:collapse;font-size:14px;margin:0 0 16px">
      ${row('Reference', params.ref)}
      ${row('Name', params.name)}
      ${row('Email', params.email)}
      ${row('Phone', params.phone ?? '')}
      ${row('Subject', params.subject ?? '')}
    </table>
    <div style="padding:14px 16px;border:1px solid #e5e7eb;border-radius:10px;white-space:pre-wrap">${escapeHtml(params.message)}</div>
    <p style="margin:18px 0 0">
      <a href="${SITE_BASE}/admin/messages" style="color:#c8102e;font-weight:600">Reply in the admin</a>
    </p>
  </div>`;

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to: [DEFAULT_TO],
    // `||` not `??`: an empty subject should fall through to the sender's
    // name, not be used as a blank subject line.
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
    subject: `Contact #${params.ref}: ${params.subject || params.name}`,
    html,
    // Hitting reply in the mail client should reach the customer directly.
    replyTo: params.email,
    tags: [{ name: 'category', value: 'contact-received' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}

/** The staff reply to a contact message. */
export async function sendContactReplyEmail(params: {
  to: string;
  name?: string | null;
  ref: string;
  reply: string;
}) {
  const html = `
  <div style="font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; line-height:1.6; color:#111; max-width:560px">
    <p style="margin:0 0 16px">${params.name ? `Hi ${escapeHtml(params.name)},` : 'Hi,'}</p>
    <p style="margin:0 0 20px">Thanks for getting in touch about <strong>#${escapeHtml(params.ref)}</strong>.</p>

    <div style="padding:14px 16px;border:1px solid #e5e7eb;border-radius:10px;margin:0 0 20px;white-space:pre-wrap">${escapeHtml(params.reply)}</div>

    <p style="margin:0;color:#6b7280;font-size:13px">
      Just reply to this email if you need anything else, and we'll pick it up.
    </p>
  </div>`;

  const resend = getResendOrThrow();
  const { data, error } = await resend.emails.send({
    from: FROM,
    to: [params.to],
    subject: `Re: your message (#${params.ref})`,
    html,
    replyTo: DEFAULT_TO,
    tags: [{ name: 'category', value: 'contact-reply' }]
  });

  if (error) throw error;
  return { id: data?.id ?? null };
}
