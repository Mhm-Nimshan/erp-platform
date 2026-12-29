import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SupplierPaymentsTab } from '@/components/purchasing/supplier-payments-tab';
import { envelope, renderWithProviders, routeFetch } from './utils';

vi.mock('@/lib/session', () => ({
  useSession: () => ({
    can: () => true,
    canAny: () => true,
    profile: { user: { id: 'u1' }, permissions: ['procurement.view', 'procurement.invoices.manage'] },
  }),
  ME_KEY: ['me'],
}));

const balancesPayload = {
  suppliers: [
    {
      supplierId: 'sup-1',
      supplierNo: 'SUP-001',
      name: 'Acme Supplies',
      currency: 'USD',
      status: 'active',
      openingBalance: '500.0000',
      openingBalanceDate: '2026-01-01',
      openInvoiceCount: 2,
      openInvoicesBalance: '1300.0000',
      totalBalance: '1800.0000',
    },
    {
      supplierId: 'sup-2',
      supplierNo: 'SUP-002',
      name: 'Beta Logistics',
      currency: 'USD',
      status: 'active',
      openingBalance: '250.0000',
      openingBalanceDate: null,
      openInvoiceCount: 1,
      openInvoicesBalance: '400.0000',
      totalBalance: '650.0000',
    },
  ],
  totalsByCurrency: [
    {
      currency: 'USD',
      supplierCount: 2,
      openInvoiceCount: 3,
      openingBalance: '750.0000',
      openInvoicesBalance: '1700.0000',
      totalBalance: '2450.0000',
    },
  ],
};

const approvedInvoices = [
  {
    id: 'inv-1',
    invoiceNo: 'SINV-001',
    supplierRef: 'ACME-100',
    branchId: null,
    supplierId: 'sup-1',
    supplier: { id: 'sup-1', supplierNo: 'SUP-001', name: 'Acme Supplies' },
    purchaseOrderId: null,
    purchaseOrder: null,
    grnId: null,
    invoiceDate: '2026-02-01',
    dueDate: '2026-03-01',
    currency: 'USD',
    subtotal: '1000.0000',
    taxAmount: '0.0000',
    totalAmount: '1000.0000',
    paidAmount: '0.0000',
    balanceDue: '1000.0000',
    matchStatus: 'matched',
    matchDetails: null,
    status: 'approved',
    approvedAt: '2026-02-01T00:00:00Z',
    version: 1,
    createdBy: 'u1',
    createdAt: '2026-02-01T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
    lines: [],
  },
  {
    id: 'inv-3',
    invoiceNo: 'SINV-003',
    supplierRef: 'BETA-300',
    branchId: null,
    supplierId: 'sup-2',
    supplier: { id: 'sup-2', supplierNo: 'SUP-002', name: 'Beta Logistics' },
    purchaseOrderId: null,
    purchaseOrder: null,
    grnId: null,
    invoiceDate: '2026-02-05',
    dueDate: '2026-03-05',
    currency: 'USD',
    subtotal: '400.0000',
    taxAmount: '0.0000',
    totalAmount: '400.0000',
    paidAmount: '0.0000',
    balanceDue: '400.0000',
    matchStatus: 'matched',
    matchDetails: null,
    status: 'approved',
    approvedAt: '2026-02-05T00:00:00Z',
    version: 1,
    createdBy: 'u1',
    createdAt: '2026-02-05T00:00:00Z',
    updatedAt: '2026-02-05T00:00:00Z',
    lines: [],
  },
];

const partialInvoices = [
  {
    id: 'inv-2',
    invoiceNo: 'SINV-002',
    supplierRef: 'ACME-200',
    branchId: null,
    supplierId: 'sup-1',
    supplier: { id: 'sup-1', supplierNo: 'SUP-001', name: 'Acme Supplies' },
    purchaseOrderId: null,
    purchaseOrder: null,
    grnId: null,
    invoiceDate: '2026-02-02',
    dueDate: '2026-03-02',
    currency: 'USD',
    subtotal: '500.0000',
    taxAmount: '0.0000',
    totalAmount: '500.0000',
    paidAmount: '200.0000',
    balanceDue: '300.0000',
    matchStatus: 'matched',
    matchDetails: null,
    status: 'partially_paid',
    approvedAt: '2026-02-02T00:00:00Z',
    version: 1,
    createdBy: 'u1',
    createdAt: '2026-02-02T00:00:00Z',
    updatedAt: '2026-02-02T00:00:00Z',
    lines: [],
  },
];

const partyChequesPayload = {
  items: [
    {
      key: 'sales_payment:sp-chq-1',
      sourceType: 'sales_payment',
      salesPaymentId: 'sp-chq-1',
      finChequeId: null,
      chequeNo: '778899',
      chequeDate: '2026-03-15',
      receivedDate: '2026-02-20',
      amount: '400.0000',
      currency: 'USD',
      bankName: 'Commercial Bank',
      bankBranch: 'Colombo Main',
      drawerName: 'Gamma Traders',
      drawerCode: 'CUST-009',
      drawerId: 'cust-9',
      referenceNo: 'RCPT-001',
      invoiceNo: 'INV-009',
      isPostDated: false,
    },
  ],
  totalsByCurrency: [{ currency: 'USD', count: 1, totalAmount: '400.0000' }],
};

function buildRoutes(onCreatePayment?: (body: unknown) => void) {
  return routeFetch({
    'GET /api/v1/procurement/payments/party-cheques': () => envelope(partyChequesPayload),
    'GET /api/v1/procurement/payments': () =>
      envelope([], { meta: { page: 1, pageSize: 25, total: 0, totalPages: 1 } }),
    'POST /api/v1/procurement/payments': ({ init }) => {
      onCreatePayment?.(init.body ? JSON.parse(String(init.body)) : null);
      return envelope({ id: 'pay-1', paymentNo: 'SPAY-001' });
    },
    'GET /api/v1/procurement/suppliers/balances': () => envelope(balancesPayload),
    'GET /api/v1/procurement/invoices': ({ url }) => {
      if (url.includes('status=partially_paid')) {
        return envelope(partialInvoices, { meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 } });
      }
      return envelope(approvedInvoices, { meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 } });
    },
    'GET /api/v1/finance/bank-accounts': () =>
      envelope([], { meta: { page: 1, pageSize: 100, total: 0, totalPages: 1 } }),
  });
}

describe('SupplierPaymentsTab', () => {
  it('shows each vendor opening balance, open invoice balance, total balance, and grand totals', async () => {
    vi.stubGlobal('fetch', buildRoutes().fn);
    renderWithProviders(<SupplierPaymentsTab />);

    await waitFor(() => {
      expect(screen.getByText('Acme Supplies')).toBeInTheDocument();
    });

    expect(screen.getByText('Beta Logistics')).toBeInTheDocument();
    // Grand totals in KPI cards and footer
    expect(screen.getAllByText('USD 750.00').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('USD 1,700.00').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('USD 2,450.00').length).toBeGreaterThanOrEqual(2);
    // Individual vendor total balances
    expect(screen.getByText('USD 1,800.00')).toBeInTheDocument();
    expect(screen.getByText('USD 650.00')).toBeInTheDocument();
  });

  it('filters supplier invoices by selected vendor and shows vendor opening & total balance in Record Supplier Payment', async () => {
    vi.stubGlobal('fetch', buildRoutes().fn);
    const user = userEvent.setup();
    renderWithProviders(<SupplierPaymentsTab />);

    await waitFor(() => {
      expect(screen.getByText('Acme Supplies')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Record payment/i }));

    const dialog = await screen.findByRole('dialog');
    const vendorSelect = within(dialog).getByLabelText(/Vendor \/ Supplier/i);
    const invoiceSelect = within(dialog).getByLabelText(/Supplier invoice/i);

    // Invoice select is disabled before choosing a vendor
    expect(invoiceSelect).toBeDisabled();

    // Select Acme Supplies
    await user.selectOptions(vendorSelect, 'sup-1');

    // Vendor balance summary appears inside dialog
    expect(within(dialog).getByText(/Vendor total balance:/i)).toBeInTheDocument();
    expect(within(dialog).getByText('USD 500.00')).toBeInTheDocument();
    expect(within(dialog).getByText('USD 1,300.00')).toBeInTheDocument();
    expect(within(dialog).getByText('USD 1,800.00')).toBeInTheDocument();

    // Only Acme Supplies invoices are shown (SINV-001 and SINV-002, not Beta's SINV-003)
    const acmeOptions = within(invoiceSelect).getAllByRole('option').map((o) => o.textContent ?? '');
    expect(acmeOptions.some((t) => t.includes('SINV-001'))).toBe(true);
    expect(acmeOptions.some((t) => t.includes('SINV-002'))).toBe(true);
    expect(acmeOptions.some((t) => t.includes('SINV-003'))).toBe(false);

    // Switch to Beta Logistics
    await user.selectOptions(vendorSelect, 'sup-2');
    const betaOptions = within(invoiceSelect).getAllByRole('option').map((o) => o.textContent ?? '');
    expect(betaOptions.some((t) => t.includes('SINV-003'))).toBe(true);
    expect(betaOptions.some((t) => t.includes('SINV-001'))).toBe(false);
    expect(within(dialog).getByText('USD 650.00')).toBeInTheDocument();
  });

  it('shows undeposited customer party cheques in hand and lets user endorse one to pay a vendor', async () => {
    let submitted: unknown = null;
    vi.stubGlobal('fetch', buildRoutes((b) => { submitted = b; }).fn);
    const user = userEvent.setup();
    renderWithProviders(<SupplierPaymentsTab />);

    // Undeposited party cheque appears in the Vendors payment area
    await waitFor(() => {
      expect(screen.getByText('Gamma Traders')).toBeInTheDocument();
    });
    expect(screen.getByText('#778899')).toBeInTheDocument();

    // Click "Pay Vendor" directly from the undeposited party cheque row
    await user.click(screen.getByRole('button', { name: /Pay Vendor/i }));

    const dialog = await screen.findByRole('dialog');
    // Cheque method and party cheque should be pre-selected
    expect(within(dialog).getByLabelText(/Payment method/i)).toHaveValue('cheque');
    expect(within(dialog).getByLabelText(/Total cheque amount/i)).toHaveValue('400.00');

    // Pick Beta Logistics and its USD 400 invoice, then submit
    await user.selectOptions(within(dialog).getByLabelText(/Vendor \/ Supplier/i), 'sup-2');
    await user.selectOptions(within(dialog).getByLabelText(/Supplier invoice/i), 'inv-3');
    await user.click(within(dialog).getByRole('button', { name: /Record payment/i }));

    await waitFor(() => {
      expect(submitted).not.toBeNull();
    });
    expect(submitted).toMatchObject({
      supplierInvoiceId: 'inv-3',
      method: 'cheque',
      cheques: [
        expect.objectContaining({
          chequeSource: 'party',
          partyChequeSalesPaymentId: 'sp-chq-1',
          chequeNo: '778899',
          chequeStatus: 'endorsed',
        }),
      ],
    });
  });
});
