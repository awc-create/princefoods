// src/app/contact/page.tsx
import ContactOffices from '@/components/contact/ContactOffice';
import { getContactSettings } from '@/lib/contact-defaults';
import { Suspense } from 'react';
import ContactClient from './ContactClient';

export const metadata = {
  title: 'Contact Us',
  description: 'Get in touch with Prince Foods for assistance or inquiries.'
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export default async function ContactPage() {
  const settings = await getContactSettings();

  return (
    <>
      <Suspense fallback={null}>
        <ContactClient settings={settings} />
      </Suspense>

      <Suspense fallback={null}>
        <ContactOffices heading={settings.officesHeading} offices={settings.offices} />
      </Suspense>
    </>
  );
}
