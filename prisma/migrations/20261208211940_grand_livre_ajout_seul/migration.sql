ALTER TABLE "stock_movement"
  ADD CONSTRAINT "stock_movement_quantity_non_nulle" CHECK (quantity <> 0);

ALTER TABLE "stock_movement"
  ADD CONSTRAINT "stock_movement_signe_coherent" CHECK (
    (kind = 'OPENING'          AND quantity > 0) OR
    (kind = 'RECEIPT'          AND quantity > 0) OR
    (kind = 'TRANSFER_IN'      AND quantity > 0) OR
    (kind = 'TRANSFER_OUT'     AND quantity < 0) OR
    (kind = 'SOLD'             AND quantity < 0) OR
    (kind IN ('COUNT_ADJUSTMENT', 'CORRECTION'))
  );

ALTER TABLE "stock_movement"
  ADD CONSTRAINT "stock_movement_correction_referencee" CHECK (
    (kind = 'CORRECTION' AND reverses_id IS NOT NULL) OR
    (kind <> 'CORRECTION' AND reverses_id IS NULL)
  );

ALTER TABLE "stock_movement"
  ADD CONSTRAINT "stock_movement_motif_autre_note" CHECK (
    reason IS DISTINCT FROM 'OTHER' OR note IS NOT NULL
  );

CREATE OR REPLACE FUNCTION stock_movement_refuse_modification()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION
    'stock_movement est un journal en ajout seul : % refuse sur la ligne %.',
    TG_OP, OLD.id
    USING
      ERRCODE = 'restrict_violation',
      HINT    = 'Pour annuler ce mouvement, appeler reverse_stock_movement(' || OLD.id || ').';
END $$;

CREATE OR REPLACE FUNCTION stock_movement_refuse_truncate()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_movement est un journal en ajout seul : TRUNCATE refuse.'
    USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER stock_movement_ajout_seul
  BEFORE UPDATE OR DELETE ON "stock_movement"
  FOR EACH ROW EXECUTE FUNCTION stock_movement_refuse_modification();

CREATE TRIGGER stock_movement_ajout_seul_truncate
  BEFORE TRUNCATE ON "stock_movement"
  FOR EACH STATEMENT EXECUTE FUNCTION stock_movement_refuse_truncate();

REVOKE UPDATE, DELETE, TRUNCATE ON "stock_movement" FROM PUBLIC;

CREATE VIEW "stock_on_hand" AS
  SELECT
    company_id,
    sku_id,
    site_id,
    SUM(quantity)    AS quantity,
    COUNT(*)         AS movement_count,
    MAX(occurred_at) AS last_movement_at
  FROM "stock_movement"
  GROUP BY company_id, sku_id, site_id;

CREATE VIEW "stock_on_hand_by_sku" AS
  SELECT
    company_id,
    sku_id,
    SUM(quantity)    AS quantity,
    COUNT(*)         AS movement_count,
    MAX(occurred_at) AS last_movement_at
  FROM "stock_movement"
  GROUP BY company_id, sku_id;

CREATE VIEW "stock_on_hand_detail" AS
  SELECT
    k.id            AS sku_id,
    k.company_id,
    k.code          AS sku_code,
    st.id           AS style_id,
    st.code         AS style_code,
    st.name         AS style_name,
    cat.code        AS category_code,
    cat.name        AS category_name,
    cat.segment,
    cat.ageing_days,
    sea.code        AS season_code,
    sup.name        AS supplier_name,
    col.id          AS color_id,
    col.code        AS color_code,
    col.name        AS color_name,
    sc.mrp,
    sc.first_receipt_at,
    sz.id           AS size_id,
    sz.code         AS size_code,
    sz.kind         AS size_kind,
    sz.sort_order   AS size_sort_order,
    s.id            AS site_id,
    s.code          AS site_code,
    s.name          AS site_name,
    s.kind          AS site_kind,
    h.quantity,
    h.movement_count,
    h.last_movement_at
  FROM "stock_on_hand" h
  JOIN "sku"         k   ON k.id  = h.sku_id
  JOIN "style_color" sc  ON sc.id = k.style_color_id
  JOIN "style"       st  ON st.id = sc.style_id
  JOIN "color"       col ON col.id = sc.color_id
  JOIN "size"        sz  ON sz.id = k.size_id
  JOIN "category"    cat ON cat.id = st.category_id
  LEFT JOIN "season"   sea ON sea.id = st.season_id
  LEFT JOIN "supplier" sup ON sup.id = st.supplier_id
  JOIN "site"        s   ON s.id  = h.site_id;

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
  v_company uuid;
  v_site_company uuid;
  v_id      bigint;
  v_solde   numeric;
BEGIN
  IF p_kind = 'CORRECTION' THEN
    RAISE EXCEPTION 'Une correction s''enregistre via reverse_stock_movement().'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT company_id INTO v_company FROM "sku" WHERE id = p_sku_id;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'SKU % introuvable.', p_sku_id USING ERRCODE = 'no_data_found';
  END IF;

  SELECT company_id INTO v_site_company FROM "site" WHERE id = p_site_id;
  IF v_site_company IS NULL THEN
    RAISE EXCEPTION 'Site % introuvable.', p_site_id USING ERRCODE = 'no_data_found';
  END IF;

  IF v_company <> v_site_company THEN
    RAISE EXCEPTION 'SKU et site appartiennent a deux entreprises differentes.'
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

  SELECT COALESCE(SUM(quantity), 0) INTO v_solde
  FROM "stock_movement" WHERE sku_id = p_sku_id AND site_id = p_site_id;

  IF v_solde < 0 THEN
    RAISE EXCEPTION
      'Stock negatif refuse : ce mouvement de % porterait le stock du SKU a % sur ce site.',
      p_quantity, v_solde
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
    RAISE EXCEPTION 'La quantite transferee doit etre positive (recue : %).', p_quantity
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF p_from_site_id = p_to_site_id THEN
    RAISE EXCEPTION 'Origine et destination identiques.'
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
  v_source "stock_movement";
  v_id     bigint;
  v_solde  numeric;
BEGIN
  SELECT * INTO v_source FROM "stock_movement" WHERE id = p_movement_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mouvement % introuvable.', p_movement_id USING ERRCODE = 'no_data_found';
  END IF;

  IF v_source.kind = 'CORRECTION' THEN
    RAISE EXCEPTION 'Le mouvement % est deja une correction.', p_movement_id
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
    COALESCE(p_note, 'Annulation du mouvement ' || v_source.id), p_recorded_by_id
  )
  RETURNING id INTO v_id;

  SELECT COALESCE(SUM(quantity), 0) INTO v_solde
  FROM "stock_movement" WHERE sku_id = v_source.sku_id AND site_id = v_source.site_id;

  IF v_solde < 0 THEN
    RAISE EXCEPTION
      'Annulation refusee : elle porterait le stock de ce SKU a % sur ce site.', v_solde
      USING
        ERRCODE = 'check_violation',
        HINT    = 'Les pieces sont deja sorties : passer par un ajustement de comptage.';
  END IF;

  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION stock_now(p_sku_id uuid, p_site_id uuid)
RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT COALESCE(SUM(quantity), 0)
  FROM "stock_movement" WHERE sku_id = p_sku_id AND site_id = p_site_id;
$$;

CREATE OR REPLACE FUNCTION stock_at(p_sku_id uuid, p_site_id uuid, p_at timestamptz)
RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT COALESCE(SUM(quantity), 0)
  FROM "stock_movement"
  WHERE sku_id = p_sku_id AND site_id = p_site_id AND occurred_at <= p_at;
$$;

COMMENT ON TABLE "stock_movement" IS
  'Grand livre de stock en ajout seul (BRD R9, R10). Une ligne = un delta horodate portant le SKU et le site concernes. UPDATE/DELETE/TRUNCATE refuses ; corriger via reverse_stock_movement().';
COMMENT ON VIEW "stock_on_hand" IS
  'Stock physique calcule par somme des mouvements. Ne retire pas les reserves (R32) : ce n''est pas le stock disponible a la vente.';
