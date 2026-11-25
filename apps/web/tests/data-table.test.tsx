import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DataTable, type Column } from '@/components/data/data-table';
import { ApiError } from '@/lib/api';

interface Row {
  id: string;
  name: string;
  no: string;
}
const columns: Column<Row>[] = [
  { key: 'no', header: 'No.', sortKey: 'employeeNo', cell: (r) => r.no },
  { key: 'name', header: 'Name', cell: (r) => r.name },
];
const rows: Row[] = [
  { id: '1', no: 'EMP-00001', name: 'Asha Perera' },
  { id: '2', no: 'EMP-00002', name: 'Nimal Silva' },
];
const meta = { page: 2, pageSize: 25, total: 60, totalPages: 3 };

function setup(over: Partial<React.ComponentProps<typeof DataTable<Row>>> = {}) {
  const onQueryChange = vi.fn();
  render(<DataTable caption="Employees" columns={columns} rows={rows} meta={meta} query={{ page: 2, pageSize: 25, sort: 'employeeNo' }} onQueryChange={onQueryChange} rowKey={(r) => r.id} {...over} />);
  return { onQueryChange };
}

describe('DataTable', () => {
  it('renders rows, a caption and the range summary', () => {
    setup();
    const table = screen.getByRole('table', { name: 'Employees' });
    expect(within(table).getByText('Asha Perera')).toBeInTheDocument();
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText('Showing 26-50 of 60')).toBeInTheDocument();
  });

  it('pages forward and back through the query callback', async () => {
    const { onQueryChange } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ page: 3 });
    await userEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ page: 1 });
  });

  it('disables paging at the ends', () => {
    setup({ query: { page: 1, pageSize: 25 }, meta: { ...meta, page: 1 } });
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();
  });

  it('cycles sort ascending, descending, none and resets to page 1', async () => {
    const { onQueryChange } = setup({ query: { page: 2, pageSize: 25, sort: undefined } });
    await userEvent.click(screen.getByRole('button', { name: /No\./ }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ sort: 'employeeNo', page: 1 });
  });

  it('flips an ascending sort to descending and exposes aria-sort', async () => {
    const { onQueryChange } = setup();
    expect(screen.getByRole('columnheader', { name: /No\./ })).toHaveAttribute('aria-sort', 'ascending');
    await userEvent.click(screen.getByRole('button', { name: /No\./ }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ sort: '-employeeNo', page: 1 });
  });

  it('clears a descending sort', async () => {
    const { onQueryChange } = setup({ query: { page: 1, pageSize: 25, sort: '-employeeNo' } });
    expect(screen.getByRole('columnheader', { name: /No\./ })).toHaveAttribute('aria-sort', 'descending');
    await userEvent.click(screen.getByRole('button', { name: /No\./ }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ sort: undefined, page: 1 });
  });

  it('changes page size and returns to the first page', async () => {
    const { onQueryChange } = setup();
    await userEvent.selectOptions(screen.getByLabelText('Rows per page'), '50');
    expect(onQueryChange).toHaveBeenLastCalledWith({ pageSize: 50, page: 1 });
  });

  it('shows a skeleton while the first load is in flight', () => {
    setup({ rows: undefined, meta: undefined, loading: true });
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
  });

  it('shows an empty state with guidance', () => {
    setup({ rows: [], meta: { ...meta, total: 0, totalPages: 1, page: 1 }, query: { page: 1, pageSize: 25 }, emptyTitle: 'No employees match', emptyDescription: 'Try clearing a filter.' });
    expect(screen.getByText('No employees match')).toBeInTheDocument();
    expect(screen.getByText('Try clearing a filter.')).toBeInTheDocument();
    expect(screen.getByText('No results')).toBeInTheDocument();
  });

  it('shows the error with a retry action', async () => {
    const onRetry = vi.fn();
    setup({ error: new ApiError('Server exploded', 500, 'INTERNAL_ERROR', [], 'corr-9'), onRetry });
    expect(screen.getByRole('alert')).toHaveTextContent('corr-9');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('explains a 403 instead of offering a pointless retry', () => {
    setup({ error: new ApiError('Access denied', 403, 'FORBIDDEN'), onRetry: vi.fn() });
    expect(screen.getByText('You do not have access to this')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});
