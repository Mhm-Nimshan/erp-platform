const COMMON = ['password', 'passw0rd', 'qwerty', '123456', 'letmein', 'welcome', 'admin', 'iloveyou'];

/** Returns a human readable problem, or null when acceptable. Length over composition rules (NIST 800-63B). */
export function passwordPolicyViolation(password: string, email: string): string | null {
  if (password.length < 12) return 'Password must be at least 12 characters';
  if (password.length > 128) return 'Password must be at most 128 characters';
  const lower = password.toLowerCase();
  if (COMMON.some((c) => lower.includes(c))) return 'Password is too common';
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  if (local.length >= 4 && lower.includes(local)) return 'Password must not contain your email name';
  if (new Set(password).size < 5) return 'Password is too repetitive';
  return null;
}
