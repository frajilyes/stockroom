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
    RAISE EXCEPTION 'ECHEC 1 : 4 ecritures attendues, % trouvees.', v_n;
  END IF;

  SELECT quantity INTO v_qte FROM stock_on_hand WHERE sku_id = v_sku AND site_id = v_gdn;
  IF v_qte <> 68 THEN
    RAISE EXCEPTION 'ECHEC 2a : entrepot attendu 68 (100 - 30 - 2), obtenu %.', v_qte;
  END IF;
  SELECT quantity INTO v_qte FROM stock_on_hand WHERE sku_id = v_sku AND site_id = v_store;
  IF v_qte <> 30 THEN
    RAISE EXCEPTION 'ECHEC 2b : magasin attendu 30, obtenu %.', v_qte;
  END IF;
  SELECT quantity INTO v_qte FROM stock_on_hand_by_sku WHERE sku_id = v_sku;
  IF v_qte <> 98 THEN
    RAISE EXCEPTION 'ECHEC 2c : total attendu 98, obtenu %.', v_qte;
  END IF;

  PERFORM 1 FROM stock_on_hand_detail
    WHERE sku_id = v_sku AND site_code = 'GDN' AND style_code = 'KRT-9999'
      AND color_code = 'MAROON' AND size_code = 'M' AND mrp = 1299;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ECHEC 2d : stock_on_hand_detail n''expose pas style/couleur/taille/MRP.';
  END IF;

  v_refus := false;
  BEGIN UPDATE stock_movement SET quantity = 999 WHERE id = v_open;
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'ECHEC 3 : UPDATE accepte sur stock_movement.'; END IF;

  v_refus := false;
  BEGIN DELETE FROM stock_movement WHERE id = v_open;
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'ECHEC 4 : DELETE accepte sur stock_movement.'; END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_store, 'SOLD', -31, 'VTE-CHK');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'ECHEC 5a : une sortie de 31 sur un stock de 30 a ete acceptee.';
  END IF;
  PERFORM record_stock_movement(v_sku, v_store, 'SOLD', -30, 'VTE-CHK');
  IF stock_now(v_sku, v_store) <> 0 THEN
    RAISE EXCEPTION 'ECHEC 5b : stock magasin attendu 0, obtenu %.', stock_now(v_sku, v_store);
  END IF;

  PERFORM reverse_stock_movement(v_adj, 'Casse saisie par erreur');
  IF stock_now(v_sku, v_gdn) <> 70 THEN
    RAISE EXCEPTION 'ECHEC 6a : entrepot apres correction attendu 70, obtenu %.', stock_now(v_sku, v_gdn);
  END IF;
  v_refus := false;
  BEGIN PERFORM reverse_stock_movement(v_adj);
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'ECHEC 6b : double annulation acceptee.'; END IF;

  v_refus := false;
  BEGIN PERFORM reverse_stock_movement(v_ids[2]);
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'ECHEC 6c : annulation portant le stock sous zero acceptee.';
  END IF;

  IF stock_at(v_sku, v_gdn, v_t0) <> 100 THEN
    RAISE EXCEPTION 'ECHEC 7a : stock au jour 0 attendu 100, obtenu %.', stock_at(v_sku, v_gdn, v_t0);
  END IF;
  IF stock_at(v_sku, v_gdn, v_t0 + interval '1 day') <> 70 THEN
    RAISE EXCEPTION 'ECHEC 7b : stock au jour 1 attendu 70, obtenu %.',
      stock_at(v_sku, v_gdn, v_t0 + interval '1 day');
  END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_gdn, 'RECEIPT', -5, 'GRN-CHK');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'ECHEC 8a : reception negative acceptee.'; END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_gdn, 'SOLD', 3, 'VTE-CHK-2');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'ECHEC 8b : vente positive acceptee.'; END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_gdn, 'COUNT_ADJUSTMENT', 0, 'CNT-CHK-2', 'MISCOUNT');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'ECHEC 9 : mouvement de quantite 0 accepte.'; END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_transfer(v_sku, v_gdn, v_gdn, 5, 'TR-CHK-2');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'ECHEC 10 : transfert vers le meme site accepte.'; END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_gdn, 'CORRECTION', 5, 'X-CHK');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'ECHEC 11 : CORRECTION ecrite hors reverse_stock_movement().';
  END IF;

  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_gdn, 'COUNT_ADJUSTMENT', -1, 'CNT-CHK-3', 'OTHER');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'ECHEC 12a : motif OTHER accepte sans note.'; END IF;
  PERFORM record_stock_movement(v_sku, v_gdn, 'COUNT_ADJUSTMENT', -1, 'CNT-CHK-4',
                                'OTHER', 'Piece prelevee pour une vitrine');

  INSERT INTO company (id, code, name) VALUES (gen_random_uuid(), 'CHK2', 'Autre Apparel')
    RETURNING id INTO v_co2;
  INSERT INTO site (id, company_id, code, name, kind)
    VALUES (gen_random_uuid(), v_co2, 'S1', 'Autre Store', 'STORE') RETURNING id INTO v_site2;
  v_refus := false;
  BEGIN PERFORM record_stock_movement(v_sku, v_site2, 'OPENING', 5, 'LOAD-CHK-2');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN
    RAISE EXCEPTION 'ECHEC 13 : ecriture acceptee entre le SKU d''une entreprise et le site d''une autre.';
  END IF;

  v_refus := false;
  BEGIN
    INSERT INTO sku (id, company_id, style_color_id, size_id, code)
      VALUES (gen_random_uuid(), v_co, v_sc, v_size, 'KRT-9999-DOUBLON');
  EXCEPTION WHEN others THEN v_refus := true; END;
  IF NOT v_refus THEN RAISE EXCEPTION 'ECHEC 14 : doublon style-couleur + taille accepte.'; END IF;

  RAISE NOTICE 'Grand livre Kashvi : 14 verifications passees.';
END $check$;

ROLLBACK;
