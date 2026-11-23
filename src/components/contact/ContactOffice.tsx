import type { ContactOffice } from '@/types/contactSettings';
import Image from 'next/image';
import styles from './ContactOffice.module.scss';

/**
 * Office cards on the Contact page.
 *
 * The two offices and their addresses used to be written out twice in this
 * file, so moving an office or adding a third meant editing code. They come
 * from the Contact page editor now.
 */
export default function ContactOffices({
  heading,
  offices
}: {
  heading: string;
  offices: ContactOffice[];
}) {
  // An admin who deletes every office means to remove the section.
  if (offices.length === 0) return null;

  return (
    <section className={styles.offices} aria-labelledby="office-heading">
      <h2 id="office-heading" className={styles.heading}>
        {heading}
      </h2>

      <div className={styles.grid}>
        {offices.map((o) => (
          <article key={o.id} className={styles.office}>
            <div className={styles.body}>
              {o.flagUrl && (
                <Image
                  src={o.flagUrl}
                  alt={o.flagAlt}
                  width={240}
                  height={160}
                  className={styles.flag}
                />
              )}

              <h3 className={styles.title}>{o.name}</h3>

              {o.lines
                .filter((l) => l.trim())
                .map((line, i) => (
                  <p key={i} className={styles.line}>
                    {line}
                  </p>
                ))}
            </div>

            {o.email && (
              <div className={styles.footer}>
                <a className={styles.email} href={`mailto:${o.email}`}>
                  {o.email}
                </a>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
