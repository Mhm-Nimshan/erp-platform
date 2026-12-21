-- ============================================================================
-- Dummy Sample: Supplier + Opening Balance + Connected PO, GRN, Stock & Bills
-- ============================================================================
-- MySQL 8.0+ / MariaDB 10.6+ (single session in phpMyAdmin).
-- Creates:
--   1) 1 Supplier (with opening_balance + opening_balance_date) + 1 Contact
--   2) 1 Opening Balance Bill (supplier_invoice, linked to supplier, no PO/GRN)
--   3) 2 Dummy Raw Materials (DUM_001, DUM_002) if they don't already exist
--   4) 1 Purchase Order (2 lines) -> 1 posted GRN -> stock_ledger + stock_balances
--      -> 1 Supplier Invoice (Bill) connected to the PO & GRN
--   5) Updates number_sequences (supplier, purchase_order, grn, supplier_invoice)
--
-- Safe/idempotent: skips if a supplier named @supplier_name or @ob_ref exists.
-- ============================================================================

START TRANSACTION;

-- ----------------------------- CONFIGURATION --------------------------------
SET @supplier_name        = 'Sample Foam Traders (Pvt) Ltd';
SET @supplier_category    = 'Foam';
SET @supplier_currency    = 'LKR';
SET @payment_terms        = 60;
SET @opening_balance      = 150000.0000;
SET @opening_balance_date = '2026-07-01';
SET @warehouse_code       = NULL; -- NULL picks first active warehouse
SET @seq_period           = '2026';

SET @ob_supplier_ref      = 'DUM-OB-2026-01';
SET @po_date              = '2026-07-05';
SET @po_supplier_ref      = 'DUM-BILL-2026-01';
-- ----------------------------------------------------------------------------

SET @company_id = (SELECT id FROM companies ORDER BY created_at ASC LIMIT 1);
SET @user_id = COALESCE(
  (SELECT user_id FROM user_role_assignments WHERE company_id = @company_id ORDER BY created_at ASC LIMIT 1),
  (SELECT id FROM users ORDER BY created_at ASC LIMIT 1)
);
SET @warehouse_id = (
  SELECT id FROM warehouses
  WHERE company_id = @company_id
    AND (@warehouse_code IS NULL OR TRIM(code) = @warehouse_code)
  ORDER BY is_active DESC, created_at ASC
  LIMIT 1
);
SET @branch_id = (SELECT branch_id FROM warehouses WHERE id = @warehouse_id LIMIT 1);
SET @uom_id = COALESCE(
  (SELECT id FROM units WHERE company_id = @company_id AND UPPER(TRIM(code)) = 'SHEET' LIMIT 1),
  (SELECT id FROM units WHERE company_id = @company_id AND UPPER(TRIM(code)) = 'PCS' LIMIT 1),
  (SELECT id FROM units WHERE company_id = @company_id ORDER BY created_at ASC LIMIT 1)
);

-- Guard against duplicate dummy run
SET @already_exists = IF(EXISTS (
  SELECT 1 FROM suppliers
  WHERE company_id = @company_id AND name = @supplier_name AND deleted_at IS NULL
) OR EXISTS (
  SELECT 1 FROM supplier_invoices
  WHERE company_id = @company_id AND supplier_ref IN (@ob_supplier_ref, @po_supplier_ref)
), 1, 0);

SET @ready = IF(
  @company_id IS NOT NULL AND @user_id IS NOT NULL AND @warehouse_id IS NOT NULL AND @uom_id IS NOT NULL AND @already_exists = 0,
  1, 0
);

-- ------------------------- 1. DOC NUMBERS -----------------------------------
SET @sup_prefix  = COALESCE((SELECT prefix FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'supplier' LIMIT 1), 'SUP-');
SET @sup_pad     = COALESCE((SELECT padding FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'supplier' LIMIT 1), 5);
SET @sup_next    = COALESCE((SELECT next_value FROM number_sequences WHERE company_id = @company_id AND `key` = 'supplier' AND period = '' LIMIT 1), 1);

SET @po_prefix   = COALESCE((SELECT prefix FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'purchase_order' LIMIT 1), 'PO-');
SET @po_pad      = COALESCE((SELECT padding FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'purchase_order' LIMIT 1), 5);
SET @po_next     = COALESCE((SELECT next_value FROM number_sequences WHERE company_id = @company_id AND `key` = 'purchase_order' AND period = @seq_period LIMIT 1), 1);

SET @grn_prefix  = COALESCE((SELECT prefix FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'grn' LIMIT 1), 'GRN-');
SET @grn_pad     = COALESCE((SELECT padding FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'grn' LIMIT 1), 5);
SET @grn_next    = COALESCE((SELECT next_value FROM number_sequences WHERE company_id = @company_id AND `key` = 'grn' AND period = @seq_period LIMIT 1), 1);

SET @sinv_prefix = COALESCE((SELECT prefix FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'supplier_invoice' LIMIT 1), 'SINV-');
SET @sinv_pad    = COALESCE((SELECT padding FROM number_sequence_configs WHERE company_id = @company_id AND `key` = 'supplier_invoice' LIMIT 1), 5);
SET @sinv_next   = COALESCE((SELECT next_value FROM number_sequences WHERE company_id = @company_id AND `key` = 'supplier_invoice' AND period = @seq_period LIMIT 1), 1);

SET @supplier_no = CONCAT(@sup_prefix, LPAD(@sup_next, @sup_pad, '0'));
SET @po_no       = CONCAT(@po_prefix,   @seq_period, '-', LPAD(@po_next,     @po_pad,   '0'));
SET @grn_no      = CONCAT(@grn_prefix,  @seq_period, '-', LPAD(@grn_next,    @grn_pad,  '0'));
SET @ob_inv_no   = IF(@opening_balance > 0, CONCAT(@sinv_prefix, @seq_period, '-', LPAD(@sinv_next, @sinv_pad, '0')), NULL);
SET @po_inv_no   = CONCAT(@sinv_prefix, @seq_period, '-', LPAD(@sinv_next + IF(@opening_balance > 0, 1, 0), @sinv_pad, '0'));

-- ------------------------- 2. SUPPLIER & CONTACT ----------------------------
SET @supplier_id = UUID();

INSERT INTO suppliers (
  id, company_id, supplier_no, name, category, registration_no, tax_id,
  email, phone, address, payment_term_days, currency,
  opening_balance, opening_balance_date, status,
  deleted_at, version, created_by, created_at, updated_at
)
SELECT
  @supplier_id, @company_id, @supplier_no, @supplier_name, @supplier_category, 'PV-99999', 'VAT-123456',
  'accounts@samplefoam.lk', '+94 11 234 5678', 'No. 45, Industrial Zone, Colombo', @payment_terms, @supplier_currency,
  @opening_balance, @opening_balance_date, 'active',
  NULL, 1, @user_id, NOW(3), NOW(3)
FROM DUAL WHERE @ready = 1;

INSERT INTO supplier_contacts (id, company_id, supplier_id, name, role, email, phone, is_primary)
SELECT UUID(), @company_id, @supplier_id, 'Nimal Perera', 'Accounts Manager', 'nimal@samplefoam.lk', '+94 77 123 4567', 1
FROM DUAL WHERE @ready = 1;

-- ------------------------- 3. OPENING BALANCE BILL --------------------------
-- Connects the opening balance as an approved payable bill (no PO/GRN, no stock impact).
-- Remove this section if you only want opening_balance stored on the supplier record.
SET @ob_inv_id = UUID();

INSERT INTO supplier_invoices (
  id, company_id, branch_id, invoice_no, supplier_ref, supplier_id,
  purchase_order_id, grn_id, invoice_date, due_date, currency,
  subtotal, tax_amount, total_amount, paid_amount,
  match_status, match_details, status, approved_at,
  version, created_by, created_at, updated_at
)
SELECT
  @ob_inv_id, @company_id, @branch_id, @ob_inv_no, @ob_supplier_ref, @supplier_id,
  NULL, NULL, @opening_balance_date, DATE_ADD(@opening_balance_date, INTERVAL @payment_terms DAY), @supplier_currency,
  @opening_balance, 0.0000, @opening_balance, 0.0000,
  'not_applicable', JSON_OBJECT('source', 'opening_balance'), 'approved', CONCAT(@opening_balance_date, ' 09:00:00.000'),
  1, @user_id, CONCAT(@opening_balance_date, ' 09:00:00.000'), NOW(3)
FROM DUAL WHERE @ready = 1 AND @opening_balance > 0;

INSERT INTO supplier_invoice_lines (
  id, company_id, supplier_invoice_id, purchase_order_line_id, variant_id,
  description, qty, unit_cost, tax_rate, line_total
)
SELECT
  UUID(), @company_id, @ob_inv_id, NULL, NULL,
  CONCAT('Opening balance b/f as of ', @opening_balance_date), 1.0000, @opening_balance, 0.000000, @opening_balance
FROM DUAL WHERE @ready = 1 AND @opening_balance > 0;

-- ------------------------- 4. DUMMY RAW MATERIALS ---------------------------
INSERT INTO products (
  id, company_id, code, name, description, category_id, unit_id,
  product_type, is_stock_tracked, cost_price, selling_price,
  is_active, version, created_by, created_at, updated_at, deleted_at
)
SELECT UUID(), @company_id, 'DUM_001', 'Sample L/D Foam 80x40x1', 'Dummy item 1', NULL, @uom_id,
       'raw_material', 1, 1000.0000, 0.0000, 1, 1, @user_id, NOW(3), NOW(3), NULL
FROM DUAL WHERE @ready = 1 AND NOT EXISTS (SELECT 1 FROM products WHERE company_id = @company_id AND code = 'DUM_001' AND deleted_at IS NULL);

INSERT INTO products (
  id, company_id, code, name, description, category_id, unit_id,
  product_type, is_stock_tracked, cost_price, selling_price,
  is_active, version, created_by, created_at, updated_at, deleted_at
)
SELECT UUID(), @company_id, 'DUM_002', 'Sample H/D Foam 80x40x1', 'Dummy item 2', NULL, @uom_id,
       'raw_material', 1, 2500.0000, 0.0000, 1, 1, @user_id, NOW(3), NOW(3), NULL
FROM DUAL WHERE @ready = 1 AND NOT EXISTS (SELECT 1 FROM products WHERE company_id = @company_id AND code = 'DUM_002' AND deleted_at IS NULL);

INSERT INTO product_variants (id, company_id, product_id, sku, name, attributes, is_default, cost_price, selling_price, is_active, version, created_at, updated_at, deleted_at)
SELECT UUID(), @company_id, p.id, p.code, p.name, JSON_OBJECT(), 1, NULL, NULL, 1, 1, NOW(3), NOW(3), NULL
FROM products p
WHERE @ready = 1 AND p.company_id = @company_id AND p.code IN ('DUM_001', 'DUM_002') AND p.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL);

SET @var1_id = (SELECT pv.id FROM products p JOIN product_variants pv ON pv.product_id = p.id AND pv.deleted_at IS NULL WHERE p.company_id = @company_id AND p.code = 'DUM_001' AND p.deleted_at IS NULL ORDER BY pv.is_default DESC LIMIT 1);
SET @var2_id = (SELECT pv.id FROM products p JOIN product_variants pv ON pv.product_id = p.id AND pv.deleted_at IS NULL WHERE p.company_id = @company_id AND p.code = 'DUM_002' AND p.deleted_at IS NULL ORDER BY pv.is_default DESC LIMIT 1);

-- ------------------------- 5. PO -> GRN -> STOCK -> BILL --------------------
-- Line 1: 10 x 1,000.00 = 10,000.00 | Line 2: 20 x 2,500.00 = 50,000.00 | Total = 60,000.00
SET @po_id     = UUID();
SET @po_l1_id  = UUID();
SET @po_l2_id  = UUID();
SET @grn_id    = UUID();
SET @grn_l1_id = UUID();
SET @grn_l2_id = UUID();
SET @po_inv_id = UUID();
SET @po_total  = 60000.0000;

-- Purchase Order
INSERT INTO purchase_orders (
  id, company_id, branch_id, po_no, revision, supplier_id, warehouse_id,
  requisition_id, order_date, expected_date, currency,
  subtotal, tax_amount, total_amount, status, workflow_instance_id,
  notes, version, created_by, created_at, updated_at
)
SELECT
  @po_id, @company_id, @branch_id, @po_no, 1, @supplier_id, @warehouse_id,
  NULL, @po_date, @po_date, @supplier_currency,
  @po_total, 0.0000, @po_total, 'received', NULL,
  'Dummy sample purchase order', 1, @user_id, CONCAT(@po_date, ' 09:00:00.000'), NOW(3)
FROM DUAL WHERE @ready = 1;

INSERT INTO purchase_order_lines (id, company_id, purchase_order_id, variant_id, description, qty_ordered, qty_received, qty_invoiced, unit_cost, tax_rate, line_total)
SELECT @po_l1_id, @company_id, @po_id, @var1_id, 'Sample L/D Foam 80x40x1', 10.0000, 10.0000, 10.0000, 1000.0000, 0.000000, 10000.0000 FROM DUAL WHERE @ready = 1
UNION ALL
SELECT @po_l2_id, @company_id, @po_id, @var2_id, 'Sample H/D Foam 80x40x1', 20.0000, 20.0000, 20.0000, 2500.0000, 0.000000, 50000.0000 FROM DUAL WHERE @ready = 1;

-- Goods Received Note (GRN)
INSERT INTO goods_received_notes (
  id, company_id, branch_id, grn_no, purchase_order_id, supplier_id, warehouse_id,
  received_date, status, total_cost, notes, posted_at,
  version, created_by, created_at, updated_at
)
SELECT
  @grn_id, @company_id, @branch_id, @grn_no, @po_id, @supplier_id, @warehouse_id,
  @po_date, 'posted', @po_total, CONCAT('GRN ', @grn_no, ' for PO ', @po_no), CONCAT(@po_date, ' 12:00:00.000'),
  1, @user_id, CONCAT(@po_date, ' 12:00:00.000'), NOW(3)
FROM DUAL WHERE @ready = 1;

INSERT INTO goods_received_note_lines (id, company_id, grn_id, purchase_order_line_id, variant_id, qty_received, unit_cost, batch_no, expiry_date)
SELECT @grn_l1_id, @company_id, @grn_id, @po_l1_id, @var1_id, 10.0000, 1000.0000, NULL, NULL FROM DUAL WHERE @ready = 1
UNION ALL
SELECT @grn_l2_id, @company_id, @grn_id, @po_l2_id, @var2_id, 20.0000, 2500.0000, NULL, NULL FROM DUAL WHERE @ready = 1;

-- Stock Ledger + Stock Balances (Line 1)
SET @q1_before = COALESCE((SELECT qty_on_hand FROM stock_balances WHERE variant_id = @var1_id AND warehouse_id = @warehouse_id LIMIT 1), 0.0000);
SET @c1_before = COALESCE((SELECT avg_cost    FROM stock_balances WHERE variant_id = @var1_id AND warehouse_id = @warehouse_id LIMIT 1), 0.0000);

INSERT INTO stock_ledger (id, company_id, variant_id, warehouse_id, location_id, movement_type, qty_change, unit_cost, balance_after, ref_type, ref_id, ref_no, line_ref, note, created_by, created_at)
SELECT UUID(), @company_id, @var1_id, @warehouse_id, NULL, 'receipt', 10.0000, 1000.0000, @q1_before + 10.0000, 'grn', @grn_id, @grn_no, @grn_l1_id, CONCAT('GRN ', @grn_no, ' for PO ', @po_no), @user_id, CONCAT(@po_date, ' 12:00:00.000')
FROM DUAL WHERE @ready = 1;

INSERT INTO stock_balances (id, company_id, variant_id, warehouse_id, qty_on_hand, qty_reserved, avg_cost, updated_at)
SELECT UUID(), @company_id, @var1_id, @warehouse_id, 10.0000, 0.0000, 1000.0000, NOW(3) FROM DUAL WHERE @ready = 1
ON DUPLICATE KEY UPDATE
  avg_cost    = ROUND((@q1_before * @c1_before + 10000.0000) / NULLIF(@q1_before + 10.0000, 0), 4),
  qty_on_hand = @q1_before + 10.0000,
  updated_at  = NOW(3);

-- Stock Ledger + Stock Balances (Line 2)
SET @q2_before = COALESCE((SELECT qty_on_hand FROM stock_balances WHERE variant_id = @var2_id AND warehouse_id = @warehouse_id LIMIT 1), 0.0000);
SET @c2_before = COALESCE((SELECT avg_cost    FROM stock_balances WHERE variant_id = @var2_id AND warehouse_id = @warehouse_id LIMIT 1), 0.0000);

INSERT INTO stock_ledger (id, company_id, variant_id, warehouse_id, location_id, movement_type, qty_change, unit_cost, balance_after, ref_type, ref_id, ref_no, line_ref, note, created_by, created_at)
SELECT UUID(), @company_id, @var2_id, @warehouse_id, NULL, 'receipt', 20.0000, 2500.0000, @q2_before + 20.0000, 'grn', @grn_id, @grn_no, @grn_l2_id, CONCAT('GRN ', @grn_no, ' for PO ', @po_no), @user_id, CONCAT(@po_date, ' 12:00:00.000')
FROM DUAL WHERE @ready = 1;

INSERT INTO stock_balances (id, company_id, variant_id, warehouse_id, qty_on_hand, qty_reserved, avg_cost, updated_at)
SELECT UUID(), @company_id, @var2_id, @warehouse_id, 20.0000, 0.0000, 2500.0000, NOW(3) FROM DUAL WHERE @ready = 1
ON DUPLICATE KEY UPDATE
  avg_cost    = ROUND((@q2_before * @c2_before + 50000.0000) / NULLIF(@q2_before + 20.0000, 0), 4),
  qty_on_hand = @q2_before + 20.0000,
  updated_at  = NOW(3);

-- Connected Supplier Invoice (Bill)
INSERT INTO supplier_invoices (
  id, company_id, branch_id, invoice_no, supplier_ref, supplier_id,
  purchase_order_id, grn_id, invoice_date, due_date, currency,
  subtotal, tax_amount, total_amount, paid_amount,
  match_status, match_details, status, approved_at,
  version, created_by, created_at, updated_at
)
SELECT
  @po_inv_id, @company_id, @branch_id, @po_inv_no, @po_supplier_ref, @supplier_id,
  @po_id, @grn_id, @po_date, DATE_ADD(@po_date, INTERVAL @payment_terms DAY), @supplier_currency,
  @po_total, 0.0000, @po_total, 0.0000,
  'matched', JSON_OBJECT('source', 'dummy_sample', 'tolerancePercent', '0'), 'approved', CONCAT(@po_date, ' 12:00:00.000'),
  1, @user_id, CONCAT(@po_date, ' 12:00:00.000'), NOW(3)
FROM DUAL WHERE @ready = 1;

INSERT INTO supplier_invoice_lines (id, company_id, supplier_invoice_id, purchase_order_line_id, variant_id, description, qty, unit_cost, tax_rate, line_total)
SELECT UUID(), @company_id, @po_inv_id, @po_l1_id, @var1_id, 'Sample L/D Foam 80x40x1', 10.0000, 1000.0000, 0.000000, 10000.0000 FROM DUAL WHERE @ready = 1
UNION ALL
SELECT UUID(), @company_id, @po_inv_id, @po_l2_id, @var2_id, 'Sample H/D Foam 80x40x1', 20.0000, 2500.0000, 0.000000, 50000.0000 FROM DUAL WHERE @ready = 1;

-- ------------------------- 6. UPDATE SEQUENCES ------------------------------
INSERT INTO number_sequences (id, company_id, `key`, period, next_value)
SELECT UUID(), @company_id, 'supplier', '', @sup_next + 1 FROM DUAL WHERE @ready = 1
ON DUPLICATE KEY UPDATE next_value = @sup_next + 1;

INSERT INTO number_sequences (id, company_id, `key`, period, next_value)
SELECT UUID(), @company_id, 'purchase_order', @seq_period, @po_next + 1 FROM DUAL WHERE @ready = 1
ON DUPLICATE KEY UPDATE next_value = @po_next + 1;

INSERT INTO number_sequences (id, company_id, `key`, period, next_value)
SELECT UUID(), @company_id, 'grn', @seq_period, @grn_next + 1 FROM DUAL WHERE @ready = 1
ON DUPLICATE KEY UPDATE next_value = @grn_next + 1;

INSERT INTO number_sequences (id, company_id, `key`, period, next_value)
SELECT UUID(), @company_id, 'supplier_invoice', @seq_period, @sinv_next + IF(@opening_balance > 0, 2, 1) FROM DUAL WHERE @ready = 1
ON DUPLICATE KEY UPDATE next_value = @sinv_next + IF(@opening_balance > 0, 2, 1);

COMMIT;

-- Summary check (run standalone if phpMyAdmin hides multi-query output)
SELECT
  IF(@ready = 1, 'CREATED DUMMY SUPPLIER + OPENING BALANCE + PO/GRN/BILL', 'SKIPPED - already exists or missing company/user/warehouse/unit') AS status,
  @supplier_no AS supplier_no,
  @po_no AS po_no,
  @grn_no AS grn_no,
  @ob_inv_no AS opening_balance_bill,
  @po_inv_no AS purchase_bill;
