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

function buildRoutes() {
  return routeFetch({
    'GET /api/v1/procurement/payments': () =>
      envelope([], { meta: { page: 1, pageSize: 25, total: 0, totalPages: 1 } }),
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
    expect(screen.getAllByText('USD 750').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('USD 1700').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('USD 2450').length).toBeGreaterThanOrEqual(2);
    // Individual vendor total balances
    expect(screen.getByText('USD 1800')).toBeInTheDocument();
    expect(screen.getByText('USD 650')).toBeInTheDocument();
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
    expect(within(dialog).getByText('USD 500')).toBeInTheDocument();
    expect(within(dialog).getByText('USD 1300')).toBeInTheDocument();
    expect(within(dialog).getByText('USD 1800')).toBeInTheDocument();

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
    expect(within(dialog).getByText('USD 650')).toBeInTheDocument();
  });
});
