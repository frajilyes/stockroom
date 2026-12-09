BEGIN;

DO $check$
DECLARE
  v_co      uuid;  v_co2    uuid;
  v_cat     uuid;  v_size   uuid;  v_color uuid;
  v_style   uuid;  v_sc     uuid;  v_sku   uuid;
  v_gdn     uuid;  v_store  uuid;  v_site2 uuid;
  v_sku2    uuid;  v_sc2    uuid;  v_style2 uuid;
  v_cat2    uuid;  v_size2  uuid;  v_color2 uuid;
  v_t0      timestamptz := date_trunc('milliseconds', now()) - interval '3 days';
  v_open    bigint; v_adj   bigint; v_ids bigint[];
  v_qte     numeric; v_n bigint; v_refus boolean;
BEGIN
  INSERT INTO company (id, code, name, city) VALUES (gen_random_uuid(), 'CHK', 'Check Apparel', 'Indore')
    RETURNING id INTO v_co;
  INSERT INTO site (id, company_id, code, name, kind)
    VALUES (gen_random_uuid(), v_co, 'GDN', 'Check Godown', 'GODOWN') RETURNING id INTO v_gdn;
  INSERT INTO site (id, company_id, code, name, kind)
    VALUES (gen_random_uuid(), v_co, 'S1', 'Check Store', 'STORE') RETURNING id INTO v_store;
  INSERT INTO category (id, company_id, code, name, segment)
    VALUES (gen_random_uuid(), v_co, 'KRT', 'Kurta', 'ETHNIC') RETURNING id INTO v_cat;
  INSERT INTO size (id, company_id, code, label, kind)
    VALUES (gen_random_uuid(), v_co, 'M', 'Medium', 'LETTER') RETURNING id INTO v_size;
  INSERT INTO color (id, company_id, code, name)
    VALUES (gen_random_uuid(), v_co, 'MAROON', 'Maroon') RETURNING id INTO v_color;
  INSERT INTO style (id, company_id, code, name, category_id, updated_at)
    VALUES (gen_random_uuid(), v_co, 'KRT-9999', 'Cotton Kurta Straight', v_cat, now())
    RETURNING id INTO v_style;
  INSERT INTO style_color (id, style_id, color_id, mrp)
    VALUES (gen_random_uuid(), v_style, v_color, 1299) RETURNING id INTO v_sc;
  INSERT INTO sku (id, company_id, style_color_id, size_id, code)
    VALUES (gen_random_uuid(), v_co, v_sc, v_size, 'KRT-9999-MAROON-M') RETURNING id INTO v_sku;

  v_open := record_stock_movement(v_sku, v_gdn, 'OPENING', 100, 'LOAD-CHK', NULL, NULL, v_t0);
  v_ids  := record_stock_transfer(v_sku, v_gdn, v_store, 30, 'TR-CHK', v_t0 + interval '1 day');
  v_adj  := record_stock_movement(v_sku, v_gdn, 'COUNT_ADJUSTMENT', -2, 'CNT-CHK',
                                  'DAMAGED', NULL, v_t0 + interval '2 days');

  SELECT count(*) INTO v_n FROM stock_movement WHERE sku_id = v_sku;
  IF v_n <> 4 THEN
    RAISE EXCEPTION 'FAIL 1: 4 entries expected, % found.', v_n;
  END IF;

  SELECT quantity INTO v_qte FROM stock_on_hand WHERE sku_id = v_sku AND site_id = v_gdn;
  IF v_qte <> 68 THEN
    RAISE EXCEPTION 'FAIL 2a: godown expected 68 (100 - 30 - 2), got %.', v_qte;
  END IF;
  SELECT quantity INTO v_qte FROM stock_on_hand WHERE sku_id = v_sku AND site_id = v_store;
  IF v_qte <> 30 THEN
    RAISE EXCEPTION 'FAIL 2b: store expected 30, got %.', v_qte;
  END IF;
  SELECT quantity INTO v_qte FROM stock_on_hand_by_sku WHERE sku_id = v_sku;
  IF v_qte <> 98 THEN
    RAISE EXCEPTION 'FAIL 2c: total expected 98, got %.', v_qte;
  END IF;

  PERFORM 1 FROM stock_on_hand_detail
    WHERE sku_id = v_sku AND site_code = 'GDN' AND style_code = 'KRT-9999'
      AND color_code = 'MAROON' AND size_code = 'M' AND mrp = 1299;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FAIL 2d: stock_on_hand_detail does not expose style/color/size/MRP.';
  END IF;

  v_refus := false;
  BEGIN UPDATE stock_movement SET quantity = 999 WHERE id = v_open;
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'FAIL 3: UPDATE accepted on stock_movement.'; END IF;

  v_refus := false;
  BEGIN DELETE FROM stock_movement WHERE id = v_open;
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'FAIL 4: DELETE accepted on stock_movement.'; END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_store, 'SOLD', -31, 'VTE-CHK');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 5a: taking 31 out of a stock of 30 was accepted.';
  END IF;
  PERFORM record_stock_movement(v_sku, v_store, 'SOLD', -30, 'VTE-CHK');
  IF stock_now(v_sku, v_store) <> 0 THEN
    RAISE EXCEPTION 'FAIL 5b: store stock expected 0, got %.', stock_now(v_sku, v_store);
  END IF;

  PERFORM reverse_stock_movement(v_adj, 'Damage entered by mistake');
  IF stock_now(v_sku, v_gdn) <> 70 THEN
    RAISE EXCEPTION 'FAIL 6a: godown after correction expected 70, got %.', stock_now(v_sku, v_gdn);
  END IF;
  v_refus := false;
  BEGIN PERFORM reverse_stock_movement(v_adj);
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'FAIL 6b: double reversal accepted.'; END IF;

  v_refus := false;
  BEGIN PERFORM reverse_stock_movement(v_ids[2]);
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 6c: reversal taking stock below zero accepted.';
  END IF;

  IF stock_at(v_sku, v_gdn, v_t0) <> 100 THEN
    RAISE EXCEPTION 'FAIL 7a: stock on day 0 expected 100, got %.', stock_at(v_sku, v_gdn, v_t0);
  END IF;
  IF stock_at(v_sku, v_gdn, v_t0 + interval '1 day') <> 70 THEN
    RAISE EXCEPTION 'FAIL 7b: stock on day 1 expected 70, got %.',
      stock_at(v_sku, v_gdn, v_t0 + interval '1 day');
  END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_gdn, 'RECEIPT', -5, 'GRN-CHK');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'FAIL 8a: negative receipt accepted.'; END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_gdn, 'SOLD', 3, 'VTE-CHK-2');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'FAIL 8b: positive sale accepted.'; END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_gdn, 'COUNT_ADJUSTMENT', 0, 'CNT-CHK-2', 'MISCOUNT');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'FAIL 9: zero-quantity movement accepted.'; END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_transfer(v_sku, v_gdn, v_gdn, 5, 'TR-CHK-2');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'FAIL 10: transfer to the same site accepted.'; END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_gdn, 'CORRECTION', 5, 'X-CHK');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 11: CORRECTION written outside reverse_stock_movement().';
  END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_gdn, 'COUNT_ADJUSTMENT', -1, 'CNT-CHK-3', 'OTHER');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'FAIL 12a: reason OTHER accepted without a note.'; END IF;
  PERFORM record_stock_movement(v_sku, v_gdn, 'COUNT_ADJUSTMENT', -1, 'CNT-CHK-4',
                                'OTHER', 'Piece taken for a window display');

  INSERT INTO company (id, code, name) VALUES (gen_random_uuid(), 'CHK2', 'Other Apparel')
    RETURNING id INTO v_co2;
  INSERT INTO site (id, company_id, code, name, kind)
    VALUES (gen_random_uuid(), v_co2, 'S1', 'Other Store', 'STORE') RETURNING id INTO v_site2;
  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_site2, 'OPENING', 5, 'LOAD-CHK-2');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 13: entry accepted between one company''s SKU and another company''s site.';
  END IF;

  v_refus := false;
  BEGIN
    INSERT INTO sku (id, company_id, style_color_id, size_id, code)
      VALUES (gen_random_uuid(), v_co, v_sc, v_size, 'KRT-9999-DOUBLON');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'FAIL 14: duplicate style-color + size accepted.'; END IF;

  RAISE NOTICE 'Kashvi ledger: 14 checks passed.';
END $check$;

ROLLBACK;
