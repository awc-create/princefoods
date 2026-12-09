// src/app/login/LoginClient.tsx
'use client';

import LoginForm from '@/components/auth/LoginForm';
import { safePublicCallbackUrl } from '@/lib/auth-redirect';
import { useSearchParams } from 'next/navigation';

/**
 * Which social buttons to show.
 *
 * These are NEXT_PUBLIC_* flags rather than a check on the real credentials,
 * because the client bundle can't see server secrets. Set each one to 'true'
 * only once that provider's keys are actually in the server environment —
 * a button without working keys sends the customer to the provider's error
 * page, which is worse than no button at all.
 */
const hasGoogle = process.env.NEXT_PUBLIC_GOOGLE_ENABLED === 'true';
const hasFacebook = process.env.NEXT_PUBLIC_FACEBOOK_ENABLED === 'true';
const hasApple = process.env.NEXT_PUBLIC_APPLE_ENABLED === 'true';

export default function LoginClient() {
  const sp = useSearchParams();
  const callbackUrl = safePublicCallbackUrl(sp?.get('callbackUrl'));
  return (
    <LoginForm
      callbackUrl={callbackUrl}
      hasGoogle={hasGoogle}
      hasFacebook={hasFacebook}
      hasApple={hasApple}
    />
  );
}
