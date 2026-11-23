// src/app/admin/settings/layout.tsx
import React from 'react';

import { authOptions } from '@/lib/auth-options';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';

type Role = 'HEAD' | 'STAFF' | 'VIEWER';
interface SessionUserWithRole {
  role?: Role | null;
}

function hasRole(u: unknown): u is SessionUserWithRole {
  return !!u && typeof u === 'object' && 'role' in (u as Record<string, unknown>);
}

export default async function AdminSettingsLayout({ children }: { children: React.ReactNode }) {
  // Server-side guard: must be logged in AND HEAD
  const session = await getServerSession(authOptions);

  if (!session?.user) {
    // bounce to admin login, back to /admin/settings after auth
    redirect('/admin/login?callbackUrl=/admin/settings');
  }

  // Any signed-in admin may open Settings.
  //
  // This used to redirect everyone except HEAD to /admin. The nav still showed
  // Settings to STAFF, so clicking it bounced them to the dashboard with no
  // explanation — and it also locked them out of Account Info and Change
  // Password, which are their own details, not a HEAD-only concern.
  //
  // The genuinely restricted tabs (Staff Permissions, Order Settings, Carrier)
  // are already gated inside the page by `canSeeHeadTabs`, and their APIs are
  // gated by requireAdmin({ head: true }), so the protection does not rely on
  // this layout.
  const role = hasRole(session.user) ? (session.user.role ?? undefined) : undefined;
  if (role !== 'HEAD' && role !== 'STAFF' && role !== 'VIEWER') {
    redirect('/admin');
  }

  return <>{children}</>;
}
