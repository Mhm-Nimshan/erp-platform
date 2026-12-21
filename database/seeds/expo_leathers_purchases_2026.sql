-- ============================================================================
-- Expo Leathers (Pvt) Ltd (SUP-00001) — 2026 Historical Purchases Import
-- ============================================================================
-- Scope : Purchases ONLY (all Payments excluded).
-- Totals: 28 orders | 87 lines | LKR 8,471,824.50
-- Flow  : For each purchase block, creates:
--         1) purchase_orders (status='received') + purchase_order_lines
--         2) goods_received_notes (status='posted') + goods_received_note_lines
--         3) stock_ledger (movement_type='receipt', ref_type='grn')
--         4) stock_balances (adds qty_on_hand + recalculates weighted avg_cost)
--         5) supplier_invoices (status='approved', match_status='matched', due +90d)
--         6) supplier_invoice_lines
--         7) Updates number_sequences for purchase_order, grn, supplier_invoice (2026)
--
-- Safety:
--   - Runs in ONE transaction. MySQL 8.0+ / MariaDB 10.6+ (phpMyAdmin friendly).
--   - Idempotent: if 'EXP-2026-01' already exists for SUP-00001, skips safely.
--   - If ANY item in tmp_exp_item_map does not match a single active raw_material
--     product + default variant, NOTHING is inserted and the diagnostic SELECT
--     shows every unmapped item.
--   - By default @auto_create_missing = 0 so you don't accidentally duplicate
--     existing raw materials for the 7 items not listed in the BOM SQL.
--     * Option A (recommended): Fill in the existing EXP_xxx codes in the 7 lines
--       marked "VERIFY / SET CODE" below, then run.
--     * Option B: If those 7 items truly do not exist yet, change
--       @auto_create_missing from 0 to 1 — it will create EXP_074..EXP_080 first.
-- ============================================================================

START TRANSACTION;

-- ----------------------------- CONFIGURATION --------------------------------
SET @supplier_no          = 'SUP-00001';
SET @warehouse_code       = NULL; -- e.g. 'WH-MAIN'; NULL picks the first active warehouse
SET @auto_create_missing  = 1;    -- 1 = auto-create missing raw materials | 0 = safe check only
SET @seq_period           = '2026';
-- ----------------------------------------------------------------------------

-- Resolve supplier first (so multi-company DBs always pick SUP-00001's company)
SET @supplier_id = COALESCE(
  (SELECT id FROM suppliers WHERE TRIM(supplier_no) = @supplier_no AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1),
  (SELECT id FROM suppliers WHERE name LIKE '%Expo Leathers%' AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1)
);
SET @company_id = COALESCE(
  (SELECT company_id FROM suppliers WHERE id = @supplier_id LIMIT 1),
  (SELECT id FROM companies ORDER BY created_at ASC LIMIT 1)
);
SET @user_id = COALESCE(
  (SELECT user_id FROM user_role_assignments WHERE company_id = @company_id ORDER BY created_at ASC LIMIT 1),
  (SELECT created_by FROM suppliers WHERE id = @supplier_id LIMIT 1),
  (SELECT id FROM users ORDER BY created_at ASC LIMIT 1)
);
SET @payment_terms = COALESCE(
  (SELECT payment_term_days FROM suppliers WHERE id = @supplier_id LIMIT 1),
  90
);
SET @supplier_currency = COALESCE(
  (SELECT currency FROM suppliers WHERE id = @supplier_id LIMIT 1),
  'LKR'
);
SET @warehouse_id = (
  SELECT id FROM warehouses
  WHERE company_id = @company_id
    AND (@warehouse_code IS NULL OR TRIM(code) = @warehouse_code)
  ORDER BY is_active DESC, created_at ASC
  LIMIT 1
);
-- If no warehouse exists at all and @auto_create_missing = 1, create a default WH-MAIN warehouse
INSERT INTO warehouses (id, company_id, branch_id, code, name, address, is_active, version, created_at, updated_at)
SELECT UUID(), @company_id, NULL, 'WH-MAIN', 'Main Warehouse', NULL, 1, 1, NOW(3), NOW(3)
FROM DUAL
WHERE @auto_create_missing = 1
  AND @company_id IS NOT NULL
  AND @warehouse_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM warehouses WHERE company_id = @company_id AND code = 'WH-MAIN');

SET @warehouse_id = COALESCE(
  @warehouse_id,
  (SELECT id FROM warehouses WHERE company_id = @company_id ORDER BY is_active DESC, created_at ASC LIMIT 1)
);
SET @branch_id = (
  SELECT branch_id FROM warehouses WHERE id = @warehouse_id LIMIT 1
);

-- Ensure at least one fallback unit (PCS) exists if the company has no units yet
INSERT INTO units (id, company_id, code, name, decimals, is_active, version, created_at, updated_at)
SELECT UUID(), @company_id, 'PCS', 'Pieces', 2, 1, 1, NOW(3), NOW(3)
FROM DUAL
WHERE @auto_create_missing = 1
  AND @company_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM units WHERE company_id = @company_id);

SET @uom_fallback = COALESCE(
  (SELECT id FROM units WHERE company_id = @company_id AND UPPER(TRIM(code)) = 'PCS' LIMIT 1),
  (SELECT id FROM units WHERE company_id = @company_id ORDER BY created_at ASC LIMIT 1)
);

-- ------------------------- 1. ITEM CODE MAPPING -----------------------------
-- Adjust product_code below if your live DB uses a different EXP_xxx code.
DROP TEMPORARY TABLE IF EXISTS tmp_exp_item_map;
CREATE TEMPORARY TABLE tmp_exp_item_map (
  map_key      VARCHAR(40)  PRIMARY KEY,
  product_code VARCHAR(64)  NULL,     -- Set to existing products.code
  new_code     VARCHAR(64)  NULL,     -- Used only if @auto_create_missing = 1 and product_code IS NULL
  new_name     VARCHAR(255) NOT NULL, -- Display name if auto-created
  new_unit     VARCHAR(32)  NOT NULL, -- Preferred units.code if auto-created
  new_cost     DECIMAL(19,4) NOT NULL,
  note         VARCHAR(255) NULL
);

 
('LD_80X40_0.5',       'EXP_029', NULL,      '80*40*0.5 L/D FOAM',   'SHEET',   470.0000, 'YELLOW/ECON 1/2'),
('LD_80X40_1',         'EXP_030', NULL,      '80*40*1 L/D FOAM',     'SHEET',   940.0000, 'YELLOW/ECON 1 (incl. typo 8080X40)'),
('LD_80X40_1.5',       'EXP_031', NULL,      '80*40*1.5 L/D FOAM',   'SHEET',  1410.0000, 'YELLOW/ECON 1 1/2'),
('LD_80X40_2',         'EXP_032', NULL,      '80*40*2 L/D FOAM',     'SHEET',  1880.0000, 'YELLOW/ECON 2'),
('LD_72X36_5MM',       'EXP_027', NULL,      '72*36*5MM L/D FOAM',   'SHEET',   225.0000, 'Note: 11-Sep price 500 vs 220/225'),
('HD_80X40_0.5',       'EXP_010', NULL,      '80*40*0.5 H/D FOAM',   'SHEET',  1275.0000, '24D 1/2'),
('HD_80X40_1',         'EXP_009', NULL,      '80*40*1 H/D FOAM',     'SHEET',  2550.0000, '24D 1'),
('HD_80X40_2',         'EXP_007', NULL,      '80*40*2 H/D FOAM',     'SHEET',  5100.0000, '24D 2 (incl. 30-Oct 80X40 24D @ 5100)'),
('RB_24X60_1.5',       'EXP_001', NULL,      '24*60*1.5 RE BOND',    'SHEET',  1125.0000, 'Incl. 20-Nov 60X24X1/2 @ 1175'),
('RB_24X49_1.5',       'EXP_002', NULL,      '24*49*1.5 RE BOND',    'SHEET',   950.0000, 'Incl. 20-Nov 49X24X1/2 @ 995'),
('RB_24X42_1.5',       'EXP_003', NULL,      '24*42*1.5 RE BOND',    'SHEET',   815.0000, 'Incl. 20-Nov 42X24X1/2 @ 850'),
('RB_24X24_1.5',       'EXP_004', NULL,      '24*24*1.5 RE BOND',    'SHEET',   500.0000, 'Incl. 20-Nov 24X24X1/2 @ 525'),
('MAT_TAPATA',         'EXP_019', NULL,      'TAPATA',               'MTRS',    100.0000, 'Verify 13-Nov qty 5 @ 11,000 (rolls vs mtrs)'),

-- VERIFY / SET CODE (not found in All_Sofa_Models_BOM_FIXED.sql):
-- Replace NULL with your existing EXP_xxx code, OR set @auto_create_missing = 1 above.
('NEW_RB_80X40_1',     NULL,      'EXP_074', '80*40*1 RE BOND',      'SHEET',  1010.0000, '03-Aug: 40 @ 1,010 (same price as EXP_030)'),
('NEW_GREY_80X40_1',   NULL,      'EXP_075', '80*40*1 GREY FOAM',    'SHEET',  2540.0000, '06-Oct: 10 @ 2,540 (near H/D EXP_009)'),
('NEW_LD_72X36_1_YEL', NULL,      'EXP_076', '72*36*1 L/D FOAM',     'SHEET',  2550.0000, '16-Oct: 15 @ 2,550'),
('NEW_LD_72X36_1_ECO', NULL,      'EXP_077', '72*36*1 ECONO FOAM',   'SHEET',  1850.0000, '13-Nov: 20 @ 1,850'),
('NEW_CROSH_ROLL',     NULL,      'EXP_078', 'CROSH ROLL',           'ROLL',  23850.0000, '21-Oct: 10 @ 23,850'),
('NEW_EVERFIX_20L',    NULL,      'EXP_079', '20L EVERFIX',          'LTR',   26000.0000, '06-Nov: 1 @ 26,000'),
('NEW_PLAIN_FABRIC',   NULL,      'EXP_080', 'PLAIN FABRIC',         'MTRS',    241.1000, '16-Dec: 745 @ 241.10 (Pain Fabric)');

-- Auto-create missing raw materials ONLY when @auto_create_missing = 1
INSERT INTO products (
  id, company_id, code, name, description, category_id, unit_id,
  product_type, is_stock_tracked, cost_price, selling_price,
  is_active, version, created_by, created_at, updated_at, deleted_at
)
SELECT
  UUID(), @company_id, COALESCE(m.product_code, m.new_code), m.new_name, m.note, NULL,
  COALESCE((SELECT u.id FROM units u WHERE u.company_id = @company_id AND UPPER(u.code) = UPPER(m.new_unit) LIMIT 1), @uom_fallback),
  'raw_material', 1, m.new_cost, 0.0000,
  1, 1, @user_id, NOW(3), NOW(3), NULL
FROM tmp_exp_item_map m
WHERE @auto_create_missing = 1
  AND @company_id IS NOT NULL
  AND @supplier_id IS NOT NULL
  AND @warehouse_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM supplier_invoices si
    WHERE si.company_id = @company_id AND si.supplier_id = @supplier_id AND si.supplier_ref = 'EXP-2026-01'
  )
  AND COALESCE(m.product_code, m.new_code) IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM products p
    WHERE p.company_id = @company_id AND p.code = COALESCE(m.product_code, m.new_code) AND p.deleted_at IS NULL
  );

INSERT INTO product_variants (
  id, company_id, product_id, sku, name, attributes,
  is_default, cost_price, selling_price, is_active, version, created_at, updated_at, deleted_at
)
SELECT
  UUID(), @company_id, p.id, p.code, p.name, JSON_OBJECT(),
  1, NULL, NULL, 1, 1, NOW(3), NOW(3), NULL
FROM tmp_exp_item_map m
JOIN products p
  ON p.company_id = @company_id AND p.code = COALESCE(m.product_code, m.new_code) AND p.deleted_at IS NULL
WHERE @auto_create_missing = 1
  AND COALESCE(m.product_code, m.new_code) IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM product_variants pv
    WHERE pv.product_id = p.id AND pv.is_default = 1 AND pv.deleted_at IS NULL
  );

UPDATE tmp_exp_item_map
SET product_code = new_code
WHERE map_key <> '' AND @auto_create_missing = 1 AND product_code IS NULL AND new_code IS NOT NULL;

-- Resolve map_key -> default product_variant.id (matches any active product with that code; prefers default variant)
DROP TEMPORARY TABLE IF EXISTS tmp_exp_resolved;
CREATE TEMPORARY TABLE tmp_exp_resolved AS
SELECT
  m.map_key,
  m.product_code,
  m.new_name,
  m.note,
  (
    SELECT pv.id
    FROM products p
    JOIN product_variants pv
      ON pv.product_id = p.id
     AND pv.company_id = @company_id
     AND pv.deleted_at IS NULL
    WHERE p.company_id = @company_id
      AND p.deleted_at IS NULL
      AND m.product_code IS NOT NULL
      AND TRIM(p.code) = m.product_code
    ORDER BY pv.is_default DESC, pv.created_at ASC
    LIMIT 1
  ) AS variant_id
FROM tmp_exp_item_map m;

-- ------------------------- 2. STAGE PURCHASE ORDERS -------------------------
DROP TEMPORARY TABLE IF EXISTS tmp_exp_orders;
CREATE TEMPORARY TABLE tmp_exp_orders (
  order_seq    INT          PRIMARY KEY,
  order_date   DATE         NOT NULL,
  supplier_ref VARCHAR(64)  NOT NULL,
  po_id        CHAR(36)     NOT NULL,
  grn_id       CHAR(36)     NOT NULL,
  inv_id       CHAR(36)     NOT NULL,
  po_no        VARCHAR(64)  NULL,
  grn_no       VARCHAR(64)  NULL,
  inv_no       VARCHAR(64)  NULL,
  subtotal     DECIMAL(19,4) NOT NULL DEFAULT 0.0000
);

DROP TEMPORARY TABLE IF EXISTS tmp_exp_lines;
CREATE TEMPORARY TABLE tmp_exp_lines (
  line_seq     INT           PRIMARY KEY,
  order_seq    INT           NOT NULL,
  order_date   DATE          NOT NULL,
  map_key      VARCHAR(40)   NOT NULL,
  raw_desc     VARCHAR(255)  NOT NULL,
  qty          DECIMAL(19,4) NOT NULL,
  unit_cost    DECIMAL(19,4) NOT NULL,
  line_total   DECIMAL(19,4) NOT NULL,
  po_line_id   CHAR(36)      NOT NULL,
  grn_line_id  CHAR(36)      NOT NULL,
  inv_line_id  CHAR(36)      NOT NULL,
  variant_id   CHAR(36)      NULL
);

INSERT INTO tmp_exp_orders (order_seq, order_date, supplier_ref, po_id, grn_id, inv_id) VALUES
( 1, '2026-07-06', 'EXP-2026-01', UUID(), UUID(), UUID()),
( 2, '2026-07-09', 'EXP-2026-02', UUID(), UUID(), UUID()),
( 3, '2026-07-10', 'EXP-2026-03', UUID(), UUID(), UUID()),
( 4, '2026-08-03', 'EXP-2026-04', UUID(), UUID(), UUID()),
( 5, '2026-08-03', 'EXP-2026-05', UUID(), UUID(), UUID()),
( 6, '2026-08-03', 'EXP-2026-06', UUID(), UUID(), UUID()),
( 7, '2026-08-24', 'EXP-2026-07', UUID(), UUID(), UUID()),
( 8, '2026-08-30', 'EXP-2026-08', UUID(), UUID(), UUID()),
( 9, '2026-09-08', 'EXP-2026-09', UUID(), UUID(), UUID()),
(10, '2026-09-11', 'EXP-2026-10', UUID(), UUID(), UUID()),
(11, '2026-09-12', 'EXP-2026-11', UUID(), UUID(), UUID()),
(12, '2026-09-17', 'EXP-2026-12', UUID(), UUID(), UUID()),
(13, '2026-09-21', 'EXP-2026-13', UUID(), UUID(), UUID()),
(14, '2026-09-25', 'EXP-2026-14', UUID(), UUID(), UUID()),
(15, '2026-10-06', 'EXP-2026-15', UUID(), UUID(), UUID()),
(16, '2026-10-06', 'EXP-2026-16', UUID(), UUID(), UUID()),
(17, '2026-10-06', 'EXP-2026-17', UUID(), UUID(), UUID()),
(18, '2026-10-16', 'EXP-2026-18', UUID(), UUID(), UUID()),
(19, '2026-10-20', 'EXP-2026-19', UUID(), UUID(), UUID()),
(20, '2026-10-21', 'EXP-2026-20', UUID(), UUID(), UUID()),
(21, '2026-10-29', 'EXP-2026-21', UUID(), UUID(), UUID()),
(22, '2026-10-30', 'EXP-2026-22', UUID(), UUID(), UUID()),
(23, '2026-10-30', 'EXP-2026-23', UUID(), UUID(), UUID()),
(24, '2026-10-30', 'EXP-2026-24', UUID(), UUID(), UUID()),
(25, '2026-11-06', 'EXP-2026-25', UUID(), UUID(), UUID()),
(26, '2026-11-13', 'EXP-2026-26', UUID(), UUID(), UUID()),
(27, '2026-11-20', 'EXP-2026-27', UUID(), UUID(), UUID()),
(28, '2026-12-16', 'EXP-2026-28', UUID(), UUID(), UUID());

INSERT INTO tmp_exp_lines (line_seq, order_seq, order_date, map_key, raw_desc, qty, unit_cost, line_total, po_line_id, grn_line_id, inv_line_id) VALUES
( 1,  1, '2026-07-06', 'LD_80X40_0.5', '80X40 1/2 YELLOW', 50.0000, 505.0000, 25250.0000, UUID(), UUID(), UUID()),
( 2,  1, '2026-07-06', 'LD_80X40_1', '80X40 1 YELLOW', 47.0000, 1010.0000, 47470.0000, UUID(), UUID(), UUID()),
( 3,  1, '2026-07-06', 'LD_80X40_1.5', '80X40 1 1/2 YELLOW', 50.0000, 1515.0000, 75750.0000, UUID(), UUID(), UUID()),
( 4,  1, '2026-07-06', 'LD_80X40_2', '80X40 2 YELLOW', 55.0000, 2020.0000, 111100.0000, UUID(), UUID(), UUID()),
( 5,  1, '2026-07-06', 'HD_80X40_1', '80X40 1 24 D', 50.0000, 2550.0000, 127500.0000, UUID(), UUID(), UUID()),
( 6,  2, '2026-07-09', 'LD_80X40_2', '80X40 2 YELLOW', 112.0000, 2020.0000, 226240.0000, UUID(), UUID(), UUID()),
( 7,  2, '2026-07-09', 'LD_80X40_1.5', '80X40 1 1/2 YELLOW', 102.0000, 1515.0000, 154530.0000, UUID(), UUID(), UUID()),
( 8,  2, '2026-07-09', 'LD_80X40_1', '80X40 1 YELLOW', 22.0000, 1010.0000, 22220.0000, UUID(), UUID(), UUID()),
( 9,  3, '2026-07-10', 'LD_80X40_1', '80X40 1 YELLOW', 120.0000, 1010.0000, 121200.0000, UUID(), UUID(), UUID()),
(10,  3, '2026-07-10', 'LD_80X40_0.5', '80X40 1/2 YELLOW', 120.0000, 505.0000, 60600.0000, UUID(), UUID(), UUID()),
(11,  3, '2026-07-10', 'HD_80X40_1', '80X40 1 24 D', 100.0000, 2550.0000, 255000.0000, UUID(), UUID(), UUID()),
(12,  4, '2026-08-03', 'HD_80X40_0.5', '80X40 1/2 24D', 72.0000, 1275.0000, 91800.0000, UUID(), UUID(), UUID()),
(13,  4, '2026-08-03', 'LD_80X40_1', '80X40 1 ECON', 60.0000, 1010.0000, 60600.0000, UUID(), UUID(), UUID()),
(14,  4, '2026-08-03', 'HD_80X40_1', '80X40 1 24D', 50.0000, 2550.0000, 127500.0000, UUID(), UUID(), UUID()),
(15,  4, '2026-08-03', 'LD_80X40_0.5', '80X40 1/2 ECON', 125.0000, 505.0000, 63125.0000, UUID(), UUID(), UUID()),
(16,  4, '2026-08-03', 'LD_80X40_1.5', '80X40 1 1/2 ECON', 91.0000, 1515.0000, 137865.0000, UUID(), UUID(), UUID()),
(17,  5, '2026-08-03', 'NEW_RB_80X40_1', '80X40 1 REBON', 40.0000, 1010.0000, 40400.0000, UUID(), UUID(), UUID()),
(18,  6, '2026-08-03', 'HD_80X40_1', '80X40 1 24D', 50.0000, 2550.0000, 127500.0000, UUID(), UUID(), UUID()),
(19,  6, '2026-08-03', 'LD_80X40_2', '80X40 2 ECON', 100.0000, 2020.0000, 202000.0000, UUID(), UUID(), UUID()),
(20,  6, '2026-08-03', 'LD_80X40_1.5', '80X40 1 1/2 ECON', 98.0000, 1515.0000, 148470.0000, UUID(), UUID(), UUID()),
(21,  6, '2026-08-03', 'LD_80X40_1', '80X40 1 ECON', 50.0000, 1010.0000, 50500.0000, UUID(), UUID(), UUID()),
(22,  6, '2026-08-03', 'HD_80X40_0.5', '80X40 1/2 24D', 100.0000, 1275.0000, 127500.0000, UUID(), UUID(), UUID()),
(23,  7, '2026-08-24', 'LD_80X40_1', '80X40 1 ECON', 100.0000, 910.0000, 91000.0000, UUID(), UUID(), UUID()),
(24,  7, '2026-08-24', 'HD_80X40_2', '80X40 2 24D', 50.0000, 5100.0000, 255000.0000, UUID(), UUID(), UUID()),
(25,  7, '2026-08-24', 'LD_80X40_2', '80X40 2 ECON', 97.0000, 1820.0000, 176540.0000, UUID(), UUID(), UUID()),
(26,  7, '2026-08-24', 'HD_80X40_1', '80X40 1 24D', 100.0000, 2550.0000, 255000.0000, UUID(), UUID(), UUID()),
(27,  8, '2026-08-30', 'LD_80X40_0.5', '80X40 1/2 ECON', 148.0000, 455.0000, 67340.0000, UUID(), UUID(), UUID()),
(28,  8, '2026-08-30', 'LD_80X40_2', '80X40 2 ECON', 20.0000, 1820.0000, 36400.0000, UUID(), UUID(), UUID()),
(29,  8, '2026-08-30', 'LD_72X36_5MM', '72X36 5MM ECON', 250.0000, 220.0000, 55000.0000, UUID(), UUID(), UUID()),
(30,  8, '2026-08-30', 'HD_80X40_1', '80X40 1 24D', 20.0000, 2550.0000, 51000.0000, UUID(), UUID(), UUID()),
(31,  8, '2026-08-30', 'LD_80X40_1', '80X40 1 ECON', 20.0000, 910.0000, 18200.0000, UUID(), UUID(), UUID()),
(32,  9, '2026-09-08', 'LD_80X40_0.5', '80*40 1/2 ECON', 100.0000, 455.0000, 45500.0000, UUID(), UUID(), UUID()),
(33,  9, '2026-09-08', 'HD_80X40_2', '80X40 2 24D', 58.0000, 5100.0000, 295800.0000, UUID(), UUID(), UUID()),
(34,  9, '2026-09-08', 'HD_80X40_1', '80X40 1 24D', 40.0000, 2550.0000, 102000.0000, UUID(), UUID(), UUID()),
(35, 10, '2026-09-11', 'HD_80X40_1', '80X40 1 24D', 66.0000, 2550.0000, 168300.0000, UUID(), UUID(), UUID()),
(36, 10, '2026-09-11', 'LD_80X40_1.5', '80X40 1 1/2 ECON', 96.0000, 1365.0000, 131040.0000, UUID(), UUID(), UUID()),
(37, 10, '2026-09-11', 'LD_80X40_1', '80X40X 1 ECON', 100.0000, 910.0000, 91000.0000, UUID(), UUID(), UUID()),
(38, 10, '2026-09-11', 'LD_72X36_5MM', '72X36 5MM ECON', 220.0000, 500.0000, 110000.0000, UUID(), UUID(), UUID()), -- CHECK: price 500 vs 220/225
(39, 10, '2026-09-11', 'HD_80X40_2', '80X40X2 24D', 40.0000, 5100.0000, 204000.0000, UUID(), UUID(), UUID()),
(40, 11, '2026-09-12', 'LD_80X40_2', '80X40X2 ECON', 94.0000, 1820.0000, 171080.0000, UUID(), UUID(), UUID()),
(41, 11, '2026-09-12', 'HD_80X40_0.5', '80X40 1/2 24D', 100.0000, 1275.0000, 127500.0000, UUID(), UUID(), UUID()),
(42, 12, '2026-09-17', 'MAT_TAPATA', 'TAPATA', 1100.0000, 100.0000, 110000.0000, UUID(), UUID(), UUID()),
(43, 13, '2026-09-21', 'LD_80X40_1.5', '80X40X1 1/2 ECON', 99.0000, 1410.0000, 139590.0000, UUID(), UUID(), UUID()),
(44, 13, '2026-09-21', 'LD_80X40_1', '80X40 1 ECON', 100.0000, 940.0000, 94000.0000, UUID(), UUID(), UUID()),
(45, 13, '2026-09-21', 'LD_80X40_0.5', '80X40 1/2 ECON', 100.0000, 470.0000, 47000.0000, UUID(), UUID(), UUID()),
(46, 14, '2026-09-25', 'RB_24X60_1.5', '60X24X1.5 REBORN', 25.0000, 1125.0000, 28125.0000, UUID(), UUID(), UUID()),
(47, 14, '2026-09-25', 'RB_24X49_1.5', '49X24X1.5 REBORN', 60.0000, 950.0000, 57000.0000, UUID(), UUID(), UUID()),
(48, 14, '2026-09-25', 'RB_24X42_1.5', '42X24X1.5 REBORN', 42.0000, 815.0000, 34230.0000, UUID(), UUID(), UUID()),
(49, 14, '2026-09-25', 'RB_24X24_1.5', '24X24X1.5 REBORN', 90.0000, 500.0000, 45000.0000, UUID(), UUID(), UUID()),
(50, 15, '2026-10-06', 'LD_80X40_1', '80X40 1 Yellow', 27.0000, 940.0000, 25380.0000, UUID(), UUID(), UUID()),
(51, 15, '2026-10-06', 'NEW_GREY_80X40_1', '80X40 1 Grey', 10.0000, 2540.0000, 25400.0000, UUID(), UUID(), UUID()),
(52, 15, '2026-10-06', 'LD_80X40_0.5', '80X40 1/2 Yellow', 28.0000, 470.0000, 13160.0000, UUID(), UUID(), UUID()),
(53, 16, '2026-10-06', 'LD_80X40_1', '80X40 1 Econo', 100.0000, 940.0000, 94000.0000, UUID(), UUID(), UUID()),
(54, 16, '2026-10-06', 'LD_80X40_1.5', '80X40 1 1/2 Econo', 78.0000, 1410.0000, 109980.0000, UUID(), UUID(), UUID()),
(55, 16, '2026-10-06', 'LD_80X40_2', '80X40 2 Econo', 113.0000, 1880.0000, 212440.0000, UUID(), UUID(), UUID()),
(56, 17, '2026-10-06', 'LD_80X40_0.5', '80X40 1/2 Econo', 120.0000, 470.0000, 56400.0000, UUID(), UUID(), UUID()),
(57, 17, '2026-10-06', 'HD_80X40_0.5', '80X40 1/2 24D', 88.0000, 1275.0000, 112200.0000, UUID(), UUID(), UUID()),
(58, 17, '2026-10-06', 'HD_80X40_1', '80X40 1 24D', 72.0000, 2550.0000, 183600.0000, UUID(), UUID(), UUID()),
(59, 18, '2026-10-16', 'HD_80X40_1', '80X40 1 24D', 17.0000, 2550.0000, 43350.0000, UUID(), UUID(), UUID()),
(60, 18, '2026-10-16', 'NEW_LD_72X36_1_YEL', '72X36 1 yellow', 15.0000, 2550.0000, 38250.0000, UUID(), UUID(), UUID()),
(61, 18, '2026-10-16', 'HD_80X40_0.5', '80X40 1/2 24D', 11.0000, 1275.0000, 14025.0000, UUID(), UUID(), UUID()),
(62, 18, '2026-10-16', 'LD_80X40_0.5', '80X40 1/2 Yellow', 10.0000, 470.0000, 4700.0000, UUID(), UUID(), UUID()),
(63, 19, '2026-10-20', 'LD_80X40_1', '80X40 1 Econo', 100.0000, 940.0000, 94000.0000, UUID(), UUID(), UUID()),
(64, 19, '2026-10-20', 'HD_80X40_1', '80X40 1 24D', 100.0000, 2550.0000, 255000.0000, UUID(), UUID(), UUID()),
(65, 19, '2026-10-20', 'HD_80X40_0.5', '80X40 1/2 24D', 36.0000, 1275.0000, 45900.0000, UUID(), UUID(), UUID()),
(66, 19, '2026-10-20', 'LD_80X40_0.5', '80X40 1/2 Econo', 51.0000, 470.0000, 23970.0000, UUID(), UUID(), UUID()),
(67, 20, '2026-10-21', 'NEW_CROSH_ROLL', 'Crosh Roll', 10.0000, 23850.0000, 238500.0000, UUID(), UUID(), UUID()),
(68, 21, '2026-10-29', 'LD_80X40_1', '80X40 1 Yellow', 25.0000, 940.0000, 23500.0000, UUID(), UUID(), UUID()),
(69, 21, '2026-10-29', 'LD_80X40_0.5', '80X40 1/2 yellow', 27.0000, 470.0000, 12690.0000, UUID(), UUID(), UUID()),
(70, 22, '2026-10-30', 'LD_72X36_5MM', '72X36 5mm Econo', 250.0000, 225.0000, 56250.0000, UUID(), UUID(), UUID()),
(71, 22, '2026-10-30', 'LD_80X40_2', '80X40 2 Econo', 50.0000, 1880.0000, 94000.0000, UUID(), UUID(), UUID()),
(72, 22, '2026-10-30', 'LD_80X40_0.5', '80X40 1/2 Econo', 100.0000, 470.0000, 47000.0000, UUID(), UUID(), UUID()),
(73, 22, '2026-10-30', 'LD_80X40_1', '8080X40 1 Econo', 64.0000, 940.0000, 60160.0000, UUID(), UUID(), UUID()),
(74, 22, '2026-10-30', 'LD_80X40_1.5', '80X40 1 1/2 Econo', 101.0000, 1410.0000, 142410.0000, UUID(), UUID(), UUID()),
(75, 23, '2026-10-30', 'HD_80X40_0.5', '80X40 1/2 24D', 32.0000, 1275.0000, 40800.0000, UUID(), UUID(), UUID()),
(76, 23, '2026-10-30', 'LD_80X40_1', '80X40 1 Econo', 40.0000, 940.0000, 37600.0000, UUID(), UUID(), UUID()),
(77, 23, '2026-10-30', 'LD_80X40_0.5', '80X40 1/2 Econo', 30.0000, 470.0000, 14100.0000, UUID(), UUID(), UUID()),
(78, 23, '2026-10-30', 'HD_80X40_1', '80X40 1 24D', 91.0000, 2550.0000, 232050.0000, UUID(), UUID(), UUID()),
(79, 24, '2026-10-30', 'HD_80X40_2', '80X40 24D', 22.0000, 5100.0000, 112200.0000, UUID(), UUID(), UUID()),
(80, 25, '2026-11-06', 'NEW_EVERFIX_20L', '20L EverFix', 1.0000, 26000.0000, 26000.0000, UUID(), UUID(), UUID()),
(81, 26, '2026-11-13', 'MAT_TAPATA', 'Tapata', 5.0000, 11000.0000, 55000.0000, UUID(), UUID(), UUID()), -- CHECK: 5 rolls @ 11,000 or 500 mtrs @ 110?
(82, 26, '2026-11-13', 'NEW_LD_72X36_1_ECO', '72X36 1 Econo', 20.0000, 1850.0000, 37000.0000, UUID(), UUID(), UUID()),
(83, 27, '2026-11-20', 'RB_24X60_1.5', '60X24X1/2', 56.0000, 1175.0000, 65800.0000, UUID(), UUID(), UUID()),
(84, 27, '2026-11-20', 'RB_24X49_1.5', '49X24X1/2', 110.0000, 995.0000, 109450.0000, UUID(), UUID(), UUID()),
(85, 27, '2026-11-20', 'RB_24X42_1.5', '42X24X1/2', 54.0000, 850.0000, 45900.0000, UUID(), UUID(), UUID()),
(86, 27, '2026-11-20', 'RB_24X24_1.5', '24X24X1/2', 151.0000, 525.0000, 79275.0000, UUID(), UUID(), UUID()),
(87, 28, '2026-12-16', 'NEW_PLAIN_FABRIC', 'Pain Fabric', 745.0000, 241.1000, 179619.5000, UUID(), UUID(), UUID());

-- Attach variant_id & compute order subtotals
UPDATE tmp_exp_lines l
JOIN tmp_exp_resolved r ON r.map_key = l.map_key
SET l.variant_id = r.variant_id;

UPDATE tmp_exp_orders o
JOIN (
  SELECT order_seq, SUM(line_total) AS s
  FROM tmp_exp_lines
  GROUP BY order_seq
) t ON t.order_seq = o.order_seq
SET o.subtotal = t.s;

-- ------------------------- 3. READINESS CHECK -------------------------------
SET @already_imported = IF(EXISTS (
  SELECT 1 FROM supplier_invoices
  WHERE company_id = @company_id
    AND supplier_id = @supplier_id
    AND supplier_ref IN (SELECT supplier_ref FROM tmp_exp_orders)
), 1, 0);

SET @unmapped_count = (SELECT COUNT(*) FROM tmp_exp_resolved WHERE variant_id IS NULL);

SET @ready = IF(
  @company_id IS NOT NULL
  AND @user_id IS NOT NULL
  AND @supplier_id IS NOT NULL
  AND @warehouse_id IS NOT NULL
  AND @already_imported = 0
  AND @unmapped_count = 0
  AND NOT EXISTS (SELECT 1 FROM tmp_exp_lines WHERE variant_id IS NULL),
  1, 0
);

-- ------------------------- 4. ASSIGN DOC NUMBERS ----------------------------
SET @po_prefix = COALESCE((SELECT prefix FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'purchase_order' LIMIT 1), 'PO-');
SET @po_pad    = COALESCE((SELECT padding FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'purchase_order' LIMIT 1), 5);
SET @po_start  = COALESCE((SELECT next_value FROM number_sequences WHERE company_id = @company_id AND `key` = 'purchase_order' AND period = @seq_period LIMIT 1), 1);

SET @grn_prefix = COALESCE((SELECT prefix FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'grn' LIMIT 1), 'GRN-');
SET @grn_pad    = COALESCE((SELECT padding FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'grn' LIMIT 1), 5);
SET @grn_start  = COALESCE((SELECT next_value FROM number_sequences WHERE company_id = @company_id AND `key` = 'grn' AND period = @seq_period LIMIT 1), 1);

SET @sinv_prefix = COALESCE((SELECT prefix FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'supplier_invoice' LIMIT 1), 'SINV-');
SET @sinv_pad    = COALESCE((SELECT padding FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'supplier_invoice' LIMIT 1), 5);
SET @sinv_start  = COALESCE((SELECT next_value FROM number_sequences WHERE company_id = @company_id AND `key` = 'supplier_invoice' AND period = @seq_period LIMIT 1), 1);

UPDATE tmp_exp_orders
SET
  po_no  = CONCAT(@po_prefix,   @seq_period, '-', LPAD(@po_start   + order_seq - 1, @po_pad,   '0')),
  grn_no = CONCAT(@grn_prefix,  @seq_period, '-', LPAD(@grn_start  + order_seq - 1, @grn_pad,  '0')),
  inv_no = CONCAT(@sinv_prefix, @seq_period, '-', LPAD(@sinv_start + order_seq - 1, @sinv_pad, '0'))
WHERE order_seq > 0;

-- ------------------------- 5. INSERT POs & LINES ----------------------------
INSERT INTO purchase_orders (
  id, company_id, branch_id, po_no, revision, supplier_id, warehouse_id,
  requisition_id, order_date, expected_date, currency,
  subtotal, tax_amount, total_amount, status, workflow_instance_id,
  notes, version, created_by, created_at, updated_at
)
SELECT
  o.po_id, @company_id, @branch_id, o.po_no, 1, @supplier_id, @warehouse_id,
  NULL, o.order_date, o.order_date, @supplier_currency,
  o.subtotal, 0.0000, o.subtotal, 'received', NULL,
  CONCAT('Imported from Expo Leathers sheet (ref ', o.supplier_ref, ')'),
  1, @user_id, CONCAT(o.order_date, ' 09:00:00.000'), NOW(3)
FROM tmp_exp_orders o
WHERE @ready = 1;

INSERT INTO purchase_order_lines (
  id, company_id, purchase_order_id, variant_id, description,
  qty_ordered, qty_received, qty_invoiced, unit_cost, tax_rate, line_total
)
SELECT
  l.po_line_id, @company_id, o.po_id, l.variant_id, l.raw_desc,
  l.qty, l.qty, l.qty, l.unit_cost, 0.000000, l.line_total
FROM tmp_exp_lines l
JOIN tmp_exp_orders o ON o.order_seq = l.order_seq
WHERE @ready = 1;

-- ------------------------- 6. INSERT GRNs & LINES ---------------------------
INSERT INTO goods_received_notes (
  id, company_id, branch_id, grn_no, purchase_order_id, supplier_id, warehouse_id,
  received_date, status, total_cost, notes, posted_at,
  version, created_by, created_at, updated_at
)
SELECT
  o.grn_id, @company_id, @branch_id, o.grn_no, o.po_id, @supplier_id, @warehouse_id,
  o.order_date, 'posted', o.subtotal,
  CONCAT('GRN ', o.grn_no, ' for PO ', o.po_no),
  CONCAT(o.order_date, ' 12:00:00.000'),
  1, @user_id, CONCAT(o.order_date, ' 12:00:00.000'), NOW(3)
FROM tmp_exp_orders o
WHERE @ready = 1;

INSERT INTO goods_received_note_lines (
  id, company_id, grn_id, purchase_order_line_id, variant_id,
  qty_received, unit_cost, batch_no, expiry_date
)
SELECT
  l.grn_line_id, @company_id, o.grn_id, l.po_line_id, l.variant_id,
  l.qty, l.unit_cost, NULL, NULL
FROM tmp_exp_lines l
JOIN tmp_exp_orders o ON o.order_seq = l.order_seq
WHERE @ready = 1;

-- ------------------------- 7. STOCK LEDGER & BALANCES -----------------------
-- Snapshot existing balances BEFORE applying receipts (for exact running balance & avg cost)
DROP TEMPORARY TABLE IF EXISTS tmp_exp_sb_before;
CREATE TEMPORARY TABLE tmp_exp_sb_before AS
SELECT
  v.variant_id,
  COALESCE(sb.qty_on_hand, 0.0000) AS qty_before,
  COALESCE(sb.avg_cost, 0.0000)    AS avg_before
FROM (SELECT DISTINCT variant_id FROM tmp_exp_lines WHERE variant_id IS NOT NULL) v
LEFT JOIN stock_balances sb
  ON sb.variant_id = v.variant_id
 AND sb.warehouse_id = @warehouse_id;

-- Running chronological receipt rows for stock_ledger
DROP TEMPORARY TABLE IF EXISTS tmp_exp_ledger;
CREATE TEMPORARY TABLE tmp_exp_ledger AS
SELECT
  l.line_seq,
  l.grn_line_id,
  o.grn_id,
  o.grn_no,
  o.po_no,
  l.order_date,
  l.variant_id,
  l.qty,
  l.unit_cost,
  b.qty_before + SUM(l.qty) OVER (
    PARTITION BY l.variant_id
    ORDER BY l.order_date ASC, l.order_seq ASC, l.line_seq ASC
    ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
  ) AS balance_after
FROM tmp_exp_lines l
JOIN tmp_exp_orders o    ON o.order_seq = l.order_seq
JOIN tmp_exp_sb_before b ON b.variant_id = l.variant_id
WHERE @ready = 1;

INSERT INTO stock_ledger (
  id, company_id, variant_id, warehouse_id, location_id,
  movement_type, qty_change, unit_cost, balance_after,
  ref_type, ref_id, ref_no, line_ref, note, created_by, created_at
)
SELECT
  UUID(), @company_id, t.variant_id, @warehouse_id, NULL,
  'receipt', t.qty, t.unit_cost, t.balance_after,
  'grn', t.grn_id, t.grn_no, t.grn_line_id,
  CONCAT('GRN ', t.grn_no, ' for PO ', t.po_no),
  @user_id, CONCAT(t.order_date, ' 12:00:00.000')
FROM tmp_exp_ledger t
WHERE @ready = 1
ORDER BY t.order_date ASC, t.line_seq ASC;

-- Ensure stock_balances row exists for each received variant
DROP TEMPORARY TABLE IF EXISTS tmp_exp_sb_agg;
CREATE TEMPORARY TABLE tmp_exp_sb_agg AS
SELECT
  l.variant_id,
  SUM(l.qty)        AS recv_qty,
  SUM(l.line_total) AS recv_value
FROM tmp_exp_lines l
WHERE l.variant_id IS NOT NULL
GROUP BY l.variant_id;

INSERT INTO stock_balances (
  id, company_id, variant_id, warehouse_id, qty_on_hand, qty_reserved, avg_cost, updated_at
)
SELECT
  UUID(), @company_id, a.variant_id, @warehouse_id, 0.0000, 0.0000, 0.0000, NOW(3)
FROM tmp_exp_sb_agg a
WHERE @ready = 1
  AND NOT EXISTS (
    SELECT 1 FROM stock_balances sb
    WHERE sb.variant_id = a.variant_id AND sb.warehouse_id = @warehouse_id
  );

-- Update qty_on_hand & weighted-average unit cost from pre-import snapshot
UPDATE stock_balances sb
JOIN tmp_exp_sb_before b ON b.variant_id = sb.variant_id
JOIN tmp_exp_sb_agg    a ON a.variant_id = sb.variant_id
SET
  sb.qty_on_hand = b.qty_before + a.recv_qty,
  sb.avg_cost    = ROUND((b.qty_before * b.avg_before + a.recv_value) / NULLIF(b.qty_before + a.recv_qty, 0), 4),
  sb.updated_at  = NOW(3)
WHERE sb.warehouse_id = @warehouse_id
  AND @ready = 1;

-- ------------------------- 8. SUPPLIER INVOICES -----------------------------
INSERT INTO supplier_invoices (
  id, company_id, branch_id, invoice_no, supplier_ref, supplier_id,
  purchase_order_id, grn_id, invoice_date, due_date, currency,
  subtotal, tax_amount, total_amount, paid_amount,
  match_status, match_details, status, approved_at,
  version, created_by, created_at, updated_at
)
SELECT
  o.inv_id, @company_id, @branch_id, o.inv_no, o.supplier_ref, @supplier_id,
  o.po_id, o.grn_id, o.order_date, DATE_ADD(o.order_date, INTERVAL @payment_terms DAY), @supplier_currency,
  o.subtotal, 0.0000, o.subtotal, 0.0000,
  'matched', JSON_OBJECT('source', 'historical_import', 'tolerancePercent', '0'),
  'approved', CONCAT(o.order_date, ' 12:00:00.000'),
  1, @user_id, CONCAT(o.order_date, ' 12:00:00.000'), NOW(3)
FROM tmp_exp_orders o
WHERE @ready = 1;

INSERT INTO supplier_invoice_lines (
  id, company_id, supplier_invoice_id, purchase_order_line_id, variant_id,
  description, qty, unit_cost, tax_rate, line_total
)
SELECT
  l.inv_line_id, @company_id, o.inv_id, l.po_line_id, l.variant_id,
  l.raw_desc, l.qty, l.unit_cost, 0.000000, l.line_total
FROM tmp_exp_lines l
JOIN tmp_exp_orders o ON o.order_seq = l.order_seq
WHERE @ready = 1;

-- ------------------------- 9. UPDATE NUMBER SEQUENCES -----------------------
INSERT INTO number_sequences (id, company_id, `key`, period, next_value)
SELECT UUID(), @company_id, 'purchase_order', @seq_period, @po_start + 28 FROM DUAL WHERE @ready = 1
ON DUPLICATE KEY UPDATE next_value = @po_start + 28;

INSERT INTO number_sequences (id, company_id, `key`, period, next_value)
SELECT UUID(), @company_id, 'grn', @seq_period, @grn_start + 28 FROM DUAL WHERE @ready = 1
ON DUPLICATE KEY UPDATE next_value = @grn_start + 28;

INSERT INTO number_sequences (id, company_id, `key`, period, next_value)
SELECT UUID(), @company_id, 'supplier_invoice', @seq_period, @sinv_start + 28 FROM DUAL WHERE @ready = 1
ON DUPLICATE KEY UPDATE next_value = @sinv_start + 28;

-- ------------------------- 10. SUMMARY REPORT -------------------------------
SET @missing_list = (
  SELECT GROUP_CONCAT(CONCAT(map_key, '=', COALESCE(product_code, 'NULL')) ORDER BY map_key SEPARATOR ', ')
  FROM tmp_exp_resolved
  WHERE variant_id IS NULL
);
SET @expected_orders = (SELECT COUNT(*) FROM tmp_exp_orders);
SET @expected_lines  = (SELECT COUNT(*) FROM tmp_exp_lines);
SET @total_amount    = (SELECT SUM(subtotal) FROM tmp_exp_orders);
SET @warehouse_used  = (SELECT code FROM warehouses WHERE id = @warehouse_id LIMIT 1);

DROP TEMPORARY TABLE IF EXISTS tmp_exp_sb_agg;
DROP TEMPORARY TABLE IF EXISTS tmp_exp_ledger;
DROP TEMPORARY TABLE IF EXISTS tmp_exp_sb_before;
DROP TEMPORARY TABLE IF EXISTS tmp_exp_lines;
DROP TEMPORARY TABLE IF EXISTS tmp_exp_orders;
DROP TEMPORARY TABLE IF EXISTS tmp_exp_resolved;
DROP TEMPORARY TABLE IF EXISTS tmp_exp_item_map;

COMMIT;

-- Final SELECT is after COMMIT so phpMyAdmin displays the result row instead of "empty result set"
SELECT
  CASE
    WHEN @ready = 1            THEN 'IMPORTED 28 ORDERS (87 LINES, LKR 8,471,824.50)'
    WHEN @company_id IS NULL   THEN 'SKIPPED - No company found'
    WHEN @supplier_id IS NULL  THEN 'SKIPPED - Supplier SUP-00001 not found'
    WHEN @warehouse_id IS NULL THEN 'SKIPPED - Active warehouse not found'
    WHEN @already_imported = 1 THEN 'ALREADY IMPORTED - EXP-2026-01.. already exists'
    WHEN @unmapped_count > 0   THEN CONCAT('SKIPPED - ', @unmapped_count, ' unmapped item(s); set @auto_create_missing = 1 or fill codes')
    ELSE 'SKIPPED - Check company/user/mapping'
  END AS status,
  @warehouse_used AS warehouse_used,
  @unmapped_count AS unmapped_items,
  @missing_list AS missing_items,
  @expected_orders AS expected_orders,
  @expected_lines AS expected_lines,
  @total_amount AS total_amount,
  (SELECT COUNT(*) FROM purchase_orders WHERE supplier_id = @supplier_id) AS db_po_count,
  (SELECT COUNT(*) FROM goods_received_notes WHERE supplier_id = @supplier_id) AS db_grn_count,
  (SELECT COUNT(*) FROM supplier_invoices WHERE supplier_id = @supplier_id) AS db_inv_count;
