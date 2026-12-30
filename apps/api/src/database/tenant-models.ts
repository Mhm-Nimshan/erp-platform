/**
 * Prisma models that hold tenant data (they have a `companyId` column) and are therefore scoped to the active company
 * by PrismaService.withTenant.
 *
 * MySQL/MariaDB have no row level security, so this list IS the tenant boundary. `tenant-models.spec.ts` fails the
 * build if a model with a `companyId` column is neither listed here nor explicitly exempted below.
 */
export const TENANT_MODELS: ReadonlySet<string> = new Set([
  'ApplicationStageHistory', 'AttendanceCorrection', 'AttendancePunch', 'AttendanceRecord', 'AuditChainHead',
  'AuditLog', 'Barcode', 'BillOfMaterial', 'BomCostItem', 'BomLine', 'Branch', 'Candidate', 'CrmActivity',
  'CrmCampaign', 'CrmCampaignMember', 'CrmCustomer', 'CrmCustomerAddress', 'CrmCustomerCategory',
  'CrmCustomerContact', 'CrmLead', 'CrmLeadHistory', 'CrmLeadSource', 'CrmOpportunity', 'CrmOpportunityHistory',
  'CrmPipeline', 'CrmPipelineStage', 'CrmScoringRule', 'CrmTicket', 'CrmTicketComment', 'CrmTicketHistory',
  'Department', 'Designation', 'Document', 'EmergencyContact', 'Employee', 'EmployeeAddress', 'EmployeeSalary',
  'EmploymentHistory', 'FinAllocation', 'FinBankAccount', 'FinBankTransaction', 'FinCheque', 'FinChequeBook', 'FinPayment', 'FinReconciliation', 'FinStatementLine',
  'FinSubledgerDoc', 'FinTaxCode', 'FinishedGoodsBatch', 'FiscalPeriod', 'FiscalYear', 'GlAccount', 'GlAccountCategory',
  'GoodsReceivedNote', 'GoodsReceivedNoteLine', 'Holiday', 'Interview', 'InterviewFeedback', 'InterviewPanelMember',
  'JobGrade', 'JobOffer', 'JournalEntry', 'JournalLine', 'LeaveLedger', 'LeaveRequest', 'LeaveType', 'LoyaltyLedger',
  'ManufacturingTransfer', 'MaterialConversion', 'MaterialConversionLine', 'MaterialConversionRule',
  'MaterialGroup', 'MaterialGroupMember', 'MfgCapacityCalendar', 'MfgConfigVersion', 'MfgCustomField', 'MfgDepartment',
  'MfgIncentiveEntry', 'MfgIncentiveSlab', 'MfgStage', 'MfgStatusConfig', 'MfgTargetRule', 'MfgTeam', 'MfgTeamMember',
  'MfgWorkflowTemplate', 'MfgWorkflowTemplateStage', 'Notification', 'NotificationPreference',
  'NotificationTemplate', 'NumberSequence',
  'NumberSequenceConfig', 'PayrollItem', 'PayrollRun', 'PerfAppraisal', 'PerfAppraisalHistory',
  'PerfAppraisalRating', 'PerfCompetency', 'PerfCycle', 'PerfCycleCompetency', 'PerfFeedback', 'PerfGoal', 'PerfKpi',
  'PerfRatingLevel', 'PosCashMovement', 'PosPayment', 'PosReceiptTemplate', 'PosRefund', 'PosRegister', 'PosSale',
  'PosSaleLine', 'PosShift', 'PostingFailure', 'PostingRule', 'Product', 'ProductCategory', 'ProductVariant',
  'Project', 'ProjectBudgetLine', 'ProjectCostEntry', 'ProjectCostRate', 'ProjectExpense', 'ProjectMember',
  'ProjectMilestone', 'ProjectTask', 'ProjectTaskComment', 'ProjectTaskDependency', 'PurchaseOrder',
  'PurchaseOrderLine', 'PurchaseRequisition', 'PurchaseRequisitionLine', 'PurchaseReturn', 'PurchaseReturnLine',
  'QcChecklistTemplate', 'QcInspection', 'RecruitmentApplication', 'RecruitmentStage', 'ReorderLevel', 'ReportExecution',
  'ReworkOrder', 'Rfq', 'Role', 'SalaryComponent',
  'SalaryStructure', 'SalaryStructureLine', 'SalesCreditNote', 'SalesDelivery', 'SalesDeliveryLine', 'SalesInvoice',
  'SalesInvoiceLine', 'SalesOrder', 'SalesOrderLine', 'SalesPayment', 'SalesQuotation', 'SalesQuotationLine',
  'ScheduledReport', 'Setting', 'Shift', 'ShiftAssignment', 'StatutoryRule', 'StockAdjustment',
  'StockAdjustmentLine', 'StockBalance', 'StockFifoLayer', 'StockLedger', 'StockReservation', 'StockTransfer', 'StockTransferLine',
  'Supplier', 'SupplierContact', 'SupplierInvoice', 'SupplierInvoiceLine', 'SupplierPayment', 'SupplierQuotation',
  'Team', 'TimeEntry', 'Timesheet', 'TrainingRecord', 'Unit', 'UnitConversion', 'UserPermissionOverride', 'Vacancy', 'Warehouse',
  'WarehouseLocation', 'WorkOrder', 'WorkOrderAssignment', 'WorkOrderCost', 'WorkOrderMaterial', 'WorkOrderProgressLog',
  'WorkOrderStage', 'WorkOrderStatusHistory', 'WorkflowAction', 'WorkflowDefinition',
  'WorkflowDelegation', 'WorkflowInstance', 'WorkflowStep', 'WorkflowTask',
]);

/**
 * Models that carry a `companyId` but are deliberately NOT scoped by withTenant: they are platform queues and
 * authentication records that are read across tenants (login, session refresh, the outbox/email workers).
 */
export const TENANT_EXEMPT_MODELS: ReadonlySet<string> = new Set([
  'UserSession',
  'UserRoleAssignment',
  'NotificationDelivery',
  'OutboxEvent',
]);

/** Models whose `companyId` is nullable: `null` marks platform-level rows (system roles, platform audit events). */
export const NULLABLE_TENANT_MODELS: ReadonlySet<string> = new Set(['Role', 'AuditLog']);
