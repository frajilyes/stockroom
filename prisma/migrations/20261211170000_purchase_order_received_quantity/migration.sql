-- R14 to R16 (BRD section 7.4) and acceptance point 5.
--
-- R15: "Receive against a PO in one or more deliveries. Part delivery is
-- normal." R16: "Receiving more than was ordered is not allowed."
--
-- The quantity already delivered now sits on the order line, beside the
-- quantity ordered, as a running total fed by each validated receipt line.
-- What is still open is quantity_ordered - quantity_received, which is one
-- read instead of a sum over receipt_line, and one row to lock when two
-- people receive the same order at the same time (R13).

ALTER TABLE "purchase_order_line"
  ADD COLUMN "quantity_received" DECIMAL(14,3) NOT NULL DEFAULT 0;

-- Orders received before this column existed: rebuild the total from the
-- receipt lines already posted against them.
UPDATE "purchase_order_line" AS pol
   SET "quantity_received" = COALESCE(sum.received, 0)
  FROM (
    SELECT rl."purchase_order_line_id" AS line_id,
           SUM(rl."quantity_received") AS received
      FROM "receipt_line" rl
      JOIN "receipt" r ON r."id" = rl."receipt_id"
     WHERE rl."purchase_order_line_id" IS NOT NULL
       AND r."status" = 'VALIDATED'
     GROUP BY rl."purchase_order_line_id"
  ) AS sum
 WHERE sum.line_id = pol."id";

-- A quantity ordered is a quantity: zero or a negative order is not an order.
ALTER TABLE "purchase_order_line"
  ADD CONSTRAINT "purchase_order_line_ordered_positive"
  CHECK ("quantity_ordered" > 0);

-- A delivery never takes pieces back out of an order.
ALTER TABLE "purchase_order_line"
  ADD CONSTRAINT "purchase_order_line_received_not_negative"
  CHECK ("quantity_received" >= 0);

-- R16, acceptance point 5. The route checks this first and returns a readable
-- 422; this constraint is what makes the rule hold for any other writer --
-- a script, a later screen, a bug -- and for two receipts racing on the same
-- line. The handler turns the check_violation into a 422 as well.
ALTER TABLE "purchase_order_line"
  ADD CONSTRAINT "purchase_order_line_not_over_received"
  CHECK ("quantity_received" <= "quantity_ordered");

-- Reading an order's open lines, and finding the open orders of a site.
CREATE INDEX "purchase_order_line_open_idx"
  ON "purchase_order_line" ("purchase_order_id")
  WHERE "quantity_received" < "quantity_ordered";
