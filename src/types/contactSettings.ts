export interface ContactBadge {
  id: string;
  label: string;
}

export interface ContactQuickLink {
  id: string;
  label: string;
  href: string;
}

export interface ContactOffice {
  id: string;
  /** Shown above the address, e.g. "Prince Foods (UK) Ltd". */
  name: string;
  /** Address lines, one per line on the card. */
  lines: string[];
  email: string;
  /** Path under /public, e.g. /assets/uk-flag.avif. Blank hides the image. */
  flagUrl: string;
  flagAlt: string;
}

export interface ContactSettingsDTO {
  heading: string;
  /** Lead paragraph. `{hours}` is replaced with the reply time, in bold. */
  intro: string;
  /** e.g. "24-48 hours". */
  replyTime: string;
  /** The address shown on the page and used in its error messages. */
  supportEmail: string;
  badges: ContactBadge[];
  quickLinks: ContactQuickLink[];
  officesHeading: string;
  offices: ContactOffice[];
}
