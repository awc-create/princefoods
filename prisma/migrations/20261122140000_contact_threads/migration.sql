-- Store messages sent from the Contact page, as threads that can be replied to.
--
-- The contact form posted to /api/contact, which did not exist. The client only
-- caught network errors, so the 404 fell through to the success path: every
-- message was discarded while the customer was told it had been received.
--
-- Hand-written (not `prisma migrate dev`) because the authoring environment
-- cannot reach binaries.prisma.sh. Idempotent, so a partial run can be repeated.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ContactThreadStatus') THEN
    CREATE TYPE "ContactThreadStatus" AS ENUM ('NEW', 'ANSWERED', 'CLOSED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ContactAuthor') THEN
    CREATE TYPE "ContactAuthor" AS ENUM ('CUSTOMER', 'STAFF');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "ContactThread" (
  "id"             TEXT NOT NULL,
  "ref"            TEXT NOT NULL,
  "name"           TEXT NOT NULL,
  "email"          TEXT NOT NULL,
  "phone"          TEXT,
  "address"        TEXT,
  "subject"        TEXT,
  "userId"         TEXT,
  "status"         "ContactThreadStatus" NOT NULL DEFAULT 'NEW',
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL,
  "lastCustomerAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastStaffAt"    TIMESTAMP(3),
  "customerReadAt" TIMESTAMP(3),
  CONSTRAINT "ContactThread_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ContactMessage" (
  "id"         TEXT NOT NULL,
  "threadId"   TEXT NOT NULL,
  "author"     "ContactAuthor" NOT NULL,
  "body"       TEXT NOT NULL,
  "staffEmail" TEXT,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContactMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ContactThread_ref_key"
  ON "ContactThread" ("ref");
CREATE INDEX IF NOT EXISTS "ContactThread_status_updatedAt_idx"
  ON "ContactThread" ("status", "updatedAt");
CREATE INDEX IF NOT EXISTS "ContactThread_userId_updatedAt_idx"
  ON "ContactThread" ("userId", "updatedAt");
CREATE INDEX IF NOT EXISTS "ContactThread_email_updatedAt_idx"
  ON "ContactThread" ("email", "updatedAt");
CREATE INDEX IF NOT EXISTS "ContactMessage_threadId_createdAt_idx"
  ON "ContactMessage" ("threadId", "createdAt");

-- Deleting a thread should take its messages with it.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ContactMessage_threadId_fkey'
  ) THEN
    ALTER TABLE "ContactMessage"
      ADD CONSTRAINT "ContactMessage_threadId_fkey"
      FOREIGN KEY ("threadId") REFERENCES "ContactThread"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;
