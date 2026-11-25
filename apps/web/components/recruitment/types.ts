export const EMPLOYMENT_TYPES = ['permanent', 'contract', 'probation', 'intern', 'part_time'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const VACANCY_STATUSES = ['draft', 'pending_approval', 'open', 'on_hold', 'closed', 'filled'] as const;
export type VacancyStatus = (typeof VACANCY_STATUSES)[number];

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

export const INTERVIEW_MODES = ['in_person', 'phone', 'video'] as const;
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

export const FEEDBACK_RECOMMENDATIONS = ['strong_yes', 'yes', 'no', 'strong_no'] as const;
export type FeedbackRecommendation = (typeof FEEDBACK_RECOMMENDATIONS)[number];

export type StageKind = 'initial' | 'in_progress' | 'hired' | 'rejected';

export interface RecruitmentStage {
  id: string;
  code: string;
  name: string;
  kind: StageKind;
  position: number;
  isActive: boolean;
  version: number;
}

export interface Vacancy {
  id: string;
  vacancyNo: string;
  title: string;
  departmentId: string;
  department: { id: string; code: string; name: string } | null;
  designationId: string;
  designation: { id: string; code: string; name: string } | null;
  branchId: string;
  branch: { id: string; code: string; name: string } | null;
  hiringManagerId: string | null;
  hiringManager: { id: string; employeeNo: string; fullName: string } | null;
  headcount: number;
  filledCount: number;
  remainingSlots: number;
  employmentType: EmploymentType;
  description: string | null;
  status: VacancyStatus;
  openedAt: string | null;
  closedAt: string | null;
  closeReason: string | null;
  version: number;
  createdAt: string;
}

export interface Candidate {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  source: CandidateSource;
  sourceDetail: string | null;
  currentEmployer: string | null;
  notes: string | null;
  consentGiven: boolean;
  consentAt: string | null;
  retentionUntil: string | null;
  status: 'active' | 'anonymised';
  anonymisedAt: string | null;
  version: number;
  createdAt: string;
}

export interface Application {
  id: string;
  candidateId: string;
  candidate: { id: string; fullName: string; source: CandidateSource; status: string };
  vacancyId: string;
  vacancy: { id: string; vacancyNo: string; title: string; branchId: string; status: VacancyStatus };
  stageId: string;
  stage: { id: string; code: string; name: string; kind: StageKind; position: number };
  status: 'active' | 'rejected' | 'hired';
  rejectionReason: string | null;
  notes: string | null;
  appliedAt: string;
  decidedAt: string | null;
  hiredEmployeeId: string | null;
  version: number;
}

export interface Interview {
  id: string;
  applicationId: string;
  candidate: { id: string; fullName: string };
  vacancy: { id: string; vacancyNo: string; title: string; branchId: string };
  scheduledAt: string;
  durationMinutes: number;
  mode: InterviewMode;
  location: string | null;
  status: 'scheduled' | 'completed' | 'cancelled';
  panel: { employeeId: string; employeeNo: string | null; fullName: string | null }[];
  feedbackCount: number;
  submittedFeedbackCount: number;
  version: number;
}

export interface JobOffer {
  id: string;
  applicationId: string;
  candidate: { id: string; fullName: string };
  vacancy: { id: string; vacancyNo: string; title: string; branchId: string };
  offeredSalary: string;
  currency: string;
  startDate: string | null;
  expiryDate: string | null;
  notes: string | null;
  status: 'draft' | 'pending_approval' | 'approved' | 'sent' | 'accepted' | 'declined' | 'expired' | 'cancelled';
  sentAt: string | null;
  respondedAt: string | null;
  declineReason: string | null;
  hiredEmployeeId: string | null;
  hiredAt: string | null;
  version: number;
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
  stages: {
    stageId: string;
    code: string;
    name: string;
    kind: StageKind;
    position: number;
    currentCount: number;
    reachedCount: number;
    conversionRate: string;
  }[];
  sources: {
    source: CandidateSource;
    applications: number;
    active: number;
    hired: number;
    rejected: number;
    hireRate: string;
  }[];
}
