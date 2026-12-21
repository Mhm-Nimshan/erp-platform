-- Composite indexes for hot authentication, dashboard summary, and executive KPI queries.

CREATE INDEX `user_role_assignments_user_id_company_id_idx` ON `user_role_assignments`(`user_id`, `company_id`);
CREATE INDEX `notifications_company_id_user_id_in_app_read_at_idx` ON `notifications`(`company_id`, `user_id`, `in_app`, `read_at`);
CREATE INDEX `workflow_tasks_company_id_user_id_status_idx` ON `workflow_tasks`(`company_id`, `user_id`, `status`);
CREATE INDEX `employees_company_id_status_employment_type_idx` ON `employees`(`company_id`, `status`, `employment_type`);
CREATE INDEX `employees_company_id_status_branch_id_idx` ON `employees`(`company_id`, `status`, `branch_id`);
CREATE INDEX `leave_requests_company_id_status_start_date_end_date_idx` ON `leave_requests`(`company_id`, `status`, `start_date`, `end_date`);
CREATE INDEX `product_variants_company_id_is_active_deleted_at_idx` ON `product_variants`(`company_id`, `is_active`, `deleted_at`);
CREATE INDEX `journal_entries_company_id_status_entry_date_idx` ON `journal_entries`(`company_id`, `status`, `entry_date`);
CREATE INDEX `fin_subledger_docs_company_id_status_ledger_idx` ON `fin_subledger_docs`(`company_id`, `status`, `ledger`);
CREATE INDEX `time_entries_company_id_work_date_idx` ON `time_entries`(`company_id`, `work_date`);
CREATE INDEX `sales_invoices_company_id_status_invoice_date_idx` ON `sales_invoices`(`company_id`, `status`, `invoice_date`);
CREATE INDEX `pos_sales_company_id_status_sold_at_idx` ON `pos_sales`(`company_id`, `status`, `sold_at`);
