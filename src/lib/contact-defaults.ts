// src/lib/contact-defaults.ts
/**
 * Default content for the Contact page, and the reader for its saved value.
 *
 * All of this was hardcoded in the page: the heading, the reply time, the
 * office cards, and the support address — which appeared five separate times,
 * including inside the form's error messages. The admin had a "Contact page
 * editor (coming soon)" stub in the nav that did nothing, so changing any of
 * it meant a code change and a deploy.
 *
 * Stored in AppSetting under `site.contact`, the same way the APC warehouse
 * settings are, so no migration is needed.
 */
import { fromJson } from '@/lib/json';
import { prisma } from '@/lib/prisma';
import type { ContactSettingsDTO } from '@/types/contactSettings';

export const CONTACT_SETTINGS_KEY = 'site.contact';

export const CONTACT_DEFAULTS: ContactSettingsDTO = {
  heading: 'We’re here to help',
  intro: 'Questions about orders, products, or wholesale? Our team usually replies within {hours}.',
  replyTime: '24-48 hours',
  supportEmail: 'support@prince-foods.com',
  badges: [
    { id: 'b1', label: 'UK-based' },
    { id: 'b2', label: 'Since 2007' },
    { id: 'b3', label: 'Secure & private' }
  ],
  quickLinks: [
    { id: 'q1', label: 'Where is my order?', href: '/faq?q=order' },
    { id: 'q2', label: 'Frozen items', href: '/faq?q=frozen' }
  ],
  officesHeading: 'Our Office Locations',
  offices: [
    {
      id: 'o1',
      name: 'Prince Foods (UK) Ltd',
      lines: ['Unit C, 45 Riverside Way', 'Uxbridge, Greater London, UB8 2YF'],
      email: 'info.uk@prince-foods.com',
      flagUrl: '/assets/uk-flag.avif',
      flagAlt: 'UK Flag'
    },
    {
      id: 'o2',
      name: 'Prince Foods International Ltd',
      lines: ['17-1365 Neilson Road', 'Scarborough, ON M1B 0C6'],
      email: 'info.ca@prince-foods.com',
      flagUrl: '/assets/canada-flag.avif',
      flagAlt: 'Canada Flag'
    }
  ]
};

/** Merge a saved value over the defaults, field by field. */
export function contactRowToDto(value: unknown): ContactSettingsDTO {
  if (!value || typeof value !== 'object') return CONTACT_DEFAULTS;
  const v = fromJson<Partial<ContactSettingsDTO>>(value);

  return {
    // `||` not `??` throughout: a field cleared in the editor arrives as '',
    // and an empty heading or support address should fall back rather than
    // render a blank page or a mailto: with no address.
    /* eslint-disable @typescript-eslint/prefer-nullish-coalescing */
    heading: v.heading?.trim() || CONTACT_DEFAULTS.heading,
    intro: v.intro?.trim() || CONTACT_DEFAULTS.intro,
    replyTime: v.replyTime?.trim() || CONTACT_DEFAULTS.replyTime,
    supportEmail: v.supportEmail?.trim() || CONTACT_DEFAULTS.supportEmail,
    officesHeading: v.officesHeading?.trim() || CONTACT_DEFAULTS.officesHeading,
    /* eslint-enable @typescript-eslint/prefer-nullish-coalescing */

    // Lists may legitimately be emptied, so an empty array is respected.
    badges: Array.isArray(v.badges) ? v.badges : CONTACT_DEFAULTS.badges,
    quickLinks: Array.isArray(v.quickLinks) ? v.quickLinks : CONTACT_DEFAULTS.quickLinks,
    offices: Array.isArray(v.offices) ? v.offices : CONTACT_DEFAULTS.offices
  };
}

/** Read the saved settings; falls back to defaults if the row or DB is away. */
export async function getContactSettings(): Promise<ContactSettingsDTO> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: CONTACT_SETTINGS_KEY } });
    return contactRowToDto(row?.value ?? null);
  } catch {
    return CONTACT_DEFAULTS;
  }
}
