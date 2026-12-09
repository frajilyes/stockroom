ALTER TABLE "stock_movement"
  RENAME CONSTRAINT "stock_movement_quantity_non_nulle" TO "stock_movement_quantity_non_zero";
ALTER TABLE "stock_movement"
  RENAME CONSTRAINT "stock_movement_signe_coherent" TO "stock_movement_sign_matches_kind";
ALTER TABLE "stock_movement"
  RENAME CONSTRAINT "stock_movement_correction_referencee" TO "stock_movement_correction_has_source";
ALTER TABLE "stock_movement"
  RENAME CONSTRAINT "stock_movement_motif_autre_note" TO "stock_movement_other_reason_needs_note";

ALTER TRIGGER "stock_movement_ajout_seul" ON "stock_movement"
  RENAME TO "stock_movement_append_only";
ALTER TRIGGER "stock_movement_ajout_seul_truncate" ON "stock_movement"
  RENAME TO "stock_movement_append_only_truncate";

ALTER FUNCTION stock_movement_refuse_modification() RENAME TO stock_movement_block_modification;
ALTER FUNCTION stock_movement_refuse_truncate() RENAME TO stock_movement_block_truncate;

CREATE OR REPLACE FUNCTION stock_movement_block_modification()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION
    'stock_movement is an append-only ledger: % refused on row %.',
    TG_OP, OLD.id
    USING
      ERRCODE = 'restrict_violation',
      HINT    = 'To cancel this movement, call reverse_stock_movement(' || OLD.id || ').';
END $$;

CREATE OR REPLACE FUNCTION stock_movement_block_truncate()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_movement is an append-only ledger: TRUNCATE refused.'
    USING ERRCODE = 'restrict_violation';
END $$;

CREATE OR REPLACE FUNCTION record_stock_movement(
  p_sku_id         uuid,
  p_site_id        uuid,
  p_kind           movement_kind,
  p_quantity       numeric,
  p_document_ref   text              DEFAULT NULL,
  p_reason         adjustment_reason DEFAULT NULL,
  p_note           text              DEFAULT NULL,
  p_occurred_at    timestamptz       DEFAULT now(),
  p_recorded_by_id uuid              DEFAULT NULL
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  v_company      uuid;
  v_site_company uuid;
  v_id           bigint;
  v_balance      numeric;
BEGIN
  IF p_kind = 'CORRECTION' THEN
    RAISE EXCEPTION 'A correction is recorded through reverse_stock_movement().'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT company_id INTO v_company FROM "sku" WHERE id = p_sku_id;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'SKU % not found.', p_sku_id USING ERRCODE = 'no_data_found';
  END IF;

  SELECT company_id INTO v_site_company FROM "site" WHERE id = p_site_id;
  IF v_site_company IS NULL THEN
    RAISE EXCEPTION 'Site % not found.', p_site_id USING ERRCODE = 'no_data_found';
  END IF;

  IF v_company <> v_site_company THEN
    RAISE EXCEPTION 'SKU and site belong to two different companies.'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_sku_id::text || ':' || p_site_id::text, 0));

  INSERT INTO "stock_movement" (
    company_id, occurred_at, sku_id, site_id, kind, quantity,
    reason, document_ref, note, recorded_by_id
  ) VALUES (
    v_company, p_occurred_at, p_sku_id, p_site_id, p_kind, p_quantity,
    p_reason, p_document_ref, p_note, p_recorded_by_id
  )
  RETURNING id INTO v_id;

  SELECT COALESCE(SUM(quantity), 0) INTO v_balance
  FROM "stock_movement" WHERE sku_id = p_sku_id AND site_id = p_site_id;

  IF v_balance < 0 THEN
    RAISE EXCEPTION
      'Negative stock refused: this movement of % would bring the SKU stock to % on this site.',
      p_quantity, v_balance
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION record_stock_transfer(
  p_sku_id         uuid,
  p_from_site_id   uuid,
  p_to_site_id     uuid,
  p_quantity       numeric,
  p_document_ref   text        DEFAULT NULL,
  p_occurred_at    timestamptz DEFAULT now(),
  p_recorded_by_id uuid        DEFAULT NULL
) RETURNS bigint[] LANGUAGE plpgsql AS $$
DECLARE
  v_out bigint;
  v_in  bigint;
BEGIN
  IF p_quantity <= 0 THEN
    RAISE EXCEPTION 'The transferred quantity must be positive (got %).', p_quantity
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF p_from_site_id = p_to_site_id THEN
    RAISE EXCEPTION 'Origin and destination are the same.'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  v_out := record_stock_movement(p_sku_id, p_from_site_id, 'TRANSFER_OUT', -p_quantity,
                                 p_document_ref, NULL, NULL, p_occurred_at, p_recorded_by_id);
  v_in  := record_stock_movement(p_sku_id, p_to_site_id, 'TRANSFER_IN', p_quantity,
                                 p_document_ref, NULL, NULL, p_occurred_at, p_recorded_by_id);

  RETURN ARRAY[v_out, v_in];
END $$;

CREATE OR REPLACE FUNCTION reverse_stock_movement(
  p_movement_id    bigint,
  p_note           text DEFAULT NULL,
  p_recorded_by_id uuid DEFAULT NULL
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  v_source  "stock_movement";
  v_id      bigint;
  v_balance numeric;
BEGIN
  SELECT * INTO v_source FROM "stock_movement" WHERE id = p_movement_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Movement % not found.', p_movement_id USING ERRCODE = 'no_data_found';
  END IF;

  IF v_source.kind = 'CORRECTION' THEN
    RAISE EXCEPTION 'Movement % is already a correction.', p_movement_id
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(v_source.sku_id::text || ':' || v_source.site_id::text, 0));

  INSERT INTO "stock_movement" (
    company_id, sku_id, site_id, kind, quantity, reason, document_ref,
    reverses_id, note, recorded_by_id
  ) VALUES (
    v_source.company_id, v_source.sku_id, v_source.site_id, 'CORRECTION',
    -v_source.quantity, v_source.reason, v_source.document_ref, v_source.id,
    COALESCE(p_note, 'Reversal of movement ' || v_source.id), p_recorded_by_id
  )
  RETURNING id INTO v_id;

  SELECT COALESCE(SUM(quantity), 0) INTO v_balance
  FROM "stock_movement" WHERE sku_id = v_source.sku_id AND site_id = v_source.site_id;

  IF v_balance < 0 THEN
    RAISE EXCEPTION
      'Reversal refused: it would bring this SKU stock to % on this site.', v_balance
      USING
        ERRCODE = 'check_violation',
        HINT    = 'The pieces are already gone: use a count adjustment instead.';
  END IF;

  RETURN v_id;
END $$;

COMMENT ON TABLE "stock_movement" IS
  'Append-only stock ledger (BRD R9, R10). One row = one timestamped delta for a SKU and a site. UPDATE/DELETE/TRUNCATE are refused; correct through reverse_stock_movement().';
COMMENT ON VIEW "stock_on_hand" IS
  'Physical stock computed as the sum of movements. It does not subtract holds (R32): this is not the stock available for sale.';
