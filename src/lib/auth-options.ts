// src/lib/auth-options.ts
import { passwordAttemptLimiter } from '@/lib/rate-limit';
import { prisma } from '@/lib/prisma';
import { PrismaAdapter } from '@next-auth/prisma-adapter';
import bcrypt from 'bcryptjs';
import type { DefaultSession, NextAuthOptions, User as NextAuthUser } from 'next-auth';
import type { AdapterUser } from 'next-auth/adapters';
import type { JWT } from 'next-auth/jwt';
import Apple from 'next-auth/providers/apple';
import Credentials from 'next-auth/providers/credentials';
import Facebook from 'next-auth/providers/facebook';
import Google from 'next-auth/providers/google';
import { z } from 'zod';

type Role = 'HEAD' | 'STAFF' | 'VIEWER';
type AppJWT = JWT & { id?: string; role?: Role };
type AppSessionUser = DefaultSession['user'] & { id?: string; role?: Role };

const CredentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8)
});

function isAdapterUser(u: NextAuthUser | AdapterUser): u is AdapterUser {
  return 'id' in u && typeof (u as AdapterUser).id === 'string';
}


/**
 * Brute-force guard for password sign-in. Keyed on BOTH the account and the
 * caller's IP so one attacker can't spray many accounts, and one account can't
 * be hammered from many IPs. Throwing surfaces as `error` on the client.
 */
function throttleOrThrow(email: string, req: unknown) {
  const headers =
    req && typeof req === 'object' && 'headers' in req
      ? ((req as { headers?: Record<string, string | undefined> }).headers ?? {})
      : {};
  // Empty strings must fall through to the next source, so `??` is wrong here —
  // pick the first candidate that actually has content.
  const ipCandidates = [headers['x-forwarded-for']?.split(',')[0], headers['x-real-ip']];
  const ip = ipCandidates.map((v) => v?.trim()).find((v) => !!v) ?? 'unknown';

  for (const key of [`email:${email}`, `ip:${ip}`]) {
    if (!passwordAttemptLimiter(key).allowed) {
      throw new Error('TOO_MANY_ATTEMPTS');
    }
  }
}

/** Pull the caller's IP and user agent out of the NextAuth request object. */
function requestMeta(req: unknown): { ip: string | null; userAgent: string | null } {
  const headers =
    req && typeof req === 'object' && 'headers' in req
      ? ((req as { headers?: Record<string, string | undefined> }).headers ?? {})
      : {};
  const ipCandidates = [headers['x-forwarded-for']?.split(',')[0], headers['x-real-ip']];
  const ip = ipCandidates.map((v) => v?.trim()).find((v) => !!v) ?? null;
  return { ip, userAgent: headers['user-agent']?.slice(0, 300) ?? null };
}

/**
 * Write a sign-in attempt to the log.
 *
 * Never throws and never blocks: an audit row failing to write must not stop
 * someone signing in, or hand an attacker a way to break login by making the
 * database unhappy. `reason` is a short code for the admin view and must
 * never carry a password or token.
 */
async function recordLogin(args: {
  email: string;
  success: boolean;
  method: string;
  reason?: string;
  userId?: string | null;
  req?: unknown;
}) {
  try {
    const { ip, userAgent } = requestMeta(args.req);
    await prisma.loginEvent.create({
      data: {
        email: args.email.toLowerCase().slice(0, 254),
        success: args.success,
        method: args.method,
        reason: args.reason ?? null,
        userId: args.userId ?? null,
        ip,
        userAgent
      }
    });
  } catch (e) {
    console.error('[auth] could not record login event', e);
  }
}

async function checkPassword(email: string, password: string) {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() }
  });
  if (!user || !user.password) return null;

  const ok = await bcrypt.compare(password, user.password);
  return ok ? user : null;
}

// ✅ IMPORTANT: only set cookie domain in production real domains.
// For localhost/admin.localhost, DO NOT set Domain=... or browser may drop it.
const cookieDomain =
  process.env.NODE_ENV === 'production' && process.env.AUTH_COOKIE_DOMAIN
    ? process.env.AUTH_COOKIE_DOMAIN
    : undefined;

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: 'jwt' },
  debug: process.env.NEXTAUTH_DEBUG === 'true',

  cookies: {
    sessionToken: {
      name:
        process.env.NODE_ENV === 'production'
          ? '__Secure-next-auth.session-token'
          : 'next-auth.session-token',
      options: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        ...(cookieDomain ? { domain: cookieDomain } : {})
      }
    },

    callbackUrl: {
      name:
        process.env.NODE_ENV === 'production'
          ? '__Secure-next-auth.callback-url'
          : 'next-auth.callback-url',
      options: {
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        ...(cookieDomain ? { domain: cookieDomain } : {})
      }
    },

    csrfToken: {
      name:
        process.env.NODE_ENV === 'production'
          ? '__Host-next-auth.csrf-token'
          : 'next-auth.csrf-token',
      options: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/'
        // ✅ DO NOT set domain here (especially not for localhost)
      }
    }
  },

  providers: [
    /**
     * Social sign-in. Each provider only appears once its credentials are in
     * the environment, so a half-configured one can never show a button that
     * dead-ends on the provider's error page.
     *
     * `allowDangerousEmailAccountLinking` is on for all three deliberately:
     * someone who signed up with a password and later taps "Continue with
     * Google" on the same address should land in their existing account, not
     * a duplicate with none of their orders. All three providers verify the
     * email address themselves before asserting it, which is what makes the
     * linking safe here.
     */
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
            allowDangerousEmailAccountLinking: true
          })
        ]
      : []),

    ...(process.env.FACEBOOK_CLIENT_ID && process.env.FACEBOOK_CLIENT_SECRET
      ? [
          Facebook({
            clientId: process.env.FACEBOOK_CLIENT_ID!,
            clientSecret: process.env.FACEBOOK_CLIENT_SECRET!,
            allowDangerousEmailAccountLinking: true
          })
        ]
      : []),

    /**
     * Apple's "client secret" is not a static string: it is a JWT signed with
     * the private key from the developer account, and it expires (six months
     * at most). Generate it with the key, team id and key id, put the result
     * in APPLE_CLIENT_SECRET, and diarise regenerating it — when it lapses,
     * Apple sign-in stops working with an invalid_client error.
     */
    ...(process.env.APPLE_CLIENT_ID && process.env.APPLE_CLIENT_SECRET
      ? [
          Apple({
            clientId: process.env.APPLE_CLIENT_ID!,
            clientSecret: process.env.APPLE_CLIENT_SECRET!,
            allowDangerousEmailAccountLinking: true
          })
        ]
      : []),

    Credentials({
      id: 'credentials',
      name: 'Email & Password',
      credentials: { email: {}, password: {} },
      authorize: async (raw, req) => {
        const parsed = CredentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const email = parsed.data.email.toLowerCase();
        const { password } = parsed.data;

        throttleOrThrow(email, req);

        const pending = await prisma.verificationToken.findFirst({
          where: { identifier: email, expires: { gt: new Date() } }
        });
        if (pending) {
          await recordLogin({ email, success: false, method: 'password', reason: 'UNVERIFIED', req });
          return null;
        }

        const user = await checkPassword(email, password);
        if (!user) {
          // Failures are logged here, not in `events.signIn`, because that
          // event only fires on success. This is also the only place with the
          // request, so it is where the IP comes from.
          await recordLogin({ email, success: false, method: 'password', reason: 'BAD_CREDENTIALS', req });
          return null;
        }

        await recordLogin({ email, success: true, method: 'password', userId: user.id, req });
        return { id: user.id, name: user.name, email: user.email, role: user.role as Role };
      }
    }),

    Credentials({
      id: 'admin-credentials',
      name: 'Admin Email & Password',
      credentials: { email: {}, password: {} },
      authorize: async (raw, req) => {
        const parsed = CredentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const email = parsed.data.email.toLowerCase();
        const { password } = parsed.data;

        throttleOrThrow(email, req);

        const user = await checkPassword(email, password);
        if (!user) {
          await recordLogin({ email, success: false, method: 'admin-password', reason: 'BAD_CREDENTIALS', req });
          return null;
        }

        const role = (user.role as Role) ?? 'VIEWER';
        if (role !== 'HEAD' && role !== 'STAFF') {
          // Correct password, wrong role. Worth distinguishing: it means a
          // real account is being used to try to reach the admin.
          await recordLogin({ email, success: false, method: 'admin-password', reason: 'NOT_STAFF', userId: user.id, req });
          return null;
        }

        await recordLogin({ email, success: true, method: 'admin-password', userId: user.id, req });
        return { id: user.id, name: user.name, email: user.email, role };
      }
    })
  ],

  callbacks: {
    async signIn({ user, account }) {
      // For OAuth providers (Google etc.), manually upsert the user AND account
      // since JWT strategy bypasses the adapter's createUser/linkAccount hooks
      if (
        account?.provider &&
        account.provider !== 'credentials' &&
        account.provider !== 'admin-credentials'
      ) {
        const email = user.email?.toLowerCase().trim();
        if (!email) return false;

        try {
          const dbUser = await prisma.user.upsert({
            where: { email },
            create: {
              email,
              name: user.name ?? email,
              emailVerified: new Date(),
              role: 'VIEWER'
            },
            update: {
              name: user.name ? { set: user.name } : undefined,
              emailVerified: new Date()
            },
            select: { id: true }
          });

          // Also upsert the Account so adapter_getUserByAccount resolves correctly
          await prisma.account.upsert({
            where: {
              provider_providerAccountId: {
                provider: account.provider,
                providerAccountId: account.providerAccountId
              }
            },
            create: {
              userId: dbUser.id,
              type: account.type,
              provider: account.provider,
              providerAccountId: account.providerAccountId,
              access_token: account.access_token,
              expires_at: account.expires_at,
              token_type: account.token_type,
              scope: account.scope,
              id_token: account.id_token
            },
            update: {
              access_token: account.access_token,
              expires_at: account.expires_at,
              id_token: account.id_token
            }
          });
        } catch (err) {
          console.error('[signIn callback] upsert error:', err);
          return false;
        }
      }
      return true;
    },

    async jwt({ token, user }) {
      const t = token as AppJWT;

      if (user) {
        if (isAdapterUser(user)) t.id = user.id;
        const maybeRole = (user as Partial<{ role: Role }>).role;
        if (maybeRole) t.role = maybeRole;
      }

      if ((!t.role || !t.id) && token.email) {
        const db = await prisma.user.findUnique({
          where: { email: String(token.email).toLowerCase() },
          select: { id: true, role: true }
        });
        if (db) {
          t.id = t.id ?? db.id;
          t.role = (t.role ?? db.role) as Role;
        }
      }

      return t;
    },

    async session({ session, token }) {
      if (session.user) {
        const u = session.user as AppSessionUser;
        const t = token as AppJWT;
        if (t.id) u.id = t.id;
        if (t.role) u.role = t.role;
      }
      return session;
    }
  },

  pages: {
    signIn: '/login',
    error: '/login'
  },

  /**
   * One place to stamp `lastLoginAt`, however the person got in.
   *
   * Successes for Google and the email link are also logged here, because
   * those never pass through a Credentials `authorize`. The credentials
   * providers log their own success instead: this event carries no request,
   * so logging them here would lose the IP, and logging in both places would
   * double-count.
   */
  events: {
    async signIn({ user, account }) {
      const email = user.email?.toLowerCase().trim();
      if (!email) return;

      const provider = account?.provider ?? 'unknown';
      const viaCredentials = provider === 'credentials' || provider === 'admin-credentials';

      try {
        await prisma.user.update({
          where: { email },
          data: { lastLoginAt: new Date() }
        });
      } catch (e) {
        console.error('[auth] could not stamp lastLoginAt', e);
      }

      if (!viaCredentials) {
        await recordLogin({
          email,
          success: true,
          method: provider === 'email' ? 'email-link' : provider,
          userId: user.id ?? null
        });
      }
    }
  },

  secret: process.env.NEXTAUTH_SECRET
};

declare module 'next-auth' {
  interface Session {
    user: {
      id?: string;
      role?: 'HEAD' | 'STAFF' | 'VIEWER';
    } & DefaultSession['user'];
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id?: string;
    role?: 'HEAD' | 'STAFF' | 'VIEWER';
  }
}
