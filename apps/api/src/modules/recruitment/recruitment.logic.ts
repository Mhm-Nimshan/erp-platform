import { BadRequestException } from '@nestjs/common';

export const STAGE_KINDS = ['initial', 'in_progress', 'hired', 'rejected'] as const;
export type StageKind = (typeof STAGE_KINDS)[number];

export const VACANCY_STATUSES = ['draft', 'pending_approval', 'open', 'on_hold', 'closed', 'filled'] as const;
export type VacancyStatus = (typeof VACANCY_STATUSES)[number];

export const CANDIDATE_STATUSES = ['active', 'anonymised'] as const;
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];

export const CANDIDATE_SOURCES = [
  'referral',
  'job_board',
  'company_website',
  'agency',
  'walk_in',
  'social_media',
  'campus',
  'other',
] as const;
export type CandidateSource = (typeof CANDIDATE_SOURCES)[number];

export const APPLICATION_STATUSES = ['active', 'rejected', 'hired'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const INTERVIEW_MODES = ['in_person', 'phone', 'video'] as const;
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

export const INTERVIEW_STATUSES = ['scheduled', 'completed', 'cancelled'] as const;
export type InterviewStatus = (typeof INTERVIEW_STATUSES)[number];

export const FEEDBACK_RECOMMENDATIONS = ['strong_yes', 'yes', 'no', 'strong_no'] as const;
export type FeedbackRecommendation = (typeof FEEDBACK_RECOMMENDATIONS)[number];

export const FEEDBACK_STATUSES = ['draft', 'submitted'] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const OFFER_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'sent',
  'accepted',
  'declined',
  'expired',
  'cancelled',
] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export const LIVE_OFFER_STATUSES: readonly OfferStatus[] = [
  'draft',
  'pending_approval',
  'approved',
  'sent',
  'accepted',
];

export const SPECIAL_STAGE_KINDS: readonly StageKind[] = ['initial', 'hired', 'rejected'];

export interface DefaultStageSeed {
  code: string;
  name: string;
  kind: StageKind;
  position: number;
}

export const DEFAULT_STAGES: readonly DefaultStageSeed[] = [
  { code: 'applied', name: 'Applied', kind: 'initial', position: 0 },
  { code: 'screening', name: 'Screening', kind: 'in_progress', position: 1 },
  { code: 'interview', name: 'Interview', kind: 'in_progress', position: 2 },
  { code: 'offer', name: 'Offer', kind: 'in_progress', position: 3 },
  { code: 'hired', name: 'Hired', kind: 'hired', position: 4 },
  { code: 'rejected', name: 'Rejected', kind: 'rejected', position: 5 },
];

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const STAGE_CODE_RE = /^[a-z][a-z0-9_]{1,39}$/;
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const ISO_OFFSET_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
export const DECIMAL_MONEY_RE = /^\d+(\.\d{1,4})?$/;

export function validationError(field: string, message: string): BadRequestException {
  return new BadRequestException({
    code: 'VALIDATION_ERROR',
    message: 'Validation failed',
    details: [{ field, message }],
  });
}

/** Parses YYYY-MM-DD as a real UTC calendar date (rejects impossible dates such as 2026-02-30). */
export function parseCalendarDate(s: string, field: string): Date {
  if (!ISO_DATE_RE.test(s)) throw validationError(field, 'must be a date in YYYY-MM-DD format');
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
    throw validationError(field, 'is not a real calendar date');
  }
  return d;
}

/** Parses an ISO 8601 timestamp with an explicit offset (Z or ±HH:MM). */
export function parseOffsetTimestamp(s: string, field: string): Date {
  if (!ISO_OFFSET_TS_RE.test(s)) {
    throw validationError(field, 'must be an ISO 8601 timestamp with an explicit timezone offset (e.g. Z or +05:30)');
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw validationError(field, 'is not a valid timestamp');
  return d;
}

export function formatIsoDate(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export function todayInTimezone(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Normalises candidate email for case-insensitive duplicate matching. */
export function normalizeEmail(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Normalises candidate phone numbers to digits-only international form (no leading `+`) using the
 * company's `recruitment.defaultCountryCallingCode` setting for national-format numbers.
 *
 * Examples (defaultCountryCallingCode = "94"):
 * - "+94 77-123-4567" -> "94771234567"
 * - "0094 77 123 4567" -> "94771234567"
 * - "077 123 4567" -> "94771234567"
 * - "771234567" -> "94771234567"
 * - "+1 (415) 555-0199" -> "14155550199"
 */
export function normalizePhone(raw: string | null | undefined, defaultCountryCallingCode: string): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const cc = defaultCountryCallingCode.replace(/\D/g, '');
  const compact = trimmed.replace(/[\s().-]/g, '');
  if (!compact) return null;

  let digits: string;
  if (compact.startsWith('+')) {
    digits = compact.slice(1).replace(/\D/g, '');
  } else if (compact.startsWith('00')) {
    digits = compact.slice(2).replace(/\D/g, '');
  } else if (compact.startsWith('0')) {
    const national = compact.replace(/^0+/, '').replace(/\D/g, '');
    digits = national ? `${cc}${national}` : '';
  } else {
    const rawDigits = compact.replace(/\D/g, '');
    if (!rawDigits) return null;
    if (cc && rawDigits.startsWith(cc) && rawDigits.length >= cc.length + 7) {
      digits = rawDigits;
    } else {
      digits = `${cc}${rawDigits}`;
    }
  }

  return digits.length > 0 ? digits : null;
}

/**
 * Adds `retentionMonths` calendar months to `fromIsoDate` (YYYY-MM-DD), clamping to the target month's
 * last valid day (e.g. 2026-01-31 + 1 month -> 2026-02-28).
 */
export function calculateRetentionDate(fromIsoDate: string, retentionMonths: number): string {
  const parts = fromIsoDate.split('-').map(Number);
  const year = parts[0]!;
  const month = parts[1]!; // 1..12
  const day = parts[2]!;
  const totalMonths = year * 12 + (month - 1) + retentionMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function isRetentionDue(retentionUntilIso: string | null, todayIso: string): boolean {
  if (!retentionUntilIso) return false;
  return retentionUntilIso <= todayIso;
}

const VACANCY_TRANSITIONS: Record<VacancyStatus, readonly VacancyStatus[]> = {
  draft: ['pending_approval', 'open', 'closed'],
  pending_approval: ['open', 'draft'],
  open: ['on_hold', 'closed', 'filled'],
  on_hold: ['open', 'closed'],
  closed: [],
  filled: [],
};

export function canTransitionVacancy(from: VacancyStatus, to: VacancyStatus): boolean {
  return VACANCY_TRANSITIONS[from].includes(to);
}

export type StageMoveCheck = { ok: true } | { ok: false; code: string; message: string };

/**
 * Enforces explicit stage transition rules for manual stage moves:
 * - Only active applications may move.
 * - Cannot move to the same stage.
 * - Cannot manually move to `hired` (must hire via accepted job offer) or `rejected` (must use reject endpoint).
 */
export function validateStageMove(
  applicationStatus: ApplicationStatus,
  currentStageId: string,
  targetStage: { id: string; kind: StageKind; isActive: boolean },
): StageMoveCheck {
  if (applicationStatus !== 'active') {
    return { ok: false, code: 'APPLICATION_CLOSED', message: `Cannot move a ${applicationStatus} application` };
  }
  if (!targetStage.isActive) {
    return { ok: false, code: 'STAGE_INACTIVE', message: 'Target stage is inactive' };
  }
  if (targetStage.id === currentStageId) {
    return { ok: false, code: 'SAME_STAGE', message: 'Application is already in that stage' };
  }
  if (targetStage.kind === 'hired') {
    return { ok: false, code: 'USE_HIRE_FLOW', message: 'Hiring must be completed through an accepted job offer' };
  }
  if (targetStage.kind === 'rejected') {
    return { ok: false, code: 'USE_REJECT_FLOW', message: 'Use the reject action to move an application to rejected' };
  }
  return { ok: true };
}

export interface FunnelStageInput {
  id: string;
  code: string;
  name: string;
  kind: StageKind;
  position: number;
  isActive: boolean;
}

export interface FunnelApplicationInput {
  id: string;
  stageId: string;
  status: ApplicationStatus;
  candidateSource: CandidateSource;
}

export interface FunnelHistoryInput {
  applicationId: string;
  toStageId: string;
}

export interface FunnelVacancyInput {
  status: VacancyStatus;
  headcount: number;
  filledCount: number;
}

export interface FunnelStageRow {
  stageId: string;
  code: string;
  name: string;
  kind: StageKind;
  position: number;
  currentCount: number;
  reachedCount: number;
  conversionRate: string;
}

export interface FunnelSourceRow {
  source: CandidateSource;
  applications: number;
  active: number;
  hired: number;
  rejected: number;
  hireRate: string;
}

export interface PipelineFunnelReport {
  summary: {
    totalVacancies: number;
    openVacancies: number;
    totalHeadcount: number;
    totalFilled: number;
    totalApplications: number;
    activeApplications: number;
    hiredApplications: number;
    rejectedApplications: number;
    overallHireRate: string;
  };
  stages: FunnelStageRow[];
  sources: FunnelSourceRow[];
}

function pct(numerator: number, denominator: number): string {
  if (denominator <= 0) return '0.00';
  return ((numerator / denominator) * 100).toFixed(2);
}

/** Pure funnel and source conversion calculation for `GET /recruitment/reports/funnel`. */
export function computePipelineFunnel(
  vacancies: readonly FunnelVacancyInput[],
  stages: readonly FunnelStageInput[],
  applications: readonly FunnelApplicationInput[],
  history: readonly FunnelHistoryInput[],
): PipelineFunnelReport {
  const totalApplications = applications.length;
  const activeApplications = applications.filter((a) => a.status === 'active').length;
  const hiredApplications = applications.filter((a) => a.status === 'hired').length;
  const rejectedApplications = applications.filter((a) => a.status === 'rejected').length;

  const currentByStage = new Map<string, number>();
  for (const app of applications) {
    currentByStage.set(app.stageId, (currentByStage.get(app.stageId) ?? 0) + 1);
  }

  const reachedByStage = new Map<string, Set<string>>();
  for (const h of history) {
    let set = reachedByStage.get(h.toStageId);
    if (!set) {
      set = new Set<string>();
      reachedByStage.set(h.toStageId, set);
    }
    set.add(h.applicationId);
  }

  const sortedStages = [...stages].sort((a, b) => a.position - b.position || a.code.localeCompare(b.code));
  const stageRows: FunnelStageRow[] = sortedStages.map((s) => {
    const reached = reachedByStage.get(s.id)?.size ?? 0;
    return {
      stageId: s.id,
      code: s.code,
      name: s.name,
      kind: s.kind,
      position: s.position,
      currentCount: currentByStage.get(s.id) ?? 0,
      reachedCount: reached,
      conversionRate: pct(reached, totalApplications),
    };
  });

  const sourceMap = new Map<CandidateSource, { applications: number; active: number; hired: number; rejected: number }>();
  for (const app of applications) {
    let entry = sourceMap.get(app.candidateSource);
    if (!entry) {
      entry = { applications: 0, active: 0, hired: 0, rejected: 0 };
      sourceMap.set(app.candidateSource, entry);
    }
    entry.applications++;
    if (app.status === 'active') entry.active++;
    else if (app.status === 'hired') entry.hired++;
    else if (app.status === 'rejected') entry.rejected++;
  }

  const sources: FunnelSourceRow[] = [...sourceMap.entries()]
    .sort((a, b) => b[1].applications - a[1].applications || a[0].localeCompare(b[0]))
    .map(([source, counts]) => ({
      source,
      ...counts,
      hireRate: pct(counts.hired, counts.applications),
    }));

  return {
    summary: {
      totalVacancies: vacancies.length,
      openVacancies: vacancies.filter((v) => v.status === 'open').length,
      totalHeadcount: vacancies.reduce((sum, v) => sum + v.headcount, 0),
      totalFilled: vacancies.reduce((sum, v) => sum + v.filledCount, 0),
      totalApplications,
      activeApplications,
      hiredApplications,
      rejectedApplications,
      overallHireRate: pct(hiredApplications, totalApplications),
    },
    stages: stageRows,
    sources,
  };
}
