// src/lib/site-url.ts
/**
 * The public base URL of this site, for building absolute URLs that leave the
 * app — Stripe redirect targets, links in emails, PDF asset paths.
 *
 * Several call sites previously read `NEXT_PUBLIC_BASE_URL` directly and fell
 * back to `http://localhost:3000`. That variable is not set in any environment
 * file, so in production the fallback always won: Stripe was told to send
 * paying customers to localhost. The fallback hid the misconfiguration instead
 * of surfacing it.
 *
 * Order of preference:
 *   1. NEXT_PUBLIC_SITE_URL  — what .env.production actually defines
 *   2. NEXT_PUBLIC_BASE_URL  — the older name, still honoured if anyone sets it
 *   3. SITE_URL              — server-only variant
 *   4. localhost             — development only; throws in production instead
 */

function clean(v: string | undefined): string | null {
  const t = v?.trim().replace(/\/$/, '');
  if (!t) return null;
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

export function siteUrl(): string {
  const resolved =
    clean(process.env.NEXT_PUBLIC_SITE_URL) ??
    clean(process.env.NEXT_PUBLIC_BASE_URL) ??
    clean(process.env.SITE_URL);

  if (resolved) return resolved;

  // Falling back to localhost in production is never right: it produces links
  // that are broken for every customer, silently. Fail loudly instead — the
  // prebuild guard checks for this so it should never reach a deploy.
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Site URL is not configured. Set NEXT_PUBLIC_SITE_URL to the public address of the site.'
    );
  }

  return 'http://localhost:3000';
}

/** Absolute URL for a path on this site. `path` should start with "/". */
export function absoluteUrl(path: string): string {
  return `${siteUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}
