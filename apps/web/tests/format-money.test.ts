import { describe, expect, it } from 'vitest';
import { formatMoney } from '@/lib/utils';

describe('formatMoney', () => {
  it('formats monetary amounts with thousands separators and exactly 2 decimal places', () => {
    expect(formatMoney('7387961.5')).toBe('7,387,961.50');
    expect(formatMoney('7387961.50')).toBe('7,387,961.50');
    expect(formatMoney('7387961.5000')).toBe('7,387,961.50');
    expect(formatMoney(7387961.5)).toBe('7,387,961.50');
    expect(formatMoney(0)).toBe('0.00');
    expect(formatMoney('0')).toBe('0.00');
    expect(formatMoney('-0.001')).toBe('0.00');
    expect(formatMoney('-1234.5')).toBe('-1,234.50');
  });

  it('rounds values with more than 2 decimal places using half-up precision', () => {
    expect(formatMoney('7387961.505')).toBe('7,387,961.51');
    expect(formatMoney('7387961.504')).toBe('7,387,961.50');
    expect(formatMoney('999.995')).toBe('1,000.00');
    expect(formatMoney('1234567890123456.789')).toBe('1,234,567,890,123,456.79');
  });

  it('handles currency prefix, commas in input, and empty values', () => {
    expect(formatMoney('7387961.5', 'LKR')).toBe('LKR 7,387,961.50');
    expect(formatMoney('7,387,961.5', 'USD')).toBe('USD 7,387,961.50');
    expect(formatMoney(null)).toBe('-');
    expect(formatMoney(undefined)).toBe('-');
    expect(formatMoney('')).toBe('-');
  });
});
