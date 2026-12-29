export interface SequenceDefault {
  prefix: string;
  padding: number;
  resetPeriod: 'never' | 'yearly';
  description: string;
}

/**
 * Document numbers a module may allocate. Only these keys exist, so a typo can never silently create a new
 * counter. Companies may change prefix, padding and reset period (never retroactively for issued numbers).
 */
export const SEQUENCE_DEFAULTS: Record<string, SequenceDefault> = {
  employee: { prefix: 'EMP-', padding: 5, resetPeriod: 'never', description: 'Employee ID' },
  leave_request: { prefix: 'LV-', padding: 5, resetPeriod: 'never', description: 'Leave request' },
  lead: { prefix: 'LD-', padding: 5, resetPeriod: 'never', description: 'CRM lead' },
  customer: { prefix: 'CUS-', padding: 5, resetPeriod: 'never', description: 'Customer code' },
  ticket: { prefix: 'TKT-', padding: 5, resetPeriod: 'never', description: 'Support ticket' },
  supplier: { prefix: 'SUP-', padding: 5, resetPeriod: 'never', description: 'Supplier code' },
  purchase_requisition: { prefix: 'PR-', padding: 5, resetPeriod: 'yearly', description: 'Purchase requisition' },
  purchase_order: { prefix: 'PO-', padding: 5, resetPeriod: 'yearly', description: 'Purchase order' },
  grn: { prefix: 'GRN-', padding: 5, resetPeriod: 'yearly', description: 'Goods received note' },
  sales_quotation: { prefix: 'QT-', padding: 5, resetPeriod: 'yearly', description: 'Sales quotation' },
  sales_order: { prefix: 'SO-', padding: 5, resetPeriod: 'yearly', description: 'Sales order' },
  invoice: { prefix: 'INV-', padding: 5, resetPeriod: 'yearly', description: 'Customer invoice' },
  credit_note: { prefix: 'CN-', padding: 5, resetPeriod: 'yearly', description: 'Credit note' },
  payment_receipt: { prefix: 'RCT-', padding: 5, resetPeriod: 'yearly', description: 'Payment receipt' },
  payment_voucher: { prefix: 'PV-', padding: 5, resetPeriod: 'yearly', description: 'Payment voucher' },
  journal: { prefix: 'JV-', padding: 5, resetPeriod: 'yearly', description: 'Journal entry' },
  pos_receipt: { prefix: 'R-', padding: 6, resetPeriod: 'yearly', description: 'POS receipt' },
  project: { prefix: 'PRJ-', padding: 4, resetPeriod: 'never', description: 'Project' },
  // --- attendance ---
  attendance_correction: { prefix: 'ATC-', padding: 5, resetPeriod: 'never', description: 'Attendance correction' },
  // --- recruitment ---
  vacancy: { prefix: 'VAC-', padding: 5, resetPeriod: 'never', description: 'Job vacancy' },
  // --- performance ---
  appraisal: { prefix: 'APR-', padding: 5, resetPeriod: 'never', description: 'Performance appraisal' },
  training_record: { prefix: 'TRN-', padding: 5, resetPeriod: 'never', description: 'Training record' },
  // --- inventory ---
  stock_transfer: { prefix: 'TRF-', padding: 5, resetPeriod: 'yearly', description: 'Stock transfer' },
  stock_adjustment: { prefix: 'ADJ-', padding: 5, resetPeriod: 'yearly', description: 'Stock adjustment' },
  // --- projects ---
  timesheet: { prefix: 'TS-', padding: 5, resetPeriod: 'never', description: 'Timesheet' },
  // --- payroll ---
  payroll_run: { prefix: 'PRUN-', padding: 4, resetPeriod: 'yearly', description: 'Payroll run' },
  payslip: { prefix: 'PS-', padding: 5, resetPeriod: 'yearly', description: 'Employee payslip' },
  // --- procurement ---
  rfq: { prefix: 'RFQ-', padding: 5, resetPeriod: 'yearly', description: 'Request for quotation' },
  supplier_invoice: { prefix: 'SINV-', padding: 5, resetPeriod: 'yearly', description: 'Supplier invoice' },
  supplier_payment: { prefix: 'SPAY-', padding: 5, resetPeriod: 'yearly', description: 'Supplier payment' },
  purchase_return: { prefix: 'PRET-', padding: 5, resetPeriod: 'yearly', description: 'Purchase return' },
  // --- sales & pos ---
  delivery_note: { prefix: 'DN-', padding: 5, resetPeriod: 'yearly', description: 'Sales delivery note' },
  sales_payment: { prefix: 'RCP-', padding: 5, resetPeriod: 'yearly', description: 'Customer invoice payment receipt' },
  pos_shift: { prefix: 'SHF-', padding: 5, resetPeriod: 'yearly', description: 'POS register shift' },
  pos_refund: { prefix: 'PRFD-', padding: 5, resetPeriod: 'yearly', description: 'POS refund' },
  // --- manufacturing ---
  bom: { prefix: 'BOM-', padding: 5, resetPeriod: 'never', description: 'Bill of materials' },
  work_order: { prefix: 'WO-', padding: 5, resetPeriod: 'yearly', description: 'Manufacturing work order' },
  manufacturing_transfer: { prefix: 'MTR-', padding: 5, resetPeriod: 'yearly', description: 'Manufacturing branch/warehouse transfer' },
  material_conversion: { prefix: 'MCN-', padding: 5, resetPeriod: 'yearly', description: 'Raw material physical conversion' },
  stock_lot: { prefix: 'LOT-', padding: 6, resetPeriod: 'yearly', description: 'Inventory FIFO stock lot' },
  qc_inspection: { prefix: 'QCI-', padding: 5, resetPeriod: 'yearly', description: 'Manufacturing quality inspection' },
  rework_order: { prefix: 'RWK-', padding: 5, resetPeriod: 'yearly', description: 'Manufacturing rework order' },
  mfg_incentive: { prefix: 'INC-', padding: 5, resetPeriod: 'yearly', description: 'Employee production incentive entry' },
  // --- banking ---
  bank_deposit: { prefix: 'DEP-', padding: 5, resetPeriod: 'yearly', description: 'Bank deposit' },
  bank_transaction: { prefix: 'BTX-', padding: 5, resetPeriod: 'yearly', description: 'Bank transaction' },
  cheque: { prefix: 'CHQ-', padding: 5, resetPeriod: 'yearly', description: 'Cheque register reference' },
  cheque_book: { prefix: 'CHB-', padding: 4, resetPeriod: 'never', description: 'Company cheque book' },
};

export const SEQUENCE_KEYS = Object.keys(SEQUENCE_DEFAULTS);
