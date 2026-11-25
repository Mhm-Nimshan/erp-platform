import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginForm, safeNext } from '@/app/login/login-form';
import type { Profile } from '@/lib/types';
import { envelope, errorEnvelope, renderWithProviders, routeFetch } from './utils';

const replace = vi.fn();
let search = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

const profile = (companies: { id: string; name: string }[], active = companies[0]!.id): Profile => ({
  user: { id: 'u1', email: 'hr@demo.invalid', fullName: 'Demo HR', mfaEnabled: false },
  companies,
  activeCompanyId: active,
  permissions: ['employees.view'],
  branchIds: null,
});

beforeEach(() => {
  replace.mockClear();
  search = '';
});

describe('LoginForm', () => {
  it('validates required fields before calling the API', async () => {
    const { fn, calls } = routeFetch({});
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<LoginForm />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('rejects a malformed email', async () => {
    vi.stubGlobal('fetch', routeFetch({}).fn);
    renderWithProviders(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/Email/), 'not-an-email');
    await userEvent.type(screen.getByLabelText(/Password/), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
  });

  it('shows a generic message for bad credentials and does not navigate', async () => {
    vi.stubGlobal('fetch', routeFetch({ 'POST /api/v1/auth/login': () => errorEnvelope(401, 'UNAUTHENTICATED', 'Invalid email or password') }).fn);
    renderWithProviders(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/Email/), 'hr@demo.invalid');
    await userEvent.type(screen.getByLabelText(/Password/), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    expect(replace).not.toHaveBeenCalled();
  });

  it('signs in and goes to the dashboard for a single-company user', async () => {
    const { fn, calls } = routeFetch({ 'POST /api/v1/auth/login': () => envelope(profile([{ id: 'c1', name: 'Demo Retail' }])) });
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/Email/), 'hr@demo.invalid');
    await userEvent.type(screen.getByLabelText(/Password/), 'correct horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ email: 'hr@demo.invalid', password: 'correct horse battery' });
  });

  it('lets a multi-company user choose the company, switching when it differs from the default', async () => {
    const companies = [{ id: 'c1', name: 'Demo Retail' }, { id: 'c2', name: 'Demo Services' }];
    const { fn, calls } = routeFetch({
      'POST /api/v1/auth/login': () => envelope(profile(companies)),
      'POST /api/v1/auth/switch-company': () => envelope(profile(companies, 'c2')),
    });
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/Email/), 'admin@demo.invalid');
    await userEvent.type(screen.getByLabelText(/Password/), 'correct horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await userEvent.selectOptions(await screen.findByLabelText('Company'), 'c2');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ companyId: 'c2' });
  });

  it('returns to the page the user came from', async () => {
    search = 'next=%2Femployees%3Fstatus%3Dactive';
    vi.stubGlobal('fetch', routeFetch({ 'POST /api/v1/auth/login': () => envelope(profile([{ id: 'c1', name: 'A' }])) }).fn);
    renderWithProviders(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/Email/), 'hr@demo.invalid');
    await userEvent.type(screen.getByLabelText(/Password/), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/employees?status=active'));
  });

  it('tells the user when they are rate limited', async () => {
    vi.stubGlobal('fetch', routeFetch({ 'POST /api/v1/auth/login': () => errorEnvelope(429, 'RATE_LIMITED', 'Too many requests') }).fn);
    renderWithProviders(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/Email/), 'hr@demo.invalid');
    await userEvent.type(screen.getByLabelText(/Password/), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts');
  });
});

describe('safeNext', () => {
  it('only accepts same-origin relative paths', () => {
    expect(safeNext('/employees')).toBe('/employees');
    expect(safeNext(null)).toBe('/dashboard');
    expect(safeNext('https://evil.example')).toBe('/dashboard');
    expect(safeNext('//evil.example')).toBe('/dashboard');
    expect(safeNext('/\\evil.example')).toBe('/dashboard');
    expect(safeNext('/login')).toBe('/dashboard');
  });
});
