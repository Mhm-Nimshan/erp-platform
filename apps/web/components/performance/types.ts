export const GOAL_STATUSES = ['not_started', 'in_progress', 'achieved', 'missed', 'cancelled'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const TRAINING_STATUSES = ['planned', 'in_progress', 'completed', 'cancelled'] as const;
export type TrainingStatus = (typeof TRAINING_STATUSES)[number];

export const APPRAISAL_STATUSES = ['draft', 'self_submitted', 'manager_submitted', 'calibrated', 'finalized', 'acknowledged'] as const;
export type AppraisalStatus = (typeof APPRAISAL_STATUSES)[number];

export interface RatingLevel {
  value: number;
  label: string;
  description: string | null;
}

export interface RatingScale {
  levels: RatingLevel[];
}

export interface PerfCompetency {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  version: number;
}

export interface PerfKpi {
  id: string;
  code: string;
  name: string;
  unit: string;
  targetType: 'higher_better' | 'lower_better' | 'target';
  description: string | null;
  isActive: boolean;
  version: number;
}

export interface PerfCycle {
  id: string;
  name: string;
  periodStart: string;
  periodEnd: string;
  status: 'draft' | 'open' | 'closed';
  selfDueDate: string | null;
  managerDueDate: string | null;
  goalsShare: string;
  competencies: { competencyId: string; code: string; name: string; weight: string }[];
  appraisalsCount: number;
  openedAt: string | null;
  closedAt: string | null;
  version: number;
}

export interface CycleReport {
  cycle: {
    id: string;
    name: string;
    status: string;
    periodStart: string;
    periodEnd: string;
    goalsShare: string;
  };
  total: number;
  finalizedCount: number;
  acknowledgedCount: number;
  completionRate: string;
  averageFinalScore: string | null;
  byStatus: Record<string, number>;
  ratingDistribution: { value: number; label: string; count: number }[];
}

export interface PerfGoal {
  id: string;
  cycle: { id: string; name: string; status: string };
  employee: { id: string; employeeNo: string; fullName: string };
  title: string;
  description: string | null;
  weight: string;
  targetValue: string | null;
  dueDate: string;
  progressPercent: string;
  status: GoalStatus;
  kpi: { id: string; code: string; name: string; unit: string; targetType: string } | null;
  version: number;
}

export interface AppraisalRating {
  id: string;
  goalId: string | null;
  competencyId: string | null;
  rating: number;
  comment: string | null;
  weight: string;
}

export interface PerfAppraisalBrief {
  id: string;
  appraisalNo: string;
  status: AppraisalStatus;
  cycle: {
    id: string;
    name: string;
    status: string;
    periodStart: string;
    periodEnd: string;
    selfDueDate: string | null;
    managerDueDate: string | null;
    goalsShare: string;
  };
  employee: {
    id: string;
    employeeNo: string;
    fullName: string;
    branchId: string;
    departmentId: string;
  };
  selfScore: string | null;
  selfSubmittedAt: string | null;
  managerScore: string | null;
  managerSubmittedAt: string | null;
  calibratedScore: string | null;
  finalScore: string | null;
  finalRatingValue: number | null;
  finalRatingLabel: string | null;
  finalizedAt: string | null;
  acknowledgedAt: string | null;
  version: number;
}

export interface PerfAppraisalDetail extends PerfAppraisalBrief {
  selfComment: string | null;
  selfRatings: AppraisalRating[];
  managerComment: string | null;
  managerRatings: AppraisalRating[];
  calibrationNote: string | null;
  calibratedAt: string | null;
  finalSummary: string | null;
  ackComment: string | null;
  goals: { id: string; title: string; weight: string; progressPercent: string; status: string; dueDate: string }[];
  competencies: { competencyId: string; code: string; name: string; weight: string }[];
}

export interface PerfFeedback {
  id: string | null;
  cycle: { id: string; name: string; status: string };
  subject: { id: string; employeeNo: string; fullName: string };
  reviewer: { id: string; employeeNo: string; fullName: string } | null;
  isAnonymous: boolean;
  status: 'requested' | 'submitted' | 'declined';
  dueDate: string | null;
  rating: number | null;
  strengths: string | null;
  improvements: string | null;
  respondedAt: string | null;
  createdAt: string | null;
}

export interface TrainingRecord {
  id: string;
  recordNo: string;
  employee: { id: string; employeeNo: string; fullName: string };
  course: string;
  provider: string | null;
  startDate: string;
  endDate: string | null;
  status: TrainingStatus;
  hours: string | null;
  notes: string | null;
  source: string;
  version: number;
}
