import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EmployeeForm, toCreateBody, toDefaults, toUpdateBody } from '@/components/employees/employee-form';
import type { EmployeeDetail } from '@/lib/types';
import { envelope, errorEnvelope, renderWithProviders, routeFetch } from './utils';

vi.mock('@/lib/session', () => ({
  useSession: () => ({ can: () => true, canAny: () => true, profile: { user: { id: 'u1' }, permissions: [] } }),
  ME_KEY: ['me'],
}));

const paged = (data: unknown[]) => envelope(data, { meta: { page: 1, pageSize: 100, total: data.length, totalPages: 1 } });
const lookups = {
  'GET /api/v1/departments': () => paged([{ id: 'd1', code: 'FIN', name: 'Finance', isActive: true }]),
  'GET /api/v1/designations': () => paged([{ id: 'g1', code: 'ACC', name: 'Accountant', isActive: true }]),
  'GET /api/v1/branches': () => paged([{ id: 'b1', code: 'HO', name: 'Head Office', isActive: true }]),
  'GET /api/v1/teams': () => paged([]),
  'GET /api/v1/employees': () => paged([]),
  'GET /api/v1/users': () => paged([{ id: 'u9', fullName: 'Login User', email: 'login@demo.invalid', status: 'active', roles: [{ roleName: 'Employee' }] }]),
};

const existing: EmployeeDetail = {
  id: 'e1', employeeNo: 'EMP-00001', firstName: 'Asha', lastName: 'Perera', fullName: 'Asha Perera', workEmail: 'asha@demo.invalid', phone: null, status: 'active',
  employmentType: 'permanent', hireDate: '2024-01-15', department: { id: 'd1', name: 'Finance' }, team: null, designation: { id: 'g1', name: 'Accountant' },
  branch: { id: 'b1', name: 'Head Office' }, manager: null, preferredName: null, dateOfBirth: '1990-05-01', gender: null, maritalStatus: null, nationalIdMasked: null,
  personalEmail: null, confirmationDate: null, terminationDate: null, terminationReason: null, hasLogin: false, version: 3, createdAt: '2024-01-15T00:00:00Z', addresses: [], emergencyContacts: [],
};

describe('EmployeeForm', () => {
  it('shows required-field errors and does not call the API when empty', async () => {
    const { fn, calls } = routeFetch(lookups);
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<EmployeeForm onSaved={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Create employee' }));
    expect(await screen.findByText('First name is required')).toBeInTheDocument();
    expect(screen.getByText('Last name is required')).toBeInTheDocument();
    expect(screen.getByText('Choose a department')).toBeInTheDocument();
    expect(screen.getByText('Choose a designation')).toBeInTheDocument();
    expect(screen.getByText('Choose a branch')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('creates an employee, leaving empty optional fields out of the request', async () => {
    const onSaved = vi.fn();
    const { fn, calls } = routeFetch({ ...lookups, 'POST /api/v1/employees': () => envelope({ id: 'new-id' }, { status: 201 }) });
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<EmployeeForm onSaved={onSaved} />);
    await userEvent.type(screen.getByLabelText(/First name/), 'Kamal');
    await userEvent.type(screen.getByLabelText(/Last name/), 'Fernando');
    await userEvent.type(screen.getByLabelText(/Date of birth/), '1992-03-04');
    await screen.findByRole('option', { name: 'Finance' });
    await userEvent.selectOptions(screen.getByLabelText(/Department/), 'd1');
    await userEvent.selectOptions(screen.getByLabelText(/Designation/), 'g1');
    await userEvent.selectOptions(screen.getByLabelText(/Branch/), 'b1');
    await screen.findByRole('option', { name: /Login User/ });
    await userEvent.selectOptions(screen.getByLabelText('Login (for self-service)'), 'u9');
    await userEvent.click(screen.getByRole('button', { name: 'Create employee' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('new-id'));
    const post = calls.find((c) => c.method === 'POST')!;
    const body = JSON.parse(String(post.init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ firstName: 'Kamal', lastName: 'Fernando', dateOfBirth: '1992-03-04', departmentId: 'd1', designationId: 'g1', branchId: 'b1', userId: 'u9', employmentType: 'permanent' });
    expect(body).not.toHaveProperty('workEmail');
    expect(body).not.toHaveProperty('teamId');
    expect(body).not.toHaveProperty('effectiveDate');
  });

  it('maps a server validation error onto the field', async () => {
    const { fn } = routeFetch({
      ...lookups,
      'PATCH /api/v1/employees/e1': () => errorEnvelope(409, 'DUPLICATE_WORK_EMAIL', 'Work email already in use', [{ field: 'workEmail', message: 'Work email already in use' }]),
    });
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<EmployeeForm employee={existing} onSaved={vi.fn()} />);
    const email = screen.getByLabelText(/Work email/);
    await userEvent.clear(email);
    await userEvent.type(email, 'taken@demo.invalid');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Work email already in use')).toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'true');
  });

  it('edit sends only the changed fields together with the version it read', async () => {
    const onSaved = vi.fn();
    const { fn, calls } = routeFetch({ ...lookups, 'PATCH /api/v1/employees/e1': () => envelope({ id: 'e1' }) });
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<EmployeeForm employee={existing} onSaved={onSaved} />);
    const phone = screen.getByLabelText(/Phone/);
    await userEvent.type(phone, '+94 77 123 4567');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('e1'));
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(JSON.parse(String(patch.init.body))).toEqual({ version: 3, phone: '+94 77 123 4567' });
  });

  it('on a version mismatch tells the user and blocks saving until reloaded', async () => {
    const { fn } = routeFetch({ ...lookups, 'PATCH /api/v1/employees/e1': () => errorEnvelope(409, 'VERSION_MISMATCH', 'Record was changed by someone else') });
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<EmployeeForm employee={existing} onSaved={vi.fn()} />);
    await userEvent.type(screen.getByLabelText(/Phone/), '0771234567');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone else changed this employee');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reload latest version' })).toBeInTheDocument();
  });

  it('refuses a date of birth on or after the hire date', async () => {
    vi.stubGlobal('fetch', routeFetch(lookups).fn);
    renderWithProviders(<EmployeeForm employee={existing} onSaved={vi.fn()} />);
    const dob = screen.getByLabelText(/Date of birth/);
    await userEvent.clear(dob);
    await userEvent.type(dob, '2024-02-01');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Date of birth must be before the hire date')).toBeInTheDocument();
  });
});

describe('employee payload helpers', () => {
  it('clearing a nullable field sends null; unchanged fields are omitted', () => {
    const initial = toDefaults({ ...existing, phone: '0771234567', teamId: undefined } as EmployeeDetail);
    const next = { ...initial, phone: '', firstName: 'Asha M' };
    expect(toUpdateBody(next, initial, 3)).toEqual({ version: 3, phone: null, firstName: 'Asha M' });
  });

  it('includes the effective date only when given', () => {
    const initial = toDefaults(existing);
    expect(toUpdateBody({ ...initial, effectiveDate: '2026-01-01', departmentId: 'd2' }, initial, 1)).toEqual({ version: 1, departmentId: 'd2', effectiveDate: '2026-01-01' });
  });

  it('create body drops blanks', () => {
    const body = toCreateBody({ ...toDefaults(), firstName: 'A', lastName: 'B' });
    expect(body).not.toHaveProperty('phone');
    expect(body).toHaveProperty('firstName', 'A');
  });
});
