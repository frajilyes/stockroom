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
  v_sup     uuid;  v_po     uuid;  v_pol   uuid;  v_po2 uuid;
  v_tr      uuid;  v_tr2    uuid;  v_trl   uuid;
  v_cnt     uuid;  v_cnt2   uuid;  v_cnt3  uuid;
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

  -- 15 to 17: purchase order lines (R15, R16, acceptance 5).
  -- The route refuses an over-receipt with a readable 422; these two checks are
  -- on the constraint behind it, which holds for any other writer.
  INSERT INTO supplier (id, company_id, code, name)
    VALUES (gen_random_uuid(), v_co, 'MALWA', 'Malwa Mills') RETURNING id INTO v_sup;
  INSERT INTO purchase_order (id, company_id, reference, supplier_id, site_id, status)
    VALUES (gen_random_uuid(), v_co, 'PO-CHK-1', v_sup, v_gdn, 'SENT') RETURNING id INTO v_po;
  INSERT INTO purchase_order_line (id, purchase_order_id, sku_id, quantity_ordered)
    VALUES (gen_random_uuid(), v_po, v_sku, 5) RETURNING id INTO v_pol;

  -- R15: a part delivery is normal. 3 of the 5 leaves 2 open.
  UPDATE purchase_order_line SET quantity_received = quantity_received + 3 WHERE id = v_pol;
  SELECT quantity_ordered - quantity_received INTO v_qte
    FROM purchase_order_line WHERE id = v_pol;
  IF v_qte <> 2 THEN
    RAISE EXCEPTION 'FAIL 15: 3 received of 5 ordered leaves % open instead of 2.', v_qte;
  END IF;

  -- R16: the total received never passes the quantity ordered.
  v_refus := false;
  BEGIN
    UPDATE purchase_order_line SET quantity_received = quantity_received + 3 WHERE id = v_pol;
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 16: received total accepted above the quantity ordered.';
  END IF;

  INSERT INTO purchase_order (id, company_id, reference, supplier_id, site_id, status)
    VALUES (gen_random_uuid(), v_co, 'PO-CHK-2', v_sup, v_gdn, 'SENT') RETURNING id INTO v_po2;
  v_refus := false;
  BEGIN
    INSERT INTO purchase_order_line (id, purchase_order_id, sku_id, quantity_ordered)
      VALUES (gen_random_uuid(), v_po2, v_sku, 0);
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'FAIL 17: an order line for 0 pieces accepted.'; END IF;

  v_refus := false;
  BEGIN
    INSERT INTO transfer (id, company_id, reference, from_site_id, to_site_id, status)
      VALUES (gen_random_uuid(), v_co, 'TR-CHK-3', v_gdn, v_gdn, 'DRAFT');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 18: transfer accepted from a site to itself.';
  END IF;

  v_refus := false;
  BEGIN
    INSERT INTO transfer (id, company_id, reference, from_site_id, to_site_id, status)
      VALUES (gen_random_uuid(), v_co, 'TR-CHK-4', v_gdn, v_store, 'DISPATCHED');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 19: dispatched transfer accepted without a dispatch date.';
  END IF;

  INSERT INTO transfer (id, company_id, reference, from_site_id, to_site_id,
                        status, dispatched_at)
    VALUES (gen_random_uuid(), v_co, 'TR-CHK-5', v_gdn, v_store, 'DISPATCHED', now())
    RETURNING id INTO v_tr;
  INSERT INTO transfer_line (id, transfer_id, sku_id, quantity_sent)
    VALUES (gen_random_uuid(), v_tr, v_sku, 5) RETURNING id INTO v_trl;

  v_refus := false;
  BEGIN
    UPDATE transfer_line SET quantity_received = 6 WHERE id = v_trl;
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 20: transfer line accepted with more received than sent.';
  END IF;

  INSERT INTO transfer (id, company_id, reference, from_site_id, to_site_id, status)
    VALUES (gen_random_uuid(), v_co, 'TR-CHK-6', v_gdn, v_store, 'DRAFT')
    RETURNING id INTO v_tr2;
  v_refus := false;
  BEGIN
    INSERT INTO transfer_line (id, transfer_id, sku_id, quantity_sent)
      VALUES (gen_random_uuid(), v_tr2, v_sku, 0);
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 21: transfer line accepted for 0 pieces.';
  END IF;

  v_refus := false;
  BEGIN
    UPDATE transfer SET status = 'RECEIVED' WHERE id = v_tr;
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 22: transfer received without a receipt date.';
  END IF;

  INSERT INTO stock_count (id, company_id, reference, site_id, status)
    VALUES (gen_random_uuid(), v_co, 'CNT-CHK-1', v_store, 'PENDING') RETURNING id INTO v_cnt;
  INSERT INTO stock_count_line (id, stock_count_id, sku_id, counted_quantity, system_quantity)
    VALUES (gen_random_uuid(), v_cnt, v_sku, 31, 30);

  v_refus := false;
  BEGIN
    PERFORM record_stock_movement(v_sku, v_store, 'COUNT_ADJUSTMENT', 1, 'CNT-CHK-1', 'FOUND');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 23: adjustment accepted for a count still pending approval.';
  END IF;

  v_refus := false;
  BEGIN
    UPDATE stock_count SET status = 'APPROVED' WHERE id = v_cnt;
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 24: count approved without an approval date.';
  END IF;

  v_qte := stock_now(v_sku, v_store);
  UPDATE stock_count SET status = 'APPROVED', approved_at = now() WHERE id = v_cnt;
  PERFORM record_stock_movement(v_sku, v_store, 'COUNT_ADJUSTMENT', 1, 'CNT-CHK-1', 'FOUND');
  IF stock_now(v_sku, v_store) <> v_qte + 1 THEN
    RAISE EXCEPTION 'FAIL 25: the approved count did not reach the stock (expected %, got %).',
      v_qte + 1, stock_now(v_sku, v_store);
  END IF;

  INSERT INTO stock_count (id, company_id, reference, site_id, status)
    VALUES (gen_random_uuid(), v_co, 'CNT-CHK-2', v_store, 'MATCHED') RETURNING id INTO v_cnt2;
  INSERT INTO stock_count_line (id, stock_count_id, sku_id, counted_quantity, system_quantity)
    VALUES (gen_random_uuid(), v_cnt2, v_sku, 30, 30);

  v_refus := false;
  BEGIN
    PERFORM record_stock_movement(v_sku, v_store, 'COUNT_ADJUSTMENT', 1, 'CNT-CHK-2', 'FOUND');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 26: adjustment accepted against a count with no difference.';
  END IF;

  INSERT INTO stock_count (id, company_id, reference, site_id, status)
    VALUES (gen_random_uuid(), v_co, 'CNT-CHK-3', v_store, 'PENDING') RETURNING id INTO v_cnt3;
  v_refus := false;
  BEGIN
    INSERT INTO stock_count_line (id, stock_count_id, sku_id, counted_quantity, system_quantity)
      VALUES (gen_random_uuid(), v_cnt3, v_sku, -1, 30);
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'FAIL 27: count line accepted with a negative counted quantity.';
  END IF;

  RAISE NOTICE 'Kashvi ledger: 27 checks passed.';
END $check$;

ROLLBACK;
