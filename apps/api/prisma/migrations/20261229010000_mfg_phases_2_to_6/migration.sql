-- Phases 2-6: Dynamic BOMs, Multi-Branch Manufacturing Orders, Planning, Teams,
-- Shop Floor Execution, Quality Control, Rework, Finished Goods Batches & Payroll Incentives.

ALTER TABLE `boms`
  ADD COLUMN `version_number` INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN `parent_bom_id` CHAR(36) NULL,
  ADD COLUMN `approval_status` VARCHAR(255) NOT NULL DEFAULT 'approved',
  ADD COLUMN `configuration_code` VARCHAR(255) NULL,
  ADD COLUMN `set_equivalent` DECIMAL(9, 4) NOT NULL DEFAULT 1,
  ADD COLUMN `workflow_template_id` CHAR(36) NULL,
  ADD COLUMN `effective_from` DATE NULL,
  ADD COLUMN `effective_to` DATE NULL,
  ADD COLUMN `custom_fields_json` JSON NULL;

ALTER TABLE `bom_lines`
  ADD COLUMN `material_group_id` CHAR(36) NULL,
  ADD COLUMN `category_tag` VARCHAR(255) NULL,
  ADD COLUMN `is_customer_selectable` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `allow_override` BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE `work_orders`
  ADD COLUMN `origin_branch_id` CHAR(36) NULL,
  ADD COLUMN `customer_id` CHAR(36) NULL,
  ADD COLUMN `sales_order_id` CHAR(36) NULL,
  ADD COLUMN `sales_order_line_id` CHAR(36) NULL,
  ADD COLUMN `product_configuration` VARCHAR(255) NULL,
  ADD COLUMN `selected_materials_json` JSON NULL,
  ADD COLUMN `custom_dimensions_json` JSON NULL,
  ADD COLUMN `special_instructions` TEXT NULL,
  ADD COLUMN `required_delivery_date` DATE NULL,
  ADD COLUMN `priority` VARCHAR(255) NOT NULL DEFAULT 'normal',
  ADD COLUMN `scheduled_date` DATE NULL,
  ADD COLUMN `scheduled_end_date` DATE NULL,
  ADD COLUMN `parent_work_order_id` CHAR(36) NULL,
  ADD COLUMN `workflow_template_id` CHAR(36) NULL,
  ADD COLUMN `approval_status` VARCHAR(255) NOT NULL DEFAULT 'approved',
  ADD COLUMN `qr_code` VARCHAR(255) NULL,
  ADD COLUMN `rework_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  ADD COLUMN `wastage_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  ADD COLUMN `incentive_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  ADD COLUMN `custom_fields_json` JSON NULL,
  ADD INDEX `work_orders_company_id_scheduled_date_idx`(`company_id`, `scheduled_date`),
  ADD INDEX `work_orders_company_id_origin_branch_id_idx`(`company_id`, `origin_branch_id`);

ALTER TABLE `work_order_materials`
  ADD COLUMN `material_group_id` CHAR(36) NULL,
  ADD COLUMN `allocated_lot_id` CHAR(36) NULL,
  ADD COLUMN `reservation_id` CHAR(36) NULL,
  ADD COLUMN `substituted_from_variant_id` CHAR(36) NULL,
  ADD COLUMN `returned_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  ADD COLUMN `wastage_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  ADD COLUMN `shortage_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  ADD COLUMN `override_notes` TEXT NULL;

CREATE TABLE `work_order_status_history` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `work_order_id` CHAR(36) NOT NULL,
  `work_order_stage_id` CHAR(36) NULL,
  `from_status` VARCHAR(255) NULL,
  `to_status` VARCHAR(255) NOT NULL,
  `changed_by` CHAR(36) NOT NULL,
  `comment` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `work_order_status_history_company_id_work_order_id_created_a_idx`(`company_id`, `work_order_id`, `created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `work_order_stages` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `work_order_id` CHAR(36) NOT NULL,
  `stage_id` CHAR(36) NOT NULL,
  `department_id` CHAR(36) NOT NULL,
  `sequence_order` INTEGER NOT NULL DEFAULT 0,
  `depends_on_ids_json` JSON NULL,
  `status` VARCHAR(255) NOT NULL DEFAULT 'pending',
  `target_qty` DECIMAL(19, 4) NOT NULL DEFAULT 1,
  `completed_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `approved_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `rejected_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `planned_start` DATETIME(3) NULL,
  `planned_end` DATETIME(3) NULL,
  `started_at` DATETIME(3) NULL,
  `completed_at` DATETIME(3) NULL,
  `paused_at` DATETIME(3) NULL,
  `total_paused_seconds` INTEGER NOT NULL DEFAULT 0,
  `version` INTEGER NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  INDEX `work_order_stages_company_id_work_order_id_sequence_order_idx`(`company_id`, `work_order_id`, `sequence_order`),
  INDEX `work_order_stages_company_id_department_id_status_idx`(`company_id`, `department_id`, `status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_capacity_calendar` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `department_id` CHAR(36) NULL,
  `date` DATE NOT NULL,
  `max_sets` DECIMAL(19, 4) NOT NULL DEFAULT 10,
  `max_hours` DECIMAL(19, 4) NOT NULL DEFAULT 80,
  `notes` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  INDEX `mfg_capacity_calendar_company_id_date_department_id_idx`(`company_id`, `date`, `department_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_teams` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `department_id` CHAR(36) NOT NULL,
  `code` VARCHAR(255) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `leader_employee_id` CHAR(36) NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `version` INTEGER NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `mfg_teams_company_id_code_key`(`company_id`, `code`),
  INDEX `mfg_teams_company_id_department_id_is_active_idx`(`company_id`, `department_id`, `is_active`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_team_members` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `team_id` CHAR(36) NOT NULL,
  `employee_id` CHAR(36) NOT NULL,
  `share_weight` DECIMAL(9, 4) NOT NULL DEFAULT 1,
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `mfg_team_members_company_id_team_id_employee_id_key`(`company_id`, `team_id`, `employee_id`),
  INDEX `mfg_team_members_company_id_employee_id_idx`(`company_id`, `employee_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `work_order_assignments` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `work_order_id` CHAR(36) NOT NULL,
  `work_order_stage_id` CHAR(36) NOT NULL,
  `assigned_date` DATE NOT NULL,
  `employee_id` CHAR(36) NULL,
  `team_id` CHAR(36) NULL,
  `target_qty` DECIMAL(19, 4) NOT NULL DEFAULT 1,
  `set_equivalent` DECIMAL(9, 4) NOT NULL DEFAULT 1,
  `completed_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `status` VARCHAR(255) NOT NULL DEFAULT 'assigned',
  `assigned_by` CHAR(36) NOT NULL,
  `notes` TEXT NULL,
  `version` INTEGER NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  INDEX `work_order_assignments_company_id_assigned_date_employee_id_idx`(`company_id`, `assigned_date`, `employee_id`),
  INDEX `work_order_assignments_company_id_work_order_id_work_order_s_idx`(`company_id`, `work_order_id`, `work_order_stage_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `work_order_progress_logs` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `work_order_id` CHAR(36) NOT NULL,
  `work_order_stage_id` CHAR(36) NOT NULL,
  `assignment_id` CHAR(36) NULL,
  `event_type` VARCHAR(255) NOT NULL,
  `qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `duration_seconds` INTEGER NOT NULL DEFAULT 0,
  `notes` TEXT NULL,
  `logged_by` CHAR(36) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `work_order_progress_logs_company_id_work_order_id_created_at_idx`(`company_id`, `work_order_id`, `created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `qc_checklist_templates` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `code` VARCHAR(255) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `product_category_id` CHAR(36) NULL,
  `stage_id` CHAR(36) NULL,
  `items_json` JSON NOT NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `version` INTEGER NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `qc_checklist_templates_company_id_code_key`(`company_id`, `code`),
  INDEX `qc_checklist_templates_company_id_is_active_idx`(`company_id`, `is_active`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `qc_inspections` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `inspection_no` VARCHAR(255) NOT NULL,
  `work_order_id` CHAR(36) NOT NULL,
  `work_order_stage_id` CHAR(36) NULL,
  `template_id` CHAR(36) NULL,
  `inspector_id` CHAR(36) NOT NULL,
  `inspected_qty` DECIMAL(19, 4) NOT NULL,
  `accepted_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `rejected_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `outcome` VARCHAR(255) NOT NULL DEFAULT 'pending',
  `checklist_results_json` JSON NULL,
  `defect_category` VARCHAR(255) NULL,
  `defect_notes` TEXT NULL,
  `approved_at` DATETIME(3) NULL,
  `version` INTEGER NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `qc_inspections_company_id_inspection_no_key`(`company_id`, `inspection_no`),
  INDEX `qc_inspections_company_id_work_order_id_idx`(`company_id`, `work_order_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `rework_orders` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `rework_no` VARCHAR(255) NOT NULL,
  `qc_inspection_id` CHAR(36) NOT NULL,
  `work_order_id` CHAR(36) NOT NULL,
  `work_order_stage_id` CHAR(36) NULL,
  `responsible_department_id` CHAR(36) NULL,
  `responsible_employee_id` CHAR(36) NULL,
  `qty` DECIMAL(19, 4) NOT NULL,
  `additional_material_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `additional_labor_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `total_rework_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `status` VARCHAR(255) NOT NULL DEFAULT 'open',
  `notes` TEXT NULL,
  `completed_at` DATETIME(3) NULL,
  `version` INTEGER NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `rework_orders_company_id_rework_no_key`(`company_id`, `rework_no`),
  INDEX `rework_orders_company_id_work_order_id_status_idx`(`company_id`, `work_order_id`, `status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `finished_goods_batches` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `serial_or_batch_no` VARCHAR(255) NOT NULL,
  `work_order_id` CHAR(36) NOT NULL,
  `variant_id` CHAR(36) NOT NULL,
  `warehouse_id` CHAR(36) NOT NULL,
  `sales_order_id` CHAR(36) NULL,
  `qc_inspection_id` CHAR(36) NULL,
  `qty` DECIMAL(19, 4) NOT NULL,
  `unit_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `dispatch_status` VARCHAR(255) NOT NULL DEFAULT 'in_stock',
  `delivery_type` VARCHAR(255) NOT NULL DEFAULT 'branch_transfer',
  `dispatched_at` DATETIME(3) NULL,
  `delivered_at` DATETIME(3) NULL,
  `notes` TEXT NULL,
  `version` INTEGER NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `finished_goods_batches_company_id_serial_or_batch_no_key`(`company_id`, `serial_or_batch_no`),
  INDEX `finished_goods_batches_company_id_work_order_id_idx`(`company_id`, `work_order_id`),
  INDEX `finished_goods_batches_company_id_dispatch_status_idx`(`company_id`, `dispatch_status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_target_rules` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `code` VARCHAR(255) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `effective_from` DATE NOT NULL,
  `effective_to` DATE NULL,
  `employee_id` CHAR(36) NULL,
  `team_id` CHAR(36) NULL,
  `department_id` CHAR(36) NULL,
  `product_id` CHAR(36) NULL,
  `variant_id` CHAR(36) NULL,
  `product_configuration` VARCHAR(255) NULL,
  `stage_id` CHAR(36) NULL,
  `rule_type` VARCHAR(255) NOT NULL DEFAULT 'progressive_slab',
  `set_equivalent_factor` DECIMAL(9, 4) NOT NULL DEFAULT 1,
  `partial_completion_rule` VARCHAR(255) NOT NULL DEFAULT 'pro_rata',
  `partial_threshold_pct` DECIMAL(9, 4) NOT NULL DEFAULT 50,
  `team_split_method` VARCHAR(255) NOT NULL DEFAULT 'equal',
  `require_qc_approval` BOOLEAN NOT NULL DEFAULT true,
  `complexity_multiplier` DECIMAL(9, 4) NOT NULL DEFAULT 1,
  `currency` VARCHAR(16) NOT NULL DEFAULT 'LKR',
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `version` INTEGER NOT NULL DEFAULT 1,
  `created_by` CHAR(36) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `mfg_target_rules_company_id_code_key`(`company_id`, `code`),
  INDEX `mfg_target_rules_company_id_is_active_effective_from_idx`(`company_id`, `is_active`, `effective_from`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_incentive_slabs` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `target_rule_id` CHAR(36) NOT NULL,
  `slab_order` INTEGER NOT NULL DEFAULT 1,
  `from_set` DECIMAL(9, 4) NOT NULL,
  `to_set` DECIMAL(9, 4) NULL,
  `incentive_per_set` DECIMAL(19, 4) NOT NULL,
  INDEX `mfg_incentive_slabs_target_rule_id_slab_order_idx`(`target_rule_id`, `slab_order`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_incentive_entries` (
  `id` CHAR(36) NOT NULL,
  `company_id` CHAR(36) NOT NULL,
  `entry_no` VARCHAR(255) NOT NULL,
  `work_date` DATE NOT NULL,
  `employee_id` CHAR(36) NOT NULL,
  `work_order_id` CHAR(36) NOT NULL,
  `work_order_stage_id` CHAR(36) NOT NULL,
  `assignment_id` CHAR(36) NULL,
  `target_rule_id` CHAR(36) NULL,
  `sets_completed` DECIMAL(19, 4) NOT NULL,
  `qc_approved_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `gross_incentive` DECIMAL(19, 4) NOT NULL,
  `adjustment_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
  `adjustment_reason` TEXT NULL,
  `net_incentive` DECIMAL(19, 4) NOT NULL,
  `currency` VARCHAR(16) NOT NULL DEFAULT 'LKR',
  `status` VARCHAR(255) NOT NULL DEFAULT 'pending_qc',
  `approved_by` CHAR(36) NULL,
  `approved_at` DATETIME(3) NULL,
  `payroll_run_id` CHAR(36) NULL,
  `payroll_item_id` CHAR(36) NULL,
  `dedupe_key` VARCHAR(255) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `mfg_incentive_entries_company_id_entry_no_key`(`company_id`, `entry_no`),
  UNIQUE INDEX `mfg_incentive_entries_company_id_dedupe_key_key`(`company_id`, `dedupe_key`),
  INDEX `mfg_incentive_entries_company_id_employee_id_work_date_idx`(`company_id`, `employee_id`, `work_date`),
  INDEX `mfg_incentive_entries_company_id_status_work_date_idx`(`company_id`, `status`, `work_date`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `work_order_status_history` ADD CONSTRAINT `work_order_status_history_work_order_id_fkey` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `work_order_stages` ADD CONSTRAINT `work_order_stages_work_order_id_fkey` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `mfg_team_members` ADD CONSTRAINT `mfg_team_members_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `mfg_teams`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `work_order_assignments` ADD CONSTRAINT `work_order_assignments_work_order_id_fkey` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `work_order_assignments` ADD CONSTRAINT `work_order_assignments_work_order_stage_id_fkey` FOREIGN KEY (`work_order_stage_id`) REFERENCES `work_order_stages`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `work_order_progress_logs` ADD CONSTRAINT `work_order_progress_logs_work_order_id_fkey` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `work_order_progress_logs` ADD CONSTRAINT `work_order_progress_logs_work_order_stage_id_fkey` FOREIGN KEY (`work_order_stage_id`) REFERENCES `work_order_stages`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `qc_inspections` ADD CONSTRAINT `qc_inspections_work_order_id_fkey` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `rework_orders` ADD CONSTRAINT `rework_orders_qc_inspection_id_fkey` FOREIGN KEY (`qc_inspection_id`) REFERENCES `qc_inspections`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `rework_orders` ADD CONSTRAINT `rework_orders_work_order_id_fkey` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `finished_goods_batches` ADD CONSTRAINT `finished_goods_batches_work_order_id_fkey` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `mfg_incentive_slabs` ADD CONSTRAINT `mfg_incentive_slabs_target_rule_id_fkey` FOREIGN KEY (`target_rule_id`) REFERENCES `mfg_target_rules`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
