import { prisma } from '@/lib/prisma';
import { verifyCodeAttemptLimiter } from '@/lib/rate-limit';
import { getClientIp, tooManyRequests } from '@/lib/rate-limit-response';
import { consumeVerificationByCode, consumeVerificationByToken } from '@/lib/verify';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Burn every outstanding code for this address.
 *
 * Rate limiting alone only slows guessing down; the code stays valid for its
 * whole window, so an attacker can keep coming back. Invalidating it after
 * repeated failures means a run of wrong guesses costs the attacker the
 * target they were guessing at, and the real user simply requests a new code.
 */
async function burnCodes(email: string) {
  try {
    await prisma.verificationToken.deleteMany({ where: { identifier: email } });
  } catch (e) {
    console.error('[verify-code] could not invalidate codes', e);
  }
}

export async function POST(req: Request) {
  try {
    const { email, code, token } = (await req.json()) as {
      email?: string;
      code?: string;
      token?: string;
    };
    if (!email) return NextResponse.json({ ok: false, error: 'Missing email' }, { status: 400 });

    const identifier = email.toLowerCase().trim();

    // This endpoint had no limit at all. A six-digit code is 900,000
    // possibilities, and nothing stopped an attacker who knew an address from
    // requesting a code and working through them: that is the entire
    // passwordless sign-in path.
    //
    // Per email AND per IP: per-email alone lets one attacker walk through
    // many accounts; per-IP alone is defeated by rotating addresses.
    const ip = getClientIp(req);
    for (const key of [`email:${identifier}`, `ip:${ip}`]) {
      const limit = verifyCodeAttemptLimiter(key);
      if (!limit.allowed) {
        await burnCodes(identifier);
        return tooManyRequests(limit);
      }
    }

    let result;
    if (token) result = await consumeVerificationByToken(identifier, token);
    else if (code) result = await consumeVerificationByCode(identifier, String(code).trim());
    else return NextResponse.json({ ok: false, error: 'Missing code or token' }, { status: 400 });

    if (!result.ok) {
      // Deliberately the same message for a wrong code and an unknown
      // address, so this cannot be used to discover which emails have
      // accounts.
      const map: Record<string, string> = {
        'bad-token': 'Invalid or expired link',
        'bad-code': 'Invalid or expired code'
      };
      return NextResponse.json(
        { ok: false, error: map[result.reason] ?? 'Verification failed' },
        { status: 400 }
      );
    }

    // Mark verified. updateMany, not update: a valid code for an address with
    // no user row should not throw a 500.
    await prisma.user.updateMany({
      where: { email: identifier },
      data: {
        emailVerified: new Date(),
        welcomeStatus: 'COMPLETED',
        welcomedAt: new Date()
      }
    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[verify-code] error', e);
    return NextResponse.json({ ok: false, error: 'Server error' }, { status: 500 });
  }
}
