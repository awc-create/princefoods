'use client';

/**
 * A dropdown that cannot be clipped or open off-screen.
 *
 * Admin menus were `position: absolute` inside the page, which breaks in two
 * ways here:
 *
 *  - `.adminWrapper` is `overflow: hidden` and every table sits in a
 *    `.tableWrap` with `overflow: auto`, so a menu that extends past either
 *    boundary is cut off rather than drawn over it.
 *  - They were anchored with `right: 0`, which is correct for a menu opened
 *    from the right-hand end of a table row, but sends the menu off to the
 *    left when the trigger is at the start of the content area. That is what
 *    put the order page's Print and Actions menus under the sidebar.
 *
 * Rendering into a portal at a measured position removes both problems: the
 * menu is a child of <body>, so nothing clips it, and the side it opens on is
 * chosen from the space actually available.
 *
 * The notification bell already did this; this is that approach made reusable.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styles from './PopoverMenu.module.scss';

const GAP = 6;
const EDGE = 12;

export default function PopoverMenu({
  label,
  title,
  children,
  className,
  menuWidth = 260,
  align = 'auto',
  disabled = false
}: {
  /** Trigger contents. */
  label: React.ReactNode;
  title?: string;
  /** Menu contents. Receives a `close` callback so items can dismiss it. */
  children: (close: () => void) => React.ReactNode;
  className?: string;
  menuWidth?: number;
  /** 'auto' picks the side with room; 'start'/'end' force it. */
  align?: 'auto' | 'start' | 'end';
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback(() => setOpen(false), []);

  const place = useCallback(() => {
    const b = btnRef.current?.getBoundingClientRect();
    if (!b) return;

    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;

    // Prefer opening from the trigger's left edge, but flip when that would
    // run past the right of the window.
    const wantEnd = align === 'end' || (align === 'auto' && b.left + menuWidth > vw - EDGE);
    let left = wantEnd ? b.right - menuWidth : b.left;
    left = Math.max(EDGE, Math.min(left, vw - menuWidth - EDGE));

    // Flip above the trigger if there is not enough room below.
    const belowRoom = vh - b.bottom;
    const height = menuRef.current?.offsetHeight ?? 0;
    const top =
      height > 0 && belowRoom < height + GAP + EDGE && b.top > height + GAP + EDGE
        ? b.top - height - GAP
        : b.bottom + GAP;

    setPos({ top, left });
  }, [align, menuWidth]);

  // Measure before paint so the menu never appears in the wrong place first.
  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;

    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    // Reposition rather than drift: the trigger may be inside a scrolling
    // table, and the menu is no longer a sibling of it.
    const onMove = () => place();

    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, close, place]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={className ?? styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        title={title}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        {label}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            className={styles.menu}
            role="menu"
            style={{
              top: pos?.top ?? -9999,
              left: pos?.left ?? -9999,
              width: menuWidth,
              // Hidden until measured, so it cannot flash at 0,0.
              visibility: pos ? 'visible' : 'hidden'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {children(close)}
          </div>,
          document.body
        )}
    </>
  );
}
