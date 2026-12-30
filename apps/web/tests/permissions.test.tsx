import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RolesPage from '@/app/(app)/roles/page';
import { UserPermissionsDialog, toOverrides } from '@/components/access/user-permissions-dialog';
import type { UserRow } from '@/lib/types';
import { envelope, renderWithProviders, routeFetch } from './utils';

const session = vi.hoisted(() => ({ missing: new Set<string>() }));
vi.mock('@/lib/session', () => {
  const can = (p: string) => !session.missing.has(p);
  return { useSession: () => ({ can, canAny: (...p: string[]) => p.some(can), profile: { user: { id: 'me' }, permissions: [] } }), ME_KEY: ['me'] };
});
beforeEach(() => session.missing.clear());

const permissions = [
  { key: 'inventory.view', description: 'View inventory' },
  { key: 'pos.sales.create', description: 'Create POS sales' },
  { key: 'users.view', description: 'View users' },
];
const role = (over: object) => ({ id: 'r', name: 'Role', isSystem: true, isCustomized: false, isLocked: false, companyId: null, permissionKeys: ['inventory.view'], ...over });
const user = { id: 'u1', fullName: 'Casey', email: 'c@x.invalid', roles: [], customPermissions: 0 } as unknown as UserRow;

describe('toOverrides', () => {
  it('stores only the differences from the roles and keeps earlier exceptions', () => {
    const access = { rolePermissionKeys: ['a', 'b'], grant: ['b'], deny: ['z'] };
    expect(toOverrides(new Set(['b', 'c']), access)).toEqual({ grant: ['b', 'c'], deny: ['a', 'z'] });
  });
});

describe('UserPermissionsDialog', () => {
  it('sends added and removed permissions with the version', async () => {
    const { fn, calls } = routeFetch({
      'GET /api/v1/permissions': () => envelope(permissions),
      'GET /api/v1/users/u1/permissions': () => envelope({ userId: 'u1', version: 4, rolePermissionKeys: ['inventory.view', 'pos.sales.create'], grant: [], deny: [] }),
      'PUT /api/v1/users/u1/permissions': () => envelope({}),
    });
    vi.stubGlobal('fetch', fn);
    const onClose = vi.fn();
    renderWithProviders(<UserPermissionsDialog user={user} onClose={onClose} />);
    await userEvent.click(await screen.findByRole('checkbox', { name: /users\.view/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /inventory\.view/ }));
    expect(screen.getByText('Added')).toBeInTheDocument();
    expect(screen.getByText('Removed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save permissions' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT')!.init.body))).toEqual({ version: 4, grant: ['users.view'], deny: ['inventory.view'] });
  });
});

describe('RolesPage', () => {
  const list = [role({ id: 'r1', name: 'Super Admin', isLocked: true }), role({ id: 'r2', name: 'Cashier', isCustomized: true })];
  const routes = { 'GET /api/v1/roles': () => envelope(list, { meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 } }), 'GET /api/v1/permissions': () => envelope(permissions) };

  it('lets a Super Admin select every permission for a system role, but not edit Super Admin', async () => {
    const { fn, calls } = routeFetch({ ...routes, 'PATCH /api/v1/roles/r2': () => envelope({}) });
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<RolesPage />);
    expect(await screen.findByRole('button', { name: 'View Super Admin' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset Cashier to default' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Cashier' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Select all' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'PATCH')!.init.body))).toEqual({ permissionKeys: permissions.map((p) => p.key) });
  });

  it('keeps system roles view-only for other administrators', async () => {
    session.missing.add('platform.access.manage');
    vi.stubGlobal('fetch', routeFetch(routes).fn);
    renderWithProviders(<RolesPage />);
    expect(await screen.findByRole('button', { name: 'View Cashier' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reset/ })).not.toBeInTheDocument();
  });
});
