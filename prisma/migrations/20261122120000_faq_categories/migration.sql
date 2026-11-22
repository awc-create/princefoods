-- Group FAQ entries under headings on the public page.
--
-- Free text rather than an enum or a join table: the useful set of groupings
-- is editorial and will change, and renaming a heading should not require a
-- schema migration. NULL or empty means ungrouped.
--
-- Hand-written (not `prisma migrate dev`) because the authoring environment
-- cannot reach binaries.prisma.sh. Idempotent, so a partial run can be repeated.

ALTER TABLE "Faq" ADD COLUMN IF NOT EXISTS "category" TEXT;

-- The public page reads one category's entries at a time, in position order.
CREATE INDEX IF NOT EXISTS "Faq_category_position_idx"
  ON "Faq" ("category", "position");
