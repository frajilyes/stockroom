DO $migration$
DECLARE
  v_rejected bigint;
BEGIN
  SELECT count(*) INTO v_rejected FROM "stock_count" WHERE "status" = 'REJECTED';
  IF v_rejected > 0 THEN
    RAISE EXCEPTION
      'Migration stopped: % stock_count row(s) are REJECTED, a status that no longer exists. Decide what those counts mean before migrating.',
      v_rejected;
  END IF;
END $migration$;

UPDATE "stock_count_line" AS l
   SET "system_quantity" = stock_now(l."sku_id", c."site_id")
  FROM "stock_count" AS c
 WHERE c."id" = l."stock_count_id"
   AND l."system_quantity" IS NULL;

ALTER TABLE "stock_count_line" ALTER COLUMN "system_quantity" SET NOT NULL;

ALTER TYPE "count_status" RENAME TO "count_status_old";

CREATE TYPE "count_status" AS ENUM ('PENDING', 'MATCHED', 'APPROVED');

ALTER TABLE "stock_count" ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "stock_count"
  ALTER COLUMN "status" TYPE "count_status"
  USING (
    CASE "status"::text
      WHEN 'APPROVED' THEN 'APPROVED'
      ELSE 'PENDING'
    END
  )::"count_status";

ALTER TABLE "stock_count" ALTER COLUMN "status" SET DEFAULT 'PENDING';

DROP TYPE "count_status_old";

UPDATE "stock_count" AS c
   SET "status" = 'MATCHED'
 WHERE c."status" = 'PENDING'
   AND NOT EXISTS (
     SELECT 1 FROM "stock_count_line" l
      WHERE l."stock_count_id" = c."id"
        AND l."counted_quantity" <> l."system_quantity"
   );

UPDATE "stock_count"
   SET "approved_at" = "counted_at"
 WHERE "status" = 'APPROVED'
   AND "approved_at" IS NULL;

UPDATE "stock_count"
   SET "approved_at" = NULL, "approved_by_id" = NULL
 WHERE "status" <> 'APPROVED'
   AND ("approved_at" IS NOT NULL OR "approved_by_id" IS NOT NULL);

ALTER TABLE "stock_count"
  ADD CONSTRAINT "stock_count_approved_has_date" CHECK (
    ("status" = 'APPROVED' AND "approved_at" IS NOT NULL) OR
    ("status" <> 'APPROVED' AND "approved_at" IS NULL AND "approved_by_id" IS NULL)
  );

ALTER TABLE "stock_count_line"
  ADD CONSTRAINT "stock_count_line_counted_not_negative" CHECK ("counted_quantity" >= 0);

ALTER TABLE "stock_count_line"
  ADD CONSTRAINT "stock_count_line_system_not_negative" CHECK ("system_quantity" >= 0);

CREATE OR REPLACE FUNCTION stock_count_adjustment_needs_approval()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_status count_status;
BEGIN
  IF NEW.kind <> 'COUNT_ADJUSTMENT' OR NEW.document_ref IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT status INTO v_status
    FROM "stock_count"
   WHERE company_id = NEW.company_id
     AND reference  = NEW.document_ref;

  IF v_status IS NOT NULL AND v_status <> 'APPROVED' THEN
    RAISE EXCEPTION
      'Count % is %: a counted difference becomes an adjustment only once the count is approved.',
      NEW.document_ref, lower(v_status::text)
      USING
        ERRCODE = 'check_violation',
        HINT    = 'Approve the count through POST /counts/{id}/approve; a count with no difference needs no approval and posts no adjustment.';
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER "stock_count_adjustment_after_approval"
  BEFORE INSERT ON "stock_movement"
  FOR EACH ROW EXECUTE FUNCTION stock_count_adjustment_needs_approval();
