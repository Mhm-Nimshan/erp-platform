import { z } from 'zod';

export interface SettingDefinition {
  schema: z.ZodType;
  default: unknown;
  description: string;
}

/**
 * Every company setting is declared here with a validator and a default. Unknown keys are rejected, so
 * configuration can never drift into untyped free-form data. Statutory rates (EPF/ETF/tax) are NOT settings:
 * they are effective-dated rule tables owned by the payroll and finance modules.
 */
export const SETTING_DEFINITIONS: Record<string, SettingDefinition> = {
  'regional.dateFormat': { schema: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']), default: 'DD/MM/YYYY', description: 'How dates are displayed' },
  'regional.numberFormat': { schema: z.enum(['1,234.56', '1.234,56', '1 234,56']), default: '1,234.56', description: 'Thousands and decimal separators' },
  'regional.weekStartsOn': { schema: z.enum(['monday', 'sunday', 'saturday']), default: 'monday', description: 'First day of the week in calendars' },
  'leave.weekendDays': {
    schema: z
      .array(z.enum(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']))
      .max(3)
      .refine((d) => new Set(d).size === d.length, 'weekend days must be unique'),
    default: ['saturday', 'sunday'],
    description: 'Days of the week that do not count as leave days',
  },
  'finance.fiscalYearStartMonth': { schema: z.number().int().min(1).max(12), default: 1, description: 'Month the financial year starts (1-12)' },
  'inventory.allowNegativeStock': { schema: z.boolean(), default: false, description: 'Allow stock to go below zero' },
  'pos.maxCashierDiscountPercent': { schema: z.number().min(0).max(100), default: 10, description: 'Largest discount a cashier may give without override permission (%)' },
  // --- attendance ---
  'attendance.correctionWindowDays': { schema: z.number().int().min(1).max(366), default: 31, description: 'How many days back an attendance correction may be requested' },
  'attendance.clockSkewMinutes': { schema: z.number().int().min(0).max(60), default: 5, description: 'Minutes a punch timestamp may lie in the future (device clock drift)' },
  'security.mfaRequired': { schema: z.boolean(), default: false, description: 'Require multi-factor authentication for all users' },
  // --- crm ---
  'crm.ticketSlaHours': {
    schema: z.object({ low: z.number().int().min(1).max(8760), medium: z.number().int().min(1).max(8760), high: z.number().int().min(1).max(8760), urgent: z.number().int().min(1).max(8760) }).strict(),
    default: { low: 72, medium: 48, high: 24, urgent: 4 },
    description: 'Support ticket resolution target in hours, per priority (calendar hours)',
  },
  'crm.leadDuplicateCheck': { schema: z.boolean(), default: true, description: 'Refuse new leads that look like existing leads or customers unless explicitly overridden' },
  // --- recruitment ---
  'recruitment.defaultCountryCallingCode': { schema: z.string().regex(/^[1-9][0-9]{0,3}$/), default: '94', description: 'Country calling code (digits only) assumed for candidate phone numbers written in national format, used for duplicate detection' },
  'recruitment.candidateRetentionMonths': { schema: z.number().int().min(1).max(120), default: 24, description: 'Months a candidate who gave consent is kept before they become due for anonymisation' },
  // --- performance ---
  'performance.reminderLeadDays': { schema: z.number().int().min(0).max(30), default: 3, description: 'Days before an appraisal due date when reminders start' },
  'performance.reminderIntervalDays': { schema: z.number().int().min(1).max(30), default: 3, description: 'Minimum days between two reminders for the same appraisal' },
  'performance.anonymousMinResponses': { schema: z.number().int().min(1).max(20), default: 3, description: 'Anonymous 360 feedback is shown only once this many responses exist' },
  // --- inventory ---
  'inventory.lowStockNotifyUserIds': {
    schema: z.array(z.string().uuid()).max(50).refine((d) => new Set(d).size === d.length, 'user ids must be unique'),
    default: [],
    description: 'Users notified when stock falls to its reorder level',
  },
  // --- payroll ---
  'payroll.workingDaysPerMonth': { schema: z.number().int().min(1).max(31), default: 22, description: 'Default working days per month used for daily/hourly rate calculation' },
  'payroll.overtimeRateMultiplier': { schema: z.number().min(1).max(5), default: 1.5, description: 'Default overtime hourly pay multiplier' },
  // --- procurement ---
  'procurement.threeWayMatchTolerancePercent': { schema: z.number().min(0).max(20), default: 2, description: 'Allowed percentage variance between PO/GRN and supplier invoice before flagging mismatch' },
  // --- pos ---
  'pos.loyaltyPointsPerUnit': { schema: z.number().min(0).max(100), default: 0.01, description: 'Loyalty points earned per currency unit spent on POS sales' },
  // --- manufacturing ---
  'manufacturing.defaultMarginPercent': { schema: z.number().min(0).max(1000), default: 20, description: 'Default manufacturing profit margin percentage applied to new BOMs and work orders' },
};

export const SETTING_KEYS = Object.keys(SETTING_DEFINITIONS);
