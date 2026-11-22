-- Record sign-in attempts, and when each account last got in.
--
-- Nothing tracked logins before this: no lastLoginAt, no sign-in hook, and
-- UserAudit only covers admin-initiated account actions. Support could not
-- answer "when did they last sign in?", and repeated failed attempts against
-- one account left no trace.
--
-- LoginEvent holds personal data (IP address). It is a security and support
-- log, not analytics, so prune it on a schedule rather than keeping it
-- indefinitely.
--
-- Hand-written (not `prisma migrate dev`) because the authoring environment
-- cannot reach binaries.prisma.sh. Idempotent, so a partial run can repeat.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "LoginEvent" (
  "id"        TEXT NOT NULL,
  "userId"    TEXT,
  "email"     TEXT NOT NULL,
  "success"   BOOLEAN NOT NULL,
  "method"    TEXT NOT NULL,
  "reason"    TEXT,
  "ip"        TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoginEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "LoginEvent_userId_createdAt_idx"
  ON "LoginEvent" ("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "LoginEvent_email_createdAt_idx"
  ON "LoginEvent" ("email", "createdAt");
CREATE INDEX IF NOT EXISTS "LoginEvent_success_createdAt_idx"
  ON "LoginEvent" ("success", "createdAt");

-- Deleting a user takes their sign-in history with them. The column stays
-- nullable: an attempt against an address with no account is still worth
-- recording, and has nobody to link to.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'LoginEvent_userId_fkey'
  ) THEN
    ALTER TABLE "LoginEvent"
      ADD CONSTRAINT "LoginEvent_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;
