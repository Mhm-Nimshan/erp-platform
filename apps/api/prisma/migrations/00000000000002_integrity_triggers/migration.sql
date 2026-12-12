-- Database-level guards that PostgreSQL enforced with plpgsql triggers, exclusion constraints and GRANT/REVOKE,
-- re-implemented as MySQL 8 / MariaDB 10.6+ triggers. Each trigger raises SQLSTATE '45000' with the same machine
-- readable codes the application and tests look for (e.g. "JOURNAL_IMMUTABLE: ...").
--
-- Needs the TRIGGER privilege. If the server has binary logging enabled and the user lacks SUPER, MySQL refuses to
-- create triggers unless log_bin_trust_function_creators=1 (see docs/deploy-cpanel.md, "Triggers on shared hosting").
--
-- Known differences from PostgreSQL: TRUNCATE does not fire triggers, and rows removed by a foreign key CASCADE do
-- not fire them either. The application never truncates, and the cascades only remove children of deleted drafts.

-- ============================ append-only tables ============================

CREATE TRIGGER `application_stage_history_no_update` BEFORE UPDATE ON `application_stage_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'application_stage_history is append-only';
END;

CREATE TRIGGER `crm_lead_history_no_update` BEFORE UPDATE ON `crm_lead_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'crm_lead_history is append-only';
END;

CREATE TRIGGER `crm_opportunity_history_no_update` BEFORE UPDATE ON `crm_opportunity_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'crm_opportunity_history is append-only';
END;

CREATE TRIGGER `crm_ticket_comments_no_update` BEFORE UPDATE ON `crm_ticket_comments` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'crm_ticket_comments is append-only';
END;

CREATE TRIGGER `crm_ticket_history_no_update` BEFORE UPDATE ON `crm_ticket_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'crm_ticket_history is append-only';
END;

CREATE TRIGGER `employment_history_no_update` BEFORE UPDATE ON `employment_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'employment_history is append-only';
END;

CREATE TRIGGER `leave_ledger_no_update` BEFORE UPDATE ON `leave_ledger` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'leave_ledger is append-only';
END;

CREATE TRIGGER `loyalty_ledger_no_update` BEFORE UPDATE ON `loyalty_ledger` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'loyalty_ledger is append-only';
END;

CREATE TRIGGER `performance_appraisal_history_no_update` BEFORE UPDATE ON `performance_appraisal_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'performance_appraisal_history is append-only';
END;

CREATE TRIGGER `project_cost_entries_no_update` BEFORE UPDATE ON `project_cost_entries` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'project_cost_entries is append-only';
END;

CREATE TRIGGER `stock_ledger_no_update` BEFORE UPDATE ON `stock_ledger` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'stock_ledger is append-only';
END;

CREATE TRIGGER `workflow_actions_no_update` BEFORE UPDATE ON `workflow_actions` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'workflow_actions is append-only';
END;

CREATE TRIGGER `application_stage_history_no_delete` BEFORE DELETE ON `application_stage_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'application_stage_history is append-only';
END;

CREATE TRIGGER `crm_lead_history_no_delete` BEFORE DELETE ON `crm_lead_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'crm_lead_history is append-only';
END;

CREATE TRIGGER `crm_opportunity_history_no_delete` BEFORE DELETE ON `crm_opportunity_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'crm_opportunity_history is append-only';
END;

CREATE TRIGGER `crm_ticket_comments_no_delete` BEFORE DELETE ON `crm_ticket_comments` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'crm_ticket_comments is append-only';
END;

CREATE TRIGGER `crm_ticket_history_no_delete` BEFORE DELETE ON `crm_ticket_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'crm_ticket_history is append-only';
END;

CREATE TRIGGER `employment_history_no_delete` BEFORE DELETE ON `employment_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'employment_history is append-only';
END;

CREATE TRIGGER `leave_ledger_no_delete` BEFORE DELETE ON `leave_ledger` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'leave_ledger is append-only';
END;

CREATE TRIGGER `loyalty_ledger_no_delete` BEFORE DELETE ON `loyalty_ledger` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'loyalty_ledger is append-only';
END;

CREATE TRIGGER `performance_appraisal_history_no_delete` BEFORE DELETE ON `performance_appraisal_history` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'performance_appraisal_history is append-only';
END;

CREATE TRIGGER `project_cost_entries_no_delete` BEFORE DELETE ON `project_cost_entries` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'project_cost_entries is append-only';
END;

CREATE TRIGGER `stock_ledger_no_delete` BEFORE DELETE ON `stock_ledger` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'stock_ledger is append-only';
END;

CREATE TRIGGER `workflow_actions_no_delete` BEFORE DELETE ON `workflow_actions` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'workflow_actions is append-only';
END;

CREATE TRIGGER `audit_logs_no_update` BEFORE UPDATE ON `audit_logs` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only';
END;

CREATE TRIGGER `audit_logs_no_delete` BEFORE DELETE ON `audit_logs` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only';
END;

CREATE TRIGGER `fin_allocations_no_update` BEFORE UPDATE ON `fin_allocations` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fin_allocations is append-only';
END;

CREATE TRIGGER `fin_allocations_no_delete` BEFORE DELETE ON `fin_allocations` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fin_allocations is append-only';
END;

CREATE TRIGGER `attendance_punches_no_update` BEFORE UPDATE ON `attendance_punches` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'attendance_punches is append-only';
END;

CREATE TRIGGER `attendance_punches_no_delete` BEFORE DELETE ON `attendance_punches` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'attendance_punches is append-only';
END;

-- ============================ bank reconciliation ============================

CREATE TRIGGER `fin_reconciliations_guard_update` BEFORE UPDATE ON `fin_reconciliations` FOR EACH ROW
BEGIN
  IF OLD.status = 'completed' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'RECONCILIATION_COMPLETED: a completed reconciliation cannot be changed';
  END IF;
END;

CREATE TRIGGER `fin_statement_lines_guard_update` BEFORE UPDATE ON `fin_statement_lines` FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(255) DEFAULT NULL;
  IF OLD.reconciliation_id IS NOT NULL THEN
    SELECT status INTO v_status FROM fin_reconciliations WHERE id = OLD.reconciliation_id;
    IF v_status = 'completed' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'RECONCILIATION_COMPLETED: statement lines of a completed reconciliation cannot be changed';
    END IF;
  END IF;
END;

CREATE TRIGGER `fin_reconciliations_guard_delete` BEFORE DELETE ON `fin_reconciliations` FOR EACH ROW
BEGIN
  IF OLD.status = 'completed' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'RECONCILIATION_COMPLETED: a completed reconciliation cannot be changed';
  END IF;
END;

CREATE TRIGGER `fin_statement_lines_guard_delete` BEFORE DELETE ON `fin_statement_lines` FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(255) DEFAULT NULL;
  IF OLD.reconciliation_id IS NOT NULL THEN
    SELECT status INTO v_status FROM fin_reconciliations WHERE id = OLD.reconciliation_id;
    IF v_status = 'completed' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'RECONCILIATION_COMPLETED: statement lines of a completed reconciliation cannot be changed';
    END IF;
  END IF;
END;

-- ============================ finalised records ============================

CREATE TRIGGER `interview_feedback_final_guard` BEFORE UPDATE ON `interview_feedback` FOR EACH ROW
BEGIN
  IF OLD.status = 'submitted' AND (
       NEW.status <> 'submitted' OR NEW.rating <> OLD.rating OR NEW.recommendation <> OLD.recommendation
       OR NEW.interviewer_id <> OLD.interviewer_id OR NEW.interview_id <> OLD.interview_id
       OR (NEW.comments IS NOT NULL AND NOT (NEW.comments <=> OLD.comments))) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'submitted interview feedback is final';
  END IF;
END;

CREATE TRIGGER `performance_appraisal_final_guard` BEFORE UPDATE ON `performance_appraisals` FOR EACH ROW
BEGIN
  IF OLD.status IN ('finalized', 'acknowledged') AND (
       NOT (NEW.final_score <=> OLD.final_score)
       OR NOT (NEW.final_rating_value <=> OLD.final_rating_value)
       OR NOT (NEW.calibrated_score <=> OLD.calibrated_score)
       OR NOT (NEW.manager_score <=> OLD.manager_score)
       OR NOT (NEW.self_score <=> OLD.self_score)
       OR NOT (NEW.employee_id <=> OLD.employee_id)
       OR NOT (NEW.cycle_id <=> OLD.cycle_id)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a finalised appraisal cannot be changed';
  END IF;
END;

CREATE TRIGGER `sales_invoices_immutable_upd` BEFORE UPDATE ON `sales_invoices` FOR EACH ROW
BEGIN
  IF OLD.status IN ('issued', 'partially_paid', 'paid', 'voided') AND (
       NOT (NEW.customer_id <=> OLD.customer_id)
       OR NOT (NEW.subtotal <=> OLD.subtotal)
       OR NOT (NEW.tax_amount <=> OLD.tax_amount)
       OR NOT (NEW.total_amount <=> OLD.total_amount)
       OR NOT (NEW.invoice_date <=> OLD.invoice_date)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'issued sales invoices are immutable; issue a credit note instead';
  END IF;
END;

CREATE TRIGGER `payroll_items_frozen_update` BEFORE UPDATE ON `payroll_items` FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(255) DEFAULT NULL;
  SELECT status INTO v_status FROM payroll_runs WHERE id = OLD.run_id;
  IF v_status IN ('approved', 'paid') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payroll items are immutable once the payroll run is approved or paid';
  END IF;
END;

CREATE TRIGGER `payroll_items_frozen_delete` BEFORE DELETE ON `payroll_items` FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(255) DEFAULT NULL;
  SELECT status INTO v_status FROM payroll_runs WHERE id = OLD.run_id;
  IF v_status IN ('approved', 'paid') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payroll items are immutable once the payroll run is approved or paid';
  END IF;
END;

CREATE TRIGGER `time_entries_frozen_insert` BEFORE INSERT ON `time_entries` FOR EACH ROW
BEGIN
  DECLARE v_frozen INT DEFAULT 0;
  SELECT (status = 'approved' OR reversed_at IS NOT NULL) INTO v_frozen FROM timesheets WHERE id = NEW.timesheet_id;
  IF COALESCE(v_frozen, 0) = 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'time entries of an approved timesheet cannot be changed';
  END IF;
END;

CREATE TRIGGER `time_entries_frozen_update` BEFORE UPDATE ON `time_entries` FOR EACH ROW
BEGIN
  DECLARE v_frozen INT DEFAULT 0;
  SELECT (status = 'approved' OR reversed_at IS NOT NULL) INTO v_frozen FROM timesheets WHERE id = OLD.timesheet_id;
  IF COALESCE(v_frozen, 0) = 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'time entries of an approved timesheet cannot be changed';
  END IF;
END;

CREATE TRIGGER `time_entries_frozen_delete` BEFORE DELETE ON `time_entries` FOR EACH ROW
BEGIN
  DECLARE v_frozen INT DEFAULT 0;
  SELECT (status = 'approved' OR reversed_at IS NOT NULL) INTO v_frozen FROM timesheets WHERE id = OLD.timesheet_id;
  IF COALESCE(v_frozen, 0) = 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'time entries of an approved timesheet cannot be changed';
  END IF;
END;

CREATE TRIGGER `posting_rules_immutable_update` BEFORE UPDATE ON `posting_rules` FOR EACH ROW
BEGIN
  IF NOT (NEW.id <=> OLD.id)
       OR NOT (NEW.company_id <=> OLD.company_id)
       OR NOT (NEW.event_type <=> OLD.event_type)
       OR NOT (NEW.version <=> OLD.version)
       OR NOT (NEW.name <=> OLD.name)
       OR NOT (NEW.mapping <=> OLD.mapping)
       OR NOT (NEW.created_by <=> OLD.created_by)
       OR NOT (NEW.created_at <=> OLD.created_at) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a posting rule version cannot be edited; create a new version';
  END IF;
END;

CREATE TRIGGER `posting_rules_immutable_delete` BEFORE DELETE ON `posting_rules` FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posting_rules are versioned history and cannot be deleted';
END;

-- ============================ general ledger ============================

CREATE TRIGGER `journal_entries_guard_insert` BEFORE INSERT ON `journal_entries` FOR EACH ROW
BEGIN
  DECLARE v_company CHAR(36) DEFAULT NULL;
  DECLARE v_pstatus VARCHAR(255) DEFAULT NULL;
  DECLARE v_start DATE DEFAULT NULL;
  DECLARE v_end DATE DEFAULT NULL;
  IF NEW.status = 'posted' THEN
    SELECT company_id, status, start_date, end_date INTO v_company, v_pstatus, v_start, v_end
      FROM fiscal_periods WHERE id = NEW.period_id LOCK IN SHARE MODE;
    IF v_company IS NULL OR v_company <> NEW.company_id THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'PERIOD_NOT_FOUND: no fiscal period for this entry';
    END IF;
    IF v_pstatus <> 'open' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'PERIOD_CLOSED: the fiscal period is closed';
    END IF;
    IF NEW.entry_date < v_start OR NEW.entry_date > v_end THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'DATE_OUTSIDE_PERIOD: the entry date is outside its fiscal period';
    END IF;
  ELSEIF NEW.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_IMMUTABLE: an entry starts as a draft or is posted directly';
  END IF;
END;

CREATE TRIGGER `journal_entries_guard_update` BEFORE UPDATE ON `journal_entries` FOR EACH ROW
BEGIN
  DECLARE v_company CHAR(36) DEFAULT NULL;
  DECLARE v_pstatus VARCHAR(255) DEFAULT NULL;
  DECLARE v_start DATE DEFAULT NULL;
  DECLARE v_end DATE DEFAULT NULL;
  IF OLD.status = 'draft' THEN
    IF NEW.status NOT IN ('draft', 'posted') THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_IMMUTABLE: a draft can only be posted';
    END IF;
    IF NEW.status = 'posted' THEN
      SELECT company_id, status, start_date, end_date INTO v_company, v_pstatus, v_start, v_end
        FROM fiscal_periods WHERE id = NEW.period_id LOCK IN SHARE MODE;
      IF v_company IS NULL OR v_company <> NEW.company_id THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'PERIOD_NOT_FOUND: no fiscal period for this entry';
      END IF;
      IF v_pstatus <> 'open' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'PERIOD_CLOSED: the fiscal period is closed';
      END IF;
      IF NEW.entry_date < v_start OR NEW.entry_date > v_end THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'DATE_OUTSIDE_PERIOD: the entry date is outside its fiscal period';
      END IF;
    ELSEIF NEW.status <> 'draft' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_IMMUTABLE: an entry starts as a draft or is posted directly';
    END IF;
  ELSEIF OLD.status = 'posted' AND NEW.status = 'reversed' THEN
    IF NOT (NEW.id <=> OLD.id)
       OR NOT (NEW.company_id <=> OLD.company_id)
       OR NOT (NEW.entry_no <=> OLD.entry_no)
       OR NOT (NEW.entry_date <=> OLD.entry_date)
       OR NOT (NEW.period_id <=> OLD.period_id)
       OR NOT (NEW.source_type <=> OLD.source_type)
       OR NOT (NEW.source_id <=> OLD.source_id)
       OR NOT (NEW.reverses_id <=> OLD.reverses_id)
       OR NOT (NEW.description <=> OLD.description)
       OR NOT (NEW.posted_at <=> OLD.posted_at)
       OR NOT (NEW.posted_by <=> OLD.posted_by)
       OR NOT (NEW.created_by <=> OLD.created_by)
       OR NOT (NEW.created_at <=> OLD.created_at) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_IMMUTABLE: a posted entry can only be marked reversed';
    END IF;
  ELSE
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_IMMUTABLE: posted journal entries cannot be changed';
  END IF;
END;

CREATE TRIGGER `journal_entries_guard_delete` BEFORE DELETE ON `journal_entries` FOR EACH ROW
BEGIN
  IF OLD.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_IMMUTABLE: posted journal entries cannot be deleted';
  END IF;
END;

CREATE TRIGGER `journal_entries_balanced_insert` AFTER INSERT ON `journal_entries` FOR EACH ROW
BEGIN
  DECLARE v_d DECIMAL(19,4) DEFAULT 0;
  DECLARE v_c DECIMAL(19,4) DEFAULT 0;
  DECLARE v_n INT DEFAULT 0;
  IF NEW.status = 'posted' THEN
    SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0), COUNT(*) INTO v_d, v_c, v_n FROM journal_lines WHERE entry_id = NEW.id;
    IF v_n < 2 OR v_d <> v_c OR v_d = 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_UNBALANCED: debits and credits differ or the entry has fewer than two lines';
    END IF;
  END IF;
END;

CREATE TRIGGER `journal_entries_balanced_update` AFTER UPDATE ON `journal_entries` FOR EACH ROW
BEGIN
  DECLARE v_d DECIMAL(19,4) DEFAULT 0;
  DECLARE v_c DECIMAL(19,4) DEFAULT 0;
  DECLARE v_n INT DEFAULT 0;
  IF NEW.status = 'posted' THEN
    SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0), COUNT(*) INTO v_d, v_c, v_n FROM journal_lines WHERE entry_id = NEW.id;
    IF v_n < 2 OR v_d <> v_c OR v_d = 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_UNBALANCED: debits and credits differ or the entry has fewer than two lines';
    END IF;
  END IF;
END;

CREATE TRIGGER `journal_lines_guard_insert` BEFORE INSERT ON `journal_lines` FOR EACH ROW
BEGIN
  DECLARE v_ecompany CHAR(36) DEFAULT NULL;
  DECLARE v_estatus VARCHAR(255) DEFAULT NULL;
  DECLARE v_acompany CHAR(36) DEFAULT NULL;
  DECLARE v_postable INT DEFAULT 1;
  SELECT company_id, status INTO v_ecompany, v_estatus FROM journal_entries WHERE id = NEW.entry_id;
  IF v_ecompany IS NULL OR v_estatus <> 'draft' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_IMMUTABLE: lines can only be added to a draft entry';
  END IF;
  IF v_ecompany <> NEW.company_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_COMPANY_MISMATCH: line and entry belong to different companies';
  END IF;
  SELECT company_id, is_postable INTO v_acompany, v_postable FROM gl_accounts WHERE id = NEW.account_id;
  IF v_acompany IS NULL OR v_acompany <> NEW.company_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ACCOUNT_INVALID: unknown account';
  END IF;
  IF v_postable = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ACCOUNT_NOT_POSTABLE: header accounts cannot be posted to';
  END IF;
END;

CREATE TRIGGER `journal_lines_guard_update` BEFORE UPDATE ON `journal_lines` FOR EACH ROW
BEGIN
  DECLARE v_ecompany CHAR(36) DEFAULT NULL;
  DECLARE v_estatus VARCHAR(255) DEFAULT NULL;
  DECLARE v_acompany CHAR(36) DEFAULT NULL;
  DECLARE v_postable INT DEFAULT 1;
  DECLARE v_ostatus VARCHAR(255) DEFAULT NULL;
  SELECT status INTO v_ostatus FROM journal_entries WHERE id = OLD.entry_id;
  IF v_ostatus IS NOT NULL AND v_ostatus <> 'draft' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_IMMUTABLE: lines of a posted entry cannot be changed';
  END IF;
  SELECT company_id, status INTO v_ecompany, v_estatus FROM journal_entries WHERE id = NEW.entry_id;
  IF v_ecompany IS NULL OR v_estatus <> 'draft' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_IMMUTABLE: lines can only be added to a draft entry';
  END IF;
  IF v_ecompany <> NEW.company_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_COMPANY_MISMATCH: line and entry belong to different companies';
  END IF;
  SELECT company_id, is_postable INTO v_acompany, v_postable FROM gl_accounts WHERE id = NEW.account_id;
  IF v_acompany IS NULL OR v_acompany <> NEW.company_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ACCOUNT_INVALID: unknown account';
  END IF;
  IF v_postable = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ACCOUNT_NOT_POSTABLE: header accounts cannot be posted to';
  END IF;
END;

CREATE TRIGGER `journal_lines_guard_delete` BEFORE DELETE ON `journal_lines` FOR EACH ROW
BEGIN
  DECLARE v_ostatus VARCHAR(255) DEFAULT NULL;
  SELECT status INTO v_ostatus FROM journal_entries WHERE id = OLD.entry_id;
  IF v_ostatus IS NOT NULL AND v_ostatus <> 'draft' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'JOURNAL_IMMUTABLE: lines of a posted entry cannot be changed';
  END IF;
END;

-- ============================ no-overlap rules ============================
-- PostgreSQL exclusion constraints become BEFORE INSERT/UPDATE triggers. They are the backstop for the application's
-- own check; concurrent writers for the same employee/company queue on an advisory_locks row inside the trigger.

CREATE TRIGGER `leave_requests_no_overlap_insert` BEFORE INSERT ON `leave_requests` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  IF NEW.status IN ('pending', 'approved') THEN
    INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('leave_requests_no_overlap:', NEW.employee_id)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM leave_requests
    WHERE employee_id = NEW.employee_id AND status IN ('pending', 'approved')
      AND start_date <= COALESCE(NEW.end_date, '9999-12-31') AND COALESCE(end_date, '9999-12-31') >= NEW.start_date;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'leave_requests_no_overlap: conflicting key value violates exclusion constraint "leave_requests_no_overlap"';
  END IF;
  END IF;
END;

CREATE TRIGGER `leave_requests_no_overlap_update` BEFORE UPDATE ON `leave_requests` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  IF NEW.status IN ('pending', 'approved') THEN
    INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('leave_requests_no_overlap:', NEW.employee_id)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM leave_requests
    WHERE employee_id = NEW.employee_id AND id <> NEW.id AND status IN ('pending', 'approved')
      AND start_date <= COALESCE(NEW.end_date, '9999-12-31') AND COALESCE(end_date, '9999-12-31') >= NEW.start_date;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'leave_requests_no_overlap: conflicting key value violates exclusion constraint "leave_requests_no_overlap"';
  END IF;
  END IF;
END;

CREATE TRIGGER `shift_assignments_no_overlap_insert` BEFORE INSERT ON `shift_assignments` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('shift_assignments_no_overlap:', NEW.employee_id)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM shift_assignments
    WHERE employee_id = NEW.employee_id
      AND valid_from <= COALESCE(NEW.valid_to, '9999-12-31') AND COALESCE(valid_to, '9999-12-31') >= NEW.valid_from;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'shift_assignments_no_overlap: conflicting key value violates exclusion constraint "shift_assignments_no_overlap"';
  END IF;
END;

CREATE TRIGGER `shift_assignments_no_overlap_update` BEFORE UPDATE ON `shift_assignments` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('shift_assignments_no_overlap:', NEW.employee_id)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM shift_assignments
    WHERE employee_id = NEW.employee_id AND id <> NEW.id
      AND valid_from <= COALESCE(NEW.valid_to, '9999-12-31') AND COALESCE(valid_to, '9999-12-31') >= NEW.valid_from;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'shift_assignments_no_overlap: conflicting key value violates exclusion constraint "shift_assignments_no_overlap"';
  END IF;
END;

CREATE TRIGGER `fiscal_years_no_overlap_insert` BEFORE INSERT ON `fiscal_years` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('fiscal_years_no_overlap:', NEW.company_id)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM fiscal_years
    WHERE company_id = NEW.company_id
      AND start_date <= COALESCE(NEW.end_date, '9999-12-31') AND COALESCE(end_date, '9999-12-31') >= NEW.start_date;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fiscal_years_no_overlap: conflicting key value violates exclusion constraint "fiscal_years_no_overlap"';
  END IF;
END;

CREATE TRIGGER `fiscal_years_no_overlap_update` BEFORE UPDATE ON `fiscal_years` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('fiscal_years_no_overlap:', NEW.company_id)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM fiscal_years
    WHERE company_id = NEW.company_id AND id <> NEW.id
      AND start_date <= COALESCE(NEW.end_date, '9999-12-31') AND COALESCE(end_date, '9999-12-31') >= NEW.start_date;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fiscal_years_no_overlap: conflicting key value violates exclusion constraint "fiscal_years_no_overlap"';
  END IF;
END;

CREATE TRIGGER `fiscal_periods_no_overlap_insert` BEFORE INSERT ON `fiscal_periods` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('fiscal_periods_no_overlap:', NEW.company_id)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM fiscal_periods
    WHERE company_id = NEW.company_id
      AND start_date <= COALESCE(NEW.end_date, '9999-12-31') AND COALESCE(end_date, '9999-12-31') >= NEW.start_date;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fiscal_periods_no_overlap: conflicting key value violates exclusion constraint "fiscal_periods_no_overlap"';
  END IF;
END;

CREATE TRIGGER `fiscal_periods_no_overlap_update` BEFORE UPDATE ON `fiscal_periods` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('fiscal_periods_no_overlap:', NEW.company_id)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM fiscal_periods
    WHERE company_id = NEW.company_id AND id <> NEW.id
      AND start_date <= COALESCE(NEW.end_date, '9999-12-31') AND COALESCE(end_date, '9999-12-31') >= NEW.start_date;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fiscal_periods_no_overlap: conflicting key value violates exclusion constraint "fiscal_periods_no_overlap"';
  END IF;
END;

CREATE TRIGGER `fin_tax_codes_no_overlap_insert` BEFORE INSERT ON `fin_tax_codes` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('fin_tax_codes_no_overlap:', NEW.company_id, '|', NEW.code)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM fin_tax_codes
    WHERE company_id = NEW.company_id AND code = NEW.code
      AND effective_from <= COALESCE(NEW.effective_to, '9999-12-31') AND COALESCE(effective_to, '9999-12-31') >= NEW.effective_from;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fin_tax_codes_no_overlap: conflicting key value violates exclusion constraint "fin_tax_codes_no_overlap"';
  END IF;
END;

CREATE TRIGGER `fin_tax_codes_no_overlap_update` BEFORE UPDATE ON `fin_tax_codes` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('fin_tax_codes_no_overlap:', NEW.company_id, '|', NEW.code)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM fin_tax_codes
    WHERE company_id = NEW.company_id AND code = NEW.code AND id <> NEW.id
      AND effective_from <= COALESCE(NEW.effective_to, '9999-12-31') AND COALESCE(effective_to, '9999-12-31') >= NEW.effective_from;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fin_tax_codes_no_overlap: conflicting key value violates exclusion constraint "fin_tax_codes_no_overlap"';
  END IF;
END;

CREATE TRIGGER `timesheets_no_overlap_insert` BEFORE INSERT ON `timesheets` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  IF NEW.status IN ('draft', 'submitted', 'approved', 'rejected') THEN
    INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('timesheets_no_overlap:', NEW.employee_id)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM timesheets
    WHERE employee_id = NEW.employee_id AND status IN ('draft', 'submitted', 'approved', 'rejected')
      AND period_start <= COALESCE(NEW.period_end, '9999-12-31') AND COALESCE(period_end, '9999-12-31') >= NEW.period_start;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'timesheets_no_overlap: conflicting key value violates exclusion constraint "timesheets_no_overlap"';
  END IF;
  END IF;
END;

CREATE TRIGGER `timesheets_no_overlap_update` BEFORE UPDATE ON `timesheets` FOR EACH ROW
BEGIN
  DECLARE v_hit INT DEFAULT 0;
  IF NEW.status IN ('draft', 'submitted', 'approved', 'rejected') THEN
    INSERT INTO advisory_locks (slot) VALUES (CRC32(CONCAT('timesheets_no_overlap:', NEW.employee_id)) % 1024) ON DUPLICATE KEY UPDATE slot = slot;
  SELECT COUNT(*) INTO v_hit FROM timesheets
    WHERE employee_id = NEW.employee_id AND id <> NEW.id AND status IN ('draft', 'submitted', 'approved', 'rejected')
      AND period_start <= COALESCE(NEW.period_end, '9999-12-31') AND COALESCE(period_end, '9999-12-31') >= NEW.period_start;
  IF v_hit > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'timesheets_no_overlap: conflicting key value violates exclusion constraint "timesheets_no_overlap"';
  END IF;
  END IF;
END;

-- ============================ keys for the partial unique indexes ============================

CREATE TRIGGER `attendance_corrections_uq_insert` BEFORE INSERT ON `attendance_corrections` FOR EACH ROW
BEGIN
  SET NEW.`uq_attendance_corrections_one_pending` = IF(NEW.status = 'pending', CONCAT_WS('|', NEW.employee_id, NEW.date), NULL);
END;

CREATE TRIGGER `attendance_corrections_uq_update` BEFORE UPDATE ON `attendance_corrections` FOR EACH ROW
BEGIN
  SET NEW.`uq_attendance_corrections_one_pending` = IF(NEW.status = 'pending', CONCAT_WS('|', NEW.employee_id, NEW.date), NULL);
END;

CREATE TRIGGER `barcodes_uq_insert` BEFORE INSERT ON `barcodes` FOR EACH ROW
BEGIN
  SET NEW.`uq_barcodes_one_primary` = IF(NEW.is_primary = 1, NEW.variant_id, NULL);
END;

CREATE TRIGGER `barcodes_uq_update` BEFORE UPDATE ON `barcodes` FOR EACH ROW
BEGIN
  SET NEW.`uq_barcodes_one_primary` = IF(NEW.is_primary = 1, NEW.variant_id, NULL);
END;

CREATE TRIGGER `candidates_uq_insert` BEFORE INSERT ON `candidates` FOR EACH ROW
BEGIN
  SET NEW.`uq_candidates_email_key` = IF(NEW.email_norm IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.email_norm), NULL);
  SET NEW.`uq_candidates_phone_key` = IF(NEW.phone_norm IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.phone_norm), NULL);
END;

CREATE TRIGGER `candidates_uq_update` BEFORE UPDATE ON `candidates` FOR EACH ROW
BEGIN
  SET NEW.`uq_candidates_email_key` = IF(NEW.email_norm IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.email_norm), NULL);
  SET NEW.`uq_candidates_phone_key` = IF(NEW.phone_norm IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.phone_norm), NULL);
END;

CREATE TRIGGER `crm_campaign_members_uq_insert` BEFORE INSERT ON `crm_campaign_members` FOR EACH ROW
BEGIN
  SET NEW.`uq_crm_campaign_members_customer_key` = IF(NEW.customer_id IS NOT NULL, CONCAT_WS('|', NEW.campaign_id, NEW.customer_id), NULL);
  SET NEW.`uq_crm_campaign_members_lead_key` = IF(NEW.lead_id IS NOT NULL, CONCAT_WS('|', NEW.campaign_id, NEW.lead_id), NULL);
END;

CREATE TRIGGER `crm_campaign_members_uq_update` BEFORE UPDATE ON `crm_campaign_members` FOR EACH ROW
BEGIN
  SET NEW.`uq_crm_campaign_members_customer_key` = IF(NEW.customer_id IS NOT NULL, CONCAT_WS('|', NEW.campaign_id, NEW.customer_id), NULL);
  SET NEW.`uq_crm_campaign_members_lead_key` = IF(NEW.lead_id IS NOT NULL, CONCAT_WS('|', NEW.campaign_id, NEW.lead_id), NULL);
END;

CREATE TRIGGER `crm_customer_contacts_uq_insert` BEFORE INSERT ON `crm_customer_contacts` FOR EACH ROW
BEGIN
  SET NEW.`uq_crm_customer_contacts_one_primary` = IF(NEW.is_primary = 1, NEW.customer_id, NULL);
END;

CREATE TRIGGER `crm_customer_contacts_uq_update` BEFORE UPDATE ON `crm_customer_contacts` FOR EACH ROW
BEGIN
  SET NEW.`uq_crm_customer_contacts_one_primary` = IF(NEW.is_primary = 1, NEW.customer_id, NULL);
END;

CREATE TRIGGER `crm_customers_uq_insert` BEFORE INSERT ON `crm_customers` FOR EACH ROW
BEGIN
  SET NEW.`uq_crm_customers_registration_no_key` = IF(NEW.registration_no IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.registration_no), NULL);
END;

CREATE TRIGGER `crm_customers_uq_update` BEFORE UPDATE ON `crm_customers` FOR EACH ROW
BEGIN
  SET NEW.`uq_crm_customers_registration_no_key` = IF(NEW.registration_no IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.registration_no), NULL);
END;

CREATE TRIGGER `crm_pipelines_uq_insert` BEFORE INSERT ON `crm_pipelines` FOR EACH ROW
BEGIN
  SET NEW.`uq_crm_pipelines_one_default` = IF(NEW.is_default = 1, NEW.company_id, NULL);
END;

CREATE TRIGGER `crm_pipelines_uq_update` BEFORE UPDATE ON `crm_pipelines` FOR EACH ROW
BEGIN
  SET NEW.`uq_crm_pipelines_one_default` = IF(NEW.is_default = 1, NEW.company_id, NULL);
END;

CREATE TRIGGER `fin_payments_uq_insert` BEFORE INSERT ON `fin_payments` FOR EACH ROW
BEGIN
  SET NEW.`uq_fin_payments_source_once` = IF(NEW.source_type IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.source_type, NEW.source_id), NULL);
END;

CREATE TRIGGER `fin_payments_uq_update` BEFORE UPDATE ON `fin_payments` FOR EACH ROW
BEGIN
  SET NEW.`uq_fin_payments_source_once` = IF(NEW.source_type IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.source_type, NEW.source_id), NULL);
END;

CREATE TRIGGER `fin_reconciliations_uq_insert` BEFORE INSERT ON `fin_reconciliations` FOR EACH ROW
BEGIN
  SET NEW.`uq_fin_reconciliations_one_draft` = IF(NEW.status = 'draft', NEW.bank_account_id, NULL);
END;

CREATE TRIGGER `fin_reconciliations_uq_update` BEFORE UPDATE ON `fin_reconciliations` FOR EACH ROW
BEGIN
  SET NEW.`uq_fin_reconciliations_one_draft` = IF(NEW.status = 'draft', NEW.bank_account_id, NULL);
END;

CREATE TRIGGER `fin_subledger_docs_uq_insert` BEFORE INSERT ON `fin_subledger_docs` FOR EACH ROW
BEGIN
  SET NEW.`uq_fin_subledger_docs_source_once` = IF(NEW.source_type IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.source_type, NEW.source_id), NULL);
END;

CREATE TRIGGER `fin_subledger_docs_uq_update` BEFORE UPDATE ON `fin_subledger_docs` FOR EACH ROW
BEGIN
  SET NEW.`uq_fin_subledger_docs_source_once` = IF(NEW.source_type IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.source_type, NEW.source_id), NULL);
END;

CREATE TRIGGER `job_offers_uq_insert` BEFORE INSERT ON `job_offers` FOR EACH ROW
BEGIN
  SET NEW.`uq_job_offers_hired_employee_key` = IF(NEW.hired_employee_id IS NOT NULL, NEW.hired_employee_id, NULL);
  SET NEW.`uq_job_offers_one_live_per_application` = IF(NEW.status IN ('draft', 'pending_approval', 'approved', 'sent', 'accepted'), NEW.application_id, NULL);
END;

CREATE TRIGGER `job_offers_uq_update` BEFORE UPDATE ON `job_offers` FOR EACH ROW
BEGIN
  SET NEW.`uq_job_offers_hired_employee_key` = IF(NEW.hired_employee_id IS NOT NULL, NEW.hired_employee_id, NULL);
  SET NEW.`uq_job_offers_one_live_per_application` = IF(NEW.status IN ('draft', 'pending_approval', 'approved', 'sent', 'accepted'), NEW.application_id, NULL);
END;

CREATE TRIGGER `journal_entries_uq_insert` BEFORE INSERT ON `journal_entries` FOR EACH ROW
BEGIN
  SET NEW.`uq_journal_entries_source_once` = IF((NEW.source_type IS NOT NULL) AND (NEW.reverses_id IS NULL), CONCAT_WS('|', NEW.company_id, NEW.source_type, NEW.source_id), NULL);
END;

CREATE TRIGGER `journal_entries_uq_update` BEFORE UPDATE ON `journal_entries` FOR EACH ROW
BEGIN
  SET NEW.`uq_journal_entries_source_once` = IF((NEW.source_type IS NOT NULL) AND (NEW.reverses_id IS NULL), CONCAT_WS('|', NEW.company_id, NEW.source_type, NEW.source_id), NULL);
END;

CREATE TRIGGER `leave_ledger_uq_insert` BEFORE INSERT ON `leave_ledger` FOR EACH ROW
BEGIN
  SET NEW.`uq_leave_ledger_usage_once` = IF(NEW.entry_type IN ('usage', 'reversal'), CONCAT_WS('|', NEW.leave_request_id, NEW.entry_type), NULL);
  SET NEW.`uq_leave_ledger_period_key` = IF(NEW.period IS NOT NULL, CONCAT_WS('|', NEW.employee_id, NEW.leave_type_id, NEW.entry_type, NEW.period), NULL);
END;

CREATE TRIGGER `leave_ledger_uq_update` BEFORE UPDATE ON `leave_ledger` FOR EACH ROW
BEGIN
  SET NEW.`uq_leave_ledger_usage_once` = IF(NEW.entry_type IN ('usage', 'reversal'), CONCAT_WS('|', NEW.leave_request_id, NEW.entry_type), NULL);
  SET NEW.`uq_leave_ledger_period_key` = IF(NEW.period IS NOT NULL, CONCAT_WS('|', NEW.employee_id, NEW.leave_type_id, NEW.entry_type, NEW.period), NULL);
END;

CREATE TRIGGER `performance_appraisal_ratings_uq_insert` BEFORE INSERT ON `performance_appraisal_ratings` FOR EACH ROW
BEGIN
  SET NEW.`uq_performance_appraisal_ratings_goal_key` = IF(NEW.goal_id IS NOT NULL, CONCAT_WS('|', NEW.appraisal_id, NEW.rater_role, NEW.goal_id), NULL);
  SET NEW.`uq_performance_appraisal_ratings_competency_key` = IF(NEW.competency_id IS NOT NULL, CONCAT_WS('|', NEW.appraisal_id, NEW.rater_role, NEW.competency_id), NULL);
END;

CREATE TRIGGER `performance_appraisal_ratings_uq_update` BEFORE UPDATE ON `performance_appraisal_ratings` FOR EACH ROW
BEGIN
  SET NEW.`uq_performance_appraisal_ratings_goal_key` = IF(NEW.goal_id IS NOT NULL, CONCAT_WS('|', NEW.appraisal_id, NEW.rater_role, NEW.goal_id), NULL);
  SET NEW.`uq_performance_appraisal_ratings_competency_key` = IF(NEW.competency_id IS NOT NULL, CONCAT_WS('|', NEW.appraisal_id, NEW.rater_role, NEW.competency_id), NULL);
END;

CREATE TRIGGER `pos_shifts_uq_insert` BEFORE INSERT ON `pos_shifts` FOR EACH ROW
BEGIN
  SET NEW.`uq_pos_shifts_one_open_per_register` = IF(NEW.status = 'open', NEW.register_id, NULL);
END;

CREATE TRIGGER `pos_shifts_uq_update` BEFORE UPDATE ON `pos_shifts` FOR EACH ROW
BEGIN
  SET NEW.`uq_pos_shifts_one_open_per_register` = IF(NEW.status = 'open', NEW.register_id, NULL);
END;

CREATE TRIGGER `posting_rules_uq_insert` BEFORE INSERT ON `posting_rules` FOR EACH ROW
BEGIN
  SET NEW.`uq_posting_rules_one_active` = IF(NEW.is_active = 1, CONCAT_WS('|', NEW.company_id, NEW.event_type), NULL);
END;

CREATE TRIGGER `posting_rules_uq_update` BEFORE UPDATE ON `posting_rules` FOR EACH ROW
BEGIN
  SET NEW.`uq_posting_rules_one_active` = IF(NEW.is_active = 1, CONCAT_WS('|', NEW.company_id, NEW.event_type), NULL);
END;

CREATE TRIGGER `product_variants_uq_insert` BEFORE INSERT ON `product_variants` FOR EACH ROW
BEGIN
  SET NEW.`uq_product_variants_company_sku_live` = IF(NEW.deleted_at IS NULL, CONCAT_WS('|', NEW.company_id, NEW.sku), NULL);
  SET NEW.`uq_product_variants_one_default` = IF(NEW.is_default = 1 AND (NEW.deleted_at IS NULL), NEW.product_id, NULL);
END;

CREATE TRIGGER `product_variants_uq_update` BEFORE UPDATE ON `product_variants` FOR EACH ROW
BEGIN
  SET NEW.`uq_product_variants_company_sku_live` = IF(NEW.deleted_at IS NULL, CONCAT_WS('|', NEW.company_id, NEW.sku), NULL);
  SET NEW.`uq_product_variants_one_default` = IF(NEW.is_default = 1 AND (NEW.deleted_at IS NULL), NEW.product_id, NULL);
END;

CREATE TRIGGER `products_uq_insert` BEFORE INSERT ON `products` FOR EACH ROW
BEGIN
  SET NEW.`uq_products_company_code_live` = IF(NEW.deleted_at IS NULL, CONCAT_WS('|', NEW.company_id, NEW.code), NULL);
END;

CREATE TRIGGER `products_uq_update` BEFORE UPDATE ON `products` FOR EACH ROW
BEGIN
  SET NEW.`uq_products_company_code_live` = IF(NEW.deleted_at IS NULL, CONCAT_WS('|', NEW.company_id, NEW.code), NULL);
END;

CREATE TRIGGER `recruitment_applications_uq_insert` BEFORE INSERT ON `recruitment_applications` FOR EACH ROW
BEGIN
  SET NEW.`uq_recruitment_applications_hired_employee_key` = IF(NEW.hired_employee_id IS NOT NULL, NEW.hired_employee_id, NULL);
END;

CREATE TRIGGER `recruitment_applications_uq_update` BEFORE UPDATE ON `recruitment_applications` FOR EACH ROW
BEGIN
  SET NEW.`uq_recruitment_applications_hired_employee_key` = IF(NEW.hired_employee_id IS NOT NULL, NEW.hired_employee_id, NULL);
END;

CREATE TRIGGER `recruitment_stages_uq_insert` BEFORE INSERT ON `recruitment_stages` FOR EACH ROW
BEGIN
  SET NEW.`uq_recruitment_stages_one_special_kind` = IF((NEW.kind IN ('initial', 'hired', 'rejected')) AND NEW.is_active = 1, CONCAT_WS('|', NEW.company_id, NEW.kind), NULL);
END;

CREATE TRIGGER `recruitment_stages_uq_update` BEFORE UPDATE ON `recruitment_stages` FOR EACH ROW
BEGIN
  SET NEW.`uq_recruitment_stages_one_special_kind` = IF((NEW.kind IN ('initial', 'hired', 'rejected')) AND NEW.is_active = 1, CONCAT_WS('|', NEW.company_id, NEW.kind), NULL);
END;

CREATE TRIGGER `roles_uq_insert` BEFORE INSERT ON `roles` FOR EACH ROW
BEGIN
  SET NEW.`uq_roles_system_name_key` = IF(NEW.company_id IS NULL, NEW.name, NULL);
  SET NEW.`uq_roles_company_name_key` = IF(NEW.company_id IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.name), NULL);
END;

CREATE TRIGGER `roles_uq_update` BEFORE UPDATE ON `roles` FOR EACH ROW
BEGIN
  SET NEW.`uq_roles_system_name_key` = IF(NEW.company_id IS NULL, NEW.name, NULL);
  SET NEW.`uq_roles_company_name_key` = IF(NEW.company_id IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.name), NULL);
END;

CREATE TRIGGER `stock_ledger_uq_insert` BEFORE INSERT ON `stock_ledger` FOR EACH ROW
BEGIN
  SET NEW.`uq_stock_ledger_line_ref_once` = IF(NEW.line_ref IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.ref_type, NEW.ref_id, NEW.line_ref), NULL);
END;

CREATE TRIGGER `stock_ledger_uq_update` BEFORE UPDATE ON `stock_ledger` FOR EACH ROW
BEGIN
  SET NEW.`uq_stock_ledger_line_ref_once` = IF(NEW.line_ref IS NOT NULL, CONCAT_WS('|', NEW.company_id, NEW.ref_type, NEW.ref_id, NEW.line_ref), NULL);
END;

CREATE TRIGGER `time_entries_uq_insert` BEFORE INSERT ON `time_entries` FOR EACH ROW
BEGIN
  SET NEW.`uq_time_entries_project_day_key` = IF(NEW.task_id IS NULL, CONCAT_WS('|', NEW.timesheet_id, NEW.project_id, NEW.work_date), NULL);
  SET NEW.`uq_time_entries_task_day_key` = IF(NEW.task_id IS NOT NULL, CONCAT_WS('|', NEW.timesheet_id, NEW.project_id, NEW.task_id, NEW.work_date), NULL);
END;

CREATE TRIGGER `time_entries_uq_update` BEFORE UPDATE ON `time_entries` FOR EACH ROW
BEGIN
  SET NEW.`uq_time_entries_project_day_key` = IF(NEW.task_id IS NULL, CONCAT_WS('|', NEW.timesheet_id, NEW.project_id, NEW.work_date), NULL);
  SET NEW.`uq_time_entries_task_day_key` = IF(NEW.task_id IS NOT NULL, CONCAT_WS('|', NEW.timesheet_id, NEW.project_id, NEW.task_id, NEW.work_date), NULL);
END;

CREATE TRIGGER `workflow_definitions_uq_insert` BEFORE INSERT ON `workflow_definitions` FOR EACH ROW
BEGIN
  SET NEW.`uq_workflow_definitions_one_active` = IF(NEW.is_active = 1, CONCAT_WS('|', NEW.company_id, NEW.entity_type), NULL);
END;

CREATE TRIGGER `workflow_definitions_uq_update` BEFORE UPDATE ON `workflow_definitions` FOR EACH ROW
BEGIN
  SET NEW.`uq_workflow_definitions_one_active` = IF(NEW.is_active = 1, CONCAT_WS('|', NEW.company_id, NEW.entity_type), NULL);
END;

CREATE TRIGGER `workflow_instances_uq_insert` BEFORE INSERT ON `workflow_instances` FOR EACH ROW
BEGIN
  SET NEW.`uq_workflow_instances_one_pending` = IF(NEW.status = 'pending', CONCAT_WS('|', NEW.company_id, NEW.entity_type, NEW.entity_id), NULL);
END;

CREATE TRIGGER `workflow_instances_uq_update` BEFORE UPDATE ON `workflow_instances` FOR EACH ROW
BEGIN
  SET NEW.`uq_workflow_instances_one_pending` = IF(NEW.status = 'pending', CONCAT_WS('|', NEW.company_id, NEW.entity_type, NEW.entity_id), NULL);
END;

CREATE TRIGGER `user_role_assignments_uq_insert` BEFORE INSERT ON `user_role_assignments` FOR EACH ROW
BEGIN
  SET NEW.`uq_branch_key` = COALESCE(NEW.branch_id, '00000000-0000-0000-0000-000000000000');
END;

CREATE TRIGGER `user_role_assignments_uq_update` BEFORE UPDATE ON `user_role_assignments` FOR EACH ROW
BEGIN
  SET NEW.`uq_branch_key` = COALESCE(NEW.branch_id, '00000000-0000-0000-0000-000000000000');
END;
