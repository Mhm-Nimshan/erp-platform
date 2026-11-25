export interface TemplateDef {
  title: string;
  body: string;
  emailSubject?: string;
}

/**
 * Built-in templates. A company may override any of them (notification_templates); unknown types are rejected.
 * Placeholders: {{name}} or {{a.b}}. Only simple dotted identifiers are substituted; there is no expression syntax.
 */
export const DEFAULT_TEMPLATES: Record<string, TemplateDef> = {
  'system.test': { title: 'Test notification', body: 'Hello {{name}}, this is a test notification.' },
  'workflow.task_assigned': {
    title: 'Approval needed: {{entityLabel}}',
    body: '{{requesterName}} submitted {{entityLabel}} for your approval (step: {{stepName}}).',
  },
  'workflow.approved': { title: 'Approved: {{entityLabel}}', body: '{{entityLabel}} was approved.' },
  'workflow.rejected': {
    title: 'Rejected: {{entityLabel}}',
    body: '{{entityLabel}} was rejected by {{actorName}}. Reason: {{comment}}',
  },
  'workflow.escalated': {
    title: 'Escalated approval: {{entityLabel}}',
    body: '{{entityLabel}} (requested by {{requesterName}}) has waited too long at step "{{stepName}}" and was escalated to you.',
  },
  // --- attendance ---
  'attendance.correction_decided': {
    title: 'Attendance correction {{outcome}}: {{date}}',
    body: 'Your attendance correction {{correctionNo}} for {{date}} was {{outcome}}.',
  },
  'workflow.delegated': {
    title: 'Approval delegated to you: {{entityLabel}}',
    body: '{{actorName}} delegated the approval of {{entityLabel}} to you (step: {{stepName}}).',
  },
  // --- crm ---
  'crm.ticket_assigned': {
    title: 'Ticket assigned: {{ticketNo}}',
    body: '{{actorName}} assigned you support ticket {{ticketNo}} ({{priority}}): {{subject}}. Due {{slaDueAt}}.',
  },
  'crm.ticket_comment': {
    title: 'New comment on {{ticketNo}}',
    body: '{{actorName}} commented on ticket {{ticketNo}}: {{subject}}',
  },
  'crm.task_assigned': {
    title: 'Task assigned: {{subject}}',
    body: '{{actorName}} assigned you a task: {{subject}}. Due {{dueAt}}.',
  },
  'crm.task_reminder': {
    title: 'Reminder: {{subject}}',
    body: 'Your {{activityType}} "{{subject}}" is due {{dueAt}}.',
  },
  'crm.lead_assigned': {
    title: 'Lead assigned: {{leadNo}}',
    body: '{{actorName}} assigned you the lead {{leadNo}} ({{leadName}}).',
  },
  // --- recruitment ---
  'recruitment.interview_scheduled': {
    title: 'Interview scheduled: {{candidateName}}',
    body: 'You are on the panel for {{candidateName}} ({{vacancyTitle}}) on {{scheduledAt}} ({{mode}}, {{location}}).',
    emailSubject: 'Interview scheduled: {{candidateName}}',
  },
  'recruitment.interview_cancelled': {
    title: 'Interview cancelled: {{candidateName}}',
    body: 'The interview for {{candidateName}} ({{vacancyTitle}}) planned for {{scheduledAt}} was cancelled.',
  },
  'recruitment.stage_changed': {
    title: 'Candidate moved: {{candidateName}}',
    body: '{{candidateName}} moved from {{fromStage}} to {{toStage}} for {{vacancyTitle}} ({{vacancyNo}}).',
  },
  // --- performance ---
  'performance.self_assessment_due': {
    title: 'Self assessment due: {{cycleName}}',
    body: 'Your self assessment for "{{cycleName}}" ({{appraisalNo}}) is due on {{dueDate}}. Please complete and submit it.',
  },
  'performance.manager_assessment_due': {
    title: 'Manager assessment due: {{employeeName}}',
    body: 'The assessment of {{employeeName}} for "{{cycleName}}" ({{appraisalNo}}) is due on {{dueDate}}.',
  },
  'performance.appraisal_finalized': {
    title: 'Your appraisal is ready: {{cycleName}}',
    body: 'Your appraisal {{appraisalNo}} for "{{cycleName}}" has been finalised. Please review it and acknowledge it.',
  },
  'performance.feedback_requested': {
    title: 'Feedback requested about {{subjectName}}',
    body: '{{requesterName}} asked you for feedback about {{subjectName}} ({{cycleName}}). {{anonymityNote}}',
  },
  // --- inventory ---
  'inventory.low_stock': {
    title: 'Low stock: {{productName}}',
    body: '{{productName}} ({{sku}}) is down to {{qtyOnHand}} at {{warehouse}}; the reorder level is {{reorderLevel}}.',
  },
};

export const NOTIFICATION_TYPES = Object.keys(DEFAULT_TEMPLATES);

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g;

function lookup(vars: Record<string, unknown>, path: string): string {
  let cur: unknown = vars;
  for (const key of path.split('.')) {
    if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, key)) return '';
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur === null || cur === undefined ? '' : String(cur);
}

/** Substitutes placeholders with plain strings. Unknown placeholders render as empty. */
export function renderTemplate(template: string, vars: Record<string, unknown>): string {
  return template.replace(PLACEHOLDER, (_m, path: string) => lookup(vars, path));
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
