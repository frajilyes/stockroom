ALTER TYPE "transfer_status" RENAME VALUE 'IN_TRANSIT' TO 'DISPATCHED';

UPDATE "transfer" SET "status" = 'RECEIVED' WHERE "status" = 'CLOSED';

ALTER TYPE "transfer_status" RENAME TO "transfer_status_old";

CREATE TYPE "transfer_status" AS ENUM ('DRAFT', 'DISPATCHED', 'RECEIVED');

ALTER TABLE "transfer" ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "transfer"
  ALTER COLUMN "status" TYPE "transfer_status"
  USING "status"::text::"transfer_status";

ALTER TABLE "transfer" ALTER COLUMN "status" SET DEFAULT 'DRAFT';

DROP TYPE "transfer_status_old";

ALTER TABLE "transfer"
  ADD CONSTRAINT "transfer_dispatched_has_date" CHECK (
    ("status" = 'DRAFT' AND "dispatched_at" IS NULL) OR
    ("status" <> 'DRAFT' AND "dispatched_at" IS NOT NULL)
  );

ALTER TABLE "transfer"
  ADD CONSTRAINT "transfer_received_has_date" CHECK (
    ("status" = 'RECEIVED' AND "received_at" IS NOT NULL) OR
    ("status" <> 'RECEIVED' AND "received_at" IS NULL)
  );

ALTER TABLE "transfer"
  ADD CONSTRAINT "transfer_sites_differ" CHECK ("from_site_id" <> "to_site_id");

ALTER TABLE "transfer_line"
  ADD CONSTRAINT "transfer_line_sent_positive" CHECK ("quantity_sent" > 0);

ALTER TABLE "transfer_line"
  ADD CONSTRAINT "transfer_line_received_within_sent" CHECK (
    "quantity_received" IS NULL OR
    ("quantity_received" >= 0 AND "quantity_received" <= "quantity_sent")
  );

CREATE INDEX "transfer_in_transit_idx"
  ON "transfer" ("company_id", "from_site_id", "to_site_id")
  WHERE "status" = 'DISPATCHED';
