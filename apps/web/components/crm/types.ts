export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'unqualified' | 'converted';
export type CustomerType = 'individual' | 'business';
export type CustomerStatus = 'active' | 'inactive' | 'blocked' | 'archived';
export type OpportunityStatus = 'open' | 'won' | 'lost';
export type ActivityType = 'call' | 'email' | 'meeting' | 'note' | 'task';
export type CampaignChannel = 'email' | 'sms' | 'social' | 'event' | 'print' | 'web' | 'other';
export type CampaignStatus = 'draft' | 'active' | 'completed' | 'cancelled';
export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TicketStatus = 'open' | 'in_progress' | 'waiting' | 'resolved' | 'closed';

export interface CrmDashboardSummary {
  leadsByStatus: Record<string, number>;
  openOpportunities: {
    count: number;
    value: string;
    weightedValue: string;
  };
  openTickets: number;
  overdueTickets: number;
  myOpenTasks: number;
  myOverdueTasks: number;
  activeCustomers: number;
}

export interface CrmCodeName {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  version: number;
}

export interface CrmPipelineStage {
  id: string;
  name: string;
  position: number;
  probability: string;
  isActive: boolean;
  version: number;
}

export interface CrmPipeline {
  id: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
  version: number;
  stages: CrmPipelineStage[];
}

export interface CrmLead {
  id: string;
  leadNo: string;
  firstName: string;
  lastName: string;
  fullName: string;
  companyName: string | null;
  jobTitle: string | null;
  email: string | null;
  phone: string | null;
  source: { id: string; code: string; name: string } | null;
  campaign: { id: string; name: string } | null;
  industry: string | null;
  city: string | null;
  country: string | null;
  estimatedValue: string | null;
  status: LeadStatus;
  statusReason: string | null;
  score: number;
  scoreDetail: unknown;
  ownerId: string | null;
  branchId: string | null;
  notes: string | null;
  convertedCustomer: { id: string; customerCode: string; name: string } | null;
  convertedOpportunityId: string | null;
  convertedAt: string | null;
  version: number;
  createdAt: string;
}

export interface CrmCustomerBrief {
  id: string;
  customerCode: string;
  type: CustomerType;
  name: string;
  legalName: string | null;
  status: CustomerStatus;
  email: string | null;
  phone: string | null;
  category: { id: string; code: string; name: string } | null;
  creditLimit: string;
  paymentTermsDays: number;
  ownerId: string | null;
  branchId: string | null;
  version: number;
  createdAt: string;
}

export interface CrmCustomerAddress {
  type: 'billing' | 'shipping';
  line1: string;
  line2: string | null;
  city: string;
  district: string | null;
  postalCode: string | null;
  country: string | null;
}

export interface CrmCustomerContact {
  id: string;
  name: string;
  jobTitle: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
}

export interface CrmCustomerDetail extends CrmCustomerBrief {
  website: string | null;
  registrationNo: string | null;
  taxId: string | null;
  currency: string | null;
  notes: string | null;
  sourceLeadId: string | null;
  archivedAt: string | null;
  addresses: CrmCustomerAddress[];
  contacts: CrmCustomerContact[];
}

export interface CrmOpportunity {
  id: string;
  name: string;
  status: OpportunityStatus;
  pipeline: { id: string; name: string };
  stage: { id: string; name: string; position: number };
  customer: { id: string; customerCode: string; name: string } | null;
  lead: { id: string; leadNo: string; name: string } | null;
  value: string;
  currency: string;
  expectedCloseDate: string | null;
  probability: string;
  weightedValue: string;
  ownerId: string | null;
  branchId: string | null;
  closeReason: string | null;
  closedAt: string | null;
  stageEnteredAt: string;
  version: number;
  createdAt: string;
}

export interface CrmForecast {
  count: number;
  value: string;
  weightedValue: string;
  byMonth: { month: string; count: number; value: string; weightedValue: string }[];
}

export interface CrmPipelineReport {
  pipeline: { id: string; name: string };
  stages: {
    stageId: string;
    name: string;
    position: number;
    probability: string;
    isActive: boolean;
    count: number;
    value: string;
    weightedValue: string;
  }[];
  open: { count: number; value: string; weightedValue: string };
  won: { count: number; value: string };
  lost: { count: number; value: string };
  winRatePercent: string | null;
  averageCycleDays: string | null;
}

export interface CrmActivity {
  id: string;
  type: ActivityType;
  subject: string;
  body: string | null;
  leadId: string | null;
  customerId: string | null;
  opportunityId: string | null;
  ticketId: string | null;
  ownerId: string | null;
  occurredAt: string;
  dueAt: string | null;
  reminderAt: string | null;
  completedAt: string | null;
  version: number;
  createdAt: string;
}

export interface CrmCampaign {
  id: string;
  name: string;
  channel: CampaignChannel;
  budget: string;
  actualCost: string;
  startDate: string | null;
  endDate: string | null;
  status: CampaignStatus;
  description: string | null;
  ownerId: string | null;
  version: number;
  createdAt: string;
}

export interface CrmTicket {
  id: string;
  ticketNo: string;
  customer: { id: string; customerCode: string; name: string };
  subject: string;
  description: string | null;
  priority: TicketPriority;
  status: TicketStatus;
  isComplaint: boolean;
  assigneeId: string | null;
  branchId: string | null;
  slaDueAt: string;
  slaBreached: boolean;
  resolution: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  version: number;
  createdAt: string;
}

export interface CrmTicketComment {
  id: string;
  authorId: string | null;
  body: string;
  isInternal: boolean;
  createdAt: string;
}
