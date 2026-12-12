-- CreateTable
CREATE TABLE `companies` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `base_currency` CHAR(3) NOT NULL DEFAULT 'LKR',
    `timezone` VARCHAR(255) NOT NULL DEFAULT 'Asia/Colombo',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `branches` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `branches_company_id_idx`(`company_id`),
    UNIQUE INDEX `branches_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `users` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `full_name` VARCHAR(255) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'active',
    `mfa_enabled` BOOLEAN NOT NULL DEFAULT false,
    `mfa_secret_enc` VARCHAR(512) NULL,
    `failed_attempts` INTEGER NOT NULL DEFAULT 0,
    `locked_until` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_sessions` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `refresh_hash` VARCHAR(255) NOT NULL,
    `company_id` CHAR(36) NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `absolute_expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `ip` VARCHAR(255) NULL,
    `user_agent` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `last_used_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `user_sessions_refresh_hash_key`(`refresh_hash`),
    INDEX `user_sessions_user_id_idx`(`user_id`),
    INDEX `user_sessions_family_id_idx`(`family_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `permissions` (
    `id` CHAR(36) NOT NULL,
    `key` VARCHAR(255) NOT NULL,
    `description` TEXT NOT NULL,

    UNIQUE INDEX `permissions_key_key`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `roles` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NULL,
    `name` VARCHAR(255) NOT NULL,
    `is_system` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `roles_company_id_idx`(`company_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `role_permissions` (
    `role_id` CHAR(36) NOT NULL,
    `permission_id` CHAR(36) NOT NULL,

    INDEX `role_permissions_permission_id_idx`(`permission_id`),
    PRIMARY KEY (`role_id`, `permission_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_role_assignments` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `role_id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `user_role_assignments_user_id_idx`(`user_id`),
    INDEX `user_role_assignments_company_id_idx`(`company_id`),
    INDEX `user_role_assignments_role_id_idx`(`role_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NULL,
    `user_id` CHAR(36) NULL,
    `module` VARCHAR(255) NOT NULL,
    `action` VARCHAR(255) NOT NULL,
    `entity_type` VARCHAR(255) NOT NULL,
    `entity_id` VARCHAR(255) NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `ip` VARCHAR(255) NULL,
    `correlation_id` VARCHAR(255) NULL,
    `seq` INTEGER NULL,
    `prev_hash` VARCHAR(255) NULL,
    `hash` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_company_id_created_at_idx`(`company_id`, `created_at`),
    INDEX `audit_logs_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    INDEX `audit_logs_user_id_idx`(`user_id`),
    UNIQUE INDEX `audit_logs_company_id_seq_key`(`company_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_chain_heads` (
    `company_id` CHAR(36) NOT NULL,
    `last_seq` INTEGER NOT NULL DEFAULT 0,
    `last_hash` VARCHAR(255) NULL,

    PRIMARY KEY (`company_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_templates` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `type` VARCHAR(255) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `body` TEXT NOT NULL,
    `email_subject` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `notification_templates_company_id_type_key`(`company_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `type` VARCHAR(255) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `body` TEXT NOT NULL,
    `data` JSON NULL,
    `in_app` BOOLEAN NOT NULL DEFAULT true,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notifications_user_id_read_at_created_at_idx`(`user_id`, `read_at`, `created_at`),
    INDEX `notifications_company_id_idx`(`company_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_preferences` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `type` VARCHAR(255) NOT NULL,
    `channel` VARCHAR(255) NOT NULL,
    `enabled` BOOLEAN NOT NULL,

    UNIQUE INDEX `notification_preferences_user_id_company_id_type_channel_key`(`user_id`, `company_id`, `type`, `channel`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_deliveries` (
    `id` CHAR(36) NOT NULL,
    `notification_id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `channel` VARCHAR(255) NOT NULL DEFAULT 'email',
    `to_address` VARCHAR(255) NOT NULL,
    `subject` VARCHAR(255) NOT NULL,
    `body_text` TEXT NOT NULL,
    `body_html` TEXT NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'pending',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `next_attempt_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `last_error` TEXT NULL,
    `sent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notification_deliveries_status_next_attempt_at_idx`(`status`, `next_attempt_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `workflow_definitions` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `entity_type` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `version` INTEGER NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `workflow_definitions_company_id_entity_type_idx`(`company_id`, `entity_type`),
    UNIQUE INDEX `workflow_definitions_company_id_entity_type_version_key`(`company_id`, `entity_type`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `workflow_steps` (
    `id` CHAR(36) NOT NULL,
    `definition_id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `step_order` INTEGER NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `approver_type` VARCHAR(255) NOT NULL,
    `approver_id` CHAR(36) NOT NULL,
    `condition` JSON NULL,
    `sla_hours` INTEGER NULL,
    `escalate_to_user_id` CHAR(36) NULL,
    `allow_self_approval` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `workflow_steps_definition_id_step_order_key`(`definition_id`, `step_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `workflow_instances` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `definition_id` CHAR(36) NOT NULL,
    `entity_type` VARCHAR(255) NOT NULL,
    `entity_id` VARCHAR(255) NOT NULL,
    `requester_id` CHAR(36) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'pending',
    `current_step_order` INTEGER NULL,
    `round` INTEGER NOT NULL DEFAULT 1,
    `context` JSON NULL,
    `submitted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completed_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,

    INDEX `workflow_instances_company_id_entity_type_entity_id_idx`(`company_id`, `entity_type`, `entity_id`),
    INDEX `workflow_instances_company_id_status_idx`(`company_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `workflow_tasks` (
    `id` CHAR(36) NOT NULL,
    `instance_id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `step_order` INTEGER NOT NULL,
    `round` INTEGER NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'pending',
    `source` VARCHAR(255) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `workflow_tasks_user_id_status_idx`(`user_id`, `status`),
    UNIQUE INDEX `workflow_tasks_instance_id_step_order_round_user_id_key`(`instance_id`, `step_order`, `round`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `workflow_actions` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `instance_id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `round` INTEGER NOT NULL,
    `step_order` INTEGER NULL,
    `actor_id` CHAR(36) NULL,
    `action` VARCHAR(255) NOT NULL,
    `comment` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `workflow_actions_seq_key`(`seq`),
    INDEX `workflow_actions_instance_id_created_at_idx`(`instance_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `workflow_delegations` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `from_user_id` CHAR(36) NOT NULL,
    `to_user_id` CHAR(36) NOT NULL,
    `valid_from` DATETIME(3) NOT NULL,
    `valid_to` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `workflow_delegations_company_id_from_user_id_idx`(`company_id`, `from_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `number_sequences` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `key` VARCHAR(255) NOT NULL,
    `period` VARCHAR(255) NOT NULL DEFAULT '',
    `next_value` INTEGER NOT NULL DEFAULT 1,

    UNIQUE INDEX `number_sequences_company_id_key_period_key`(`company_id`, `key`, `period`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `number_sequence_configs` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `key` VARCHAR(255) NOT NULL,
    `prefix` VARCHAR(255) NOT NULL,
    `padding` INTEGER NOT NULL,
    `reset_period` VARCHAR(255) NOT NULL DEFAULT 'never',

    UNIQUE INDEX `number_sequence_configs_company_id_key_key`(`company_id`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `settings` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `key` VARCHAR(255) NOT NULL,
    `value` JSON NOT NULL,
    `updated_by` CHAR(36) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `settings_company_id_key_key`(`company_id`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `outbox_events` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `type` VARCHAR(255) NOT NULL,
    `payload` JSON NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'pending',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `available_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processed_at` DATETIME(3) NULL,
    `last_error` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `outbox_events_status_available_at_idx`(`status`, `available_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `outbox_handled` (
    `event_id` CHAR(36) NOT NULL,
    `handler` VARCHAR(255) NOT NULL,
    `handled_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`event_id`, `handler`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `documents` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `owner_type` VARCHAR(255) NOT NULL,
    `owner_id` VARCHAR(255) NOT NULL,
    `filename` VARCHAR(255) NOT NULL,
    `mime` VARCHAR(255) NOT NULL,
    `size` INTEGER NOT NULL,
    `sha256` VARCHAR(255) NOT NULL,
    `storage_key` VARCHAR(255) NOT NULL,
    `uploaded_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `documents_storage_key_key`(`storage_key`),
    INDEX `documents_company_id_owner_type_owner_id_idx`(`company_id`, `owner_type`, `owner_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `job_grades` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `level` INTEGER NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `job_grades_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `designations` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `job_grade_id` CHAR(36) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `designations_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `departments` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `parent_id` CHAR(36) NULL,
    `head_employee_id` CHAR(36) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `departments_parent_id_idx`(`parent_id`),
    UNIQUE INDEX `departments_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `teams` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `department_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `lead_employee_id` CHAR(36) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `teams_company_id_department_id_name_key`(`company_id`, `department_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employees` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `employee_no` VARCHAR(255) NOT NULL,
    `user_id` CHAR(36) NULL,
    `first_name` VARCHAR(255) NOT NULL,
    `last_name` VARCHAR(255) NOT NULL,
    `preferred_name` VARCHAR(255) NULL,
    `date_of_birth` DATE NOT NULL,
    `gender` VARCHAR(255) NULL,
    `marital_status` VARCHAR(255) NULL,
    `national_id_enc` VARCHAR(512) NULL,
    `national_id_hash` VARCHAR(255) NULL,
    `personal_email` VARCHAR(255) NULL,
    `work_email` VARCHAR(255) NULL,
    `phone` VARCHAR(255) NULL,
    `department_id` CHAR(36) NOT NULL,
    `team_id` CHAR(36) NULL,
    `designation_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NOT NULL,
    `manager_id` CHAR(36) NULL,
    `employment_type` VARCHAR(255) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'active',
    `hire_date` DATE NOT NULL,
    `confirmation_date` DATE NULL,
    `termination_date` DATE NULL,
    `termination_reason` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employees_user_id_key`(`user_id`),
    INDEX `employees_company_id_status_idx`(`company_id`, `status`),
    INDEX `employees_department_id_idx`(`department_id`),
    INDEX `employees_manager_id_idx`(`manager_id`),
    INDEX `employees_branch_id_idx`(`branch_id`),
    UNIQUE INDEX `employees_company_id_employee_no_key`(`company_id`, `employee_no`),
    UNIQUE INDEX `employees_company_id_national_id_hash_key`(`company_id`, `national_id_hash`),
    UNIQUE INDEX `employees_company_id_work_email_key`(`company_id`, `work_email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_addresses` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `type` VARCHAR(255) NOT NULL,
    `line1` VARCHAR(255) NOT NULL,
    `line2` VARCHAR(255) NULL,
    `city` VARCHAR(255) NOT NULL,
    `district` VARCHAR(255) NULL,
    `postal_code` VARCHAR(255) NULL,
    `country` CHAR(2) NOT NULL DEFAULT 'LK',
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employee_addresses_employee_id_type_key`(`employee_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_emergency_contacts` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `relationship` VARCHAR(255) NOT NULL,
    `phone` VARCHAR(255) NOT NULL,
    `email` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `employee_emergency_contacts_employee_id_idx`(`employee_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employment_history` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `company_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `effective_date` DATE NOT NULL,
    `change_type` VARCHAR(255) NOT NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `changed_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `employment_history_seq_key`(`seq`),
    INDEX `employment_history_employee_id_seq_idx`(`employee_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leave_types` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `is_paid` BOOLEAN NOT NULL DEFAULT true,
    `annual_days` DECIMAL(6, 2) NOT NULL DEFAULT 0,
    `accrual_method` VARCHAR(255) NOT NULL DEFAULT 'upfront',
    `carry_forward_max` DECIMAL(6, 2) NOT NULL DEFAULT 0,
    `allow_half_day` BOOLEAN NOT NULL DEFAULT true,
    `max_consecutive_days` INTEGER NULL,
    `requires_approval` BOOLEAN NOT NULL DEFAULT true,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `leave_types_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `holidays` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `kind` VARCHAR(255) NOT NULL DEFAULT 'public',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `holidays_company_id_date_key`(`company_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leave_requests` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `request_no` VARCHAR(255) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `leave_type_id` CHAR(36) NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `half_day` VARCHAR(255) NULL,
    `days` DECIMAL(6, 2) NOT NULL,
    `reason` TEXT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'pending',
    `workflow_instance_id` CHAR(36) NULL,
    `decided_at` DATETIME(3) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `leave_requests_employee_id_status_idx`(`employee_id`, `status`),
    INDEX `leave_requests_company_id_start_date_idx`(`company_id`, `start_date`),
    UNIQUE INDEX `leave_requests_company_id_request_no_key`(`company_id`, `request_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leave_ledger` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `company_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `leave_type_id` CHAR(36) NOT NULL,
    `year` INTEGER NOT NULL,
    `entry_type` VARCHAR(255) NOT NULL,
    `days` DECIMAL(6, 2) NOT NULL,
    `leave_request_id` CHAR(36) NULL,
    `period` VARCHAR(255) NULL,
    `effective_date` DATE NOT NULL,
    `note` TEXT NULL,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `leave_ledger_seq_key`(`seq`),
    INDEX `leave_ledger_employee_id_leave_type_id_year_idx`(`employee_id`, `leave_type_id`, `year`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shifts` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `start_time` VARCHAR(255) NOT NULL,
    `end_time` VARCHAR(255) NOT NULL,
    `break_minutes` INTEGER NOT NULL DEFAULT 0,
    `late_grace_minutes` INTEGER NOT NULL DEFAULT 0,
    `early_grace_minutes` INTEGER NOT NULL DEFAULT 0,
    `overtime_after_minutes` INTEGER NULL,
    `min_overtime_minutes` INTEGER NOT NULL DEFAULT 0,
    `half_day_below_minutes` INTEGER NULL,
    `working_days` JSON NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `shifts_company_id_name_key`(`company_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shift_assignments` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `shift_id` CHAR(36) NOT NULL,
    `valid_from` DATE NOT NULL,
    `valid_to` DATE NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `shift_assignments_employee_id_valid_from_idx`(`employee_id`, `valid_from`),
    INDEX `shift_assignments_shift_id_idx`(`shift_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attendance_punches` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `punched_at` DATETIME(3) NOT NULL,
    `work_date` DATE NOT NULL,
    `direction` VARCHAR(255) NOT NULL,
    `source` VARCHAR(255) NOT NULL,
    `device_id` VARCHAR(255) NOT NULL DEFAULT '',
    `reason` TEXT NULL,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `attendance_punches_employee_id_work_date_idx`(`employee_id`, `work_date`),
    INDEX `attendance_punches_company_id_work_date_idx`(`company_id`, `work_date`),
    UNIQUE INDEX `attendance_punches_employee_id_punched_at_direction_device_i_key`(`employee_id`, `punched_at`, `direction`, `device_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attendance_records` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `first_in` DATETIME(3) NULL,
    `last_out` DATETIME(3) NULL,
    `worked_minutes` INTEGER NOT NULL DEFAULT 0,
    `late_minutes` INTEGER NOT NULL DEFAULT 0,
    `early_leave_minutes` INTEGER NOT NULL DEFAULT 0,
    `overtime_minutes` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(255) NOT NULL,
    `source` VARCHAR(255) NOT NULL,
    `shift_id` CHAR(36) NULL,
    `leave_request_id` CHAR(36) NULL,
    `leave_half_day` BOOLEAN NOT NULL DEFAULT false,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `attendance_records_company_id_date_idx`(`company_id`, `date`),
    INDEX `attendance_records_leave_request_id_idx`(`leave_request_id`),
    UNIQUE INDEX `attendance_records_employee_id_date_key`(`employee_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attendance_corrections` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `correction_no` VARCHAR(255) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `proposed_in` DATETIME(3) NULL,
    `proposed_out` DATETIME(3) NULL,
    `reason` TEXT NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'pending',
    `workflow_instance_id` CHAR(36) NULL,
    `decided_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `attendance_corrections_employee_id_date_idx`(`employee_id`, `date`),
    UNIQUE INDEX `attendance_corrections_company_id_correction_no_key`(`company_id`, `correction_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_lead_sources` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `crm_lead_sources_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_scoring_rules` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `field` VARCHAR(255) NOT NULL,
    `operator` VARCHAR(255) NOT NULL,
    `value` VARCHAR(255) NULL,
    `points` INTEGER NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `crm_scoring_rules_company_id_is_active_idx`(`company_id`, `is_active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_customer_categories` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `crm_customer_categories_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_leads` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `lead_no` VARCHAR(255) NOT NULL,
    `first_name` VARCHAR(255) NOT NULL,
    `last_name` VARCHAR(255) NOT NULL,
    `company_name` VARCHAR(255) NULL,
    `job_title` VARCHAR(255) NULL,
    `email` VARCHAR(255) NULL,
    `email_norm` VARCHAR(255) NULL,
    `phone` VARCHAR(255) NULL,
    `phone_key` VARCHAR(255) NULL,
    `name_key` VARCHAR(255) NOT NULL,
    `source_id` CHAR(36) NULL,
    `campaign_id` CHAR(36) NULL,
    `industry` VARCHAR(255) NULL,
    `city` VARCHAR(255) NULL,
    `country` CHAR(2) NULL,
    `estimated_value` DECIMAL(19, 4) NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'new',
    `status_reason` TEXT NULL,
    `score` INTEGER NOT NULL DEFAULT 0,
    `score_detail` JSON NULL,
    `owner_id` CHAR(36) NULL,
    `branch_id` CHAR(36) NULL,
    `notes` TEXT NULL,
    `converted_customer_id` CHAR(36) NULL,
    `converted_opportunity_id` CHAR(36) NULL,
    `converted_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `crm_leads_company_id_status_idx`(`company_id`, `status`),
    INDEX `crm_leads_company_id_email_norm_idx`(`company_id`, `email_norm`),
    INDEX `crm_leads_company_id_phone_key_idx`(`company_id`, `phone_key`),
    INDEX `crm_leads_company_id_name_key_idx`(`company_id`, `name_key`),
    INDEX `crm_leads_owner_id_idx`(`owner_id`),
    UNIQUE INDEX `crm_leads_company_id_lead_no_key`(`company_id`, `lead_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_lead_history` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `company_id` CHAR(36) NOT NULL,
    `lead_id` CHAR(36) NOT NULL,
    `change_type` VARCHAR(255) NOT NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `changed_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `crm_lead_history_seq_key`(`seq`),
    INDEX `crm_lead_history_lead_id_seq_idx`(`lead_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_customers` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `customer_code` VARCHAR(255) NOT NULL,
    `type` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `legal_name` VARCHAR(255) NULL,
    `category_id` CHAR(36) NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'active',
    `email` VARCHAR(255) NULL,
    `phone` VARCHAR(255) NULL,
    `website` VARCHAR(255) NULL,
    `registration_no` VARCHAR(255) NULL,
    `tax_id` VARCHAR(255) NULL,
    `credit_limit` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `payment_terms_days` INTEGER NOT NULL DEFAULT 0,
    `currency` CHAR(3) NULL,
    `owner_id` CHAR(36) NULL,
    `branch_id` CHAR(36) NULL,
    `notes` TEXT NULL,
    `source_lead_id` CHAR(36) NULL,
    `archived_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `crm_customers_company_id_status_idx`(`company_id`, `status`),
    INDEX `crm_customers_company_id_name_idx`(`company_id`, `name`),
    UNIQUE INDEX `crm_customers_company_id_customer_code_key`(`company_id`, `customer_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_customer_addresses` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `customer_id` CHAR(36) NOT NULL,
    `type` VARCHAR(255) NOT NULL,
    `line1` VARCHAR(255) NOT NULL,
    `line2` VARCHAR(255) NULL,
    `city` VARCHAR(255) NOT NULL,
    `district` VARCHAR(255) NULL,
    `postal_code` VARCHAR(255) NULL,
    `country` CHAR(2) NOT NULL DEFAULT 'LK',
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `crm_customer_addresses_customer_id_type_key`(`customer_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_customer_contacts` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `customer_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `job_title` VARCHAR(255) NULL,
    `email` VARCHAR(255) NULL,
    `phone` VARCHAR(255) NULL,
    `is_primary` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `crm_customer_contacts_customer_id_idx`(`customer_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_pipelines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `crm_pipelines_company_id_name_key`(`company_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_pipeline_stages` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `pipeline_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `position` INTEGER NOT NULL,
    `probability` DECIMAL(9, 6) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `crm_pipeline_stages_pipeline_id_position_idx`(`pipeline_id`, `position`),
    UNIQUE INDEX `crm_pipeline_stages_pipeline_id_name_key`(`pipeline_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_opportunities` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `pipeline_id` CHAR(36) NOT NULL,
    `stage_id` CHAR(36) NOT NULL,
    `customer_id` CHAR(36) NULL,
    `lead_id` CHAR(36) NULL,
    `value` DECIMAL(19, 4) NOT NULL,
    `currency` CHAR(3) NULL,
    `expected_close_date` DATE NULL,
    `probability` DECIMAL(9, 6) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'open',
    `owner_id` CHAR(36) NULL,
    `branch_id` CHAR(36) NULL,
    `close_reason` TEXT NULL,
    `closed_at` DATETIME(3) NULL,
    `stage_entered_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `crm_opportunities_company_id_status_idx`(`company_id`, `status`),
    INDEX `crm_opportunities_pipeline_id_stage_id_idx`(`pipeline_id`, `stage_id`),
    INDEX `crm_opportunities_owner_id_idx`(`owner_id`),
    INDEX `crm_opportunities_customer_id_idx`(`customer_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_opportunity_history` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `company_id` CHAR(36) NOT NULL,
    `opportunity_id` CHAR(36) NOT NULL,
    `change_type` VARCHAR(255) NOT NULL,
    `from_stage_id` CHAR(36) NULL,
    `to_stage_id` CHAR(36) NULL,
    `note` TEXT NULL,
    `changed_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `crm_opportunity_history_seq_key`(`seq`),
    INDEX `crm_opportunity_history_opportunity_id_seq_idx`(`opportunity_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_activities` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `type` VARCHAR(255) NOT NULL,
    `subject` VARCHAR(255) NOT NULL,
    `body` TEXT NULL,
    `lead_id` CHAR(36) NULL,
    `customer_id` CHAR(36) NULL,
    `opportunity_id` CHAR(36) NULL,
    `ticket_id` CHAR(36) NULL,
    `owner_id` CHAR(36) NULL,
    `occurred_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `due_at` DATETIME(3) NULL,
    `reminder_at` DATETIME(3) NULL,
    `reminder_sent_at` DATETIME(3) NULL,
    `completed_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `crm_activities_company_id_owner_id_completed_at_idx`(`company_id`, `owner_id`, `completed_at`),
    INDEX `crm_activities_lead_id_idx`(`lead_id`),
    INDEX `crm_activities_customer_id_idx`(`customer_id`),
    INDEX `crm_activities_opportunity_id_idx`(`opportunity_id`),
    INDEX `crm_activities_ticket_id_idx`(`ticket_id`),
    INDEX `crm_activities_reminder_at_idx`(`reminder_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_campaigns` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `channel` VARCHAR(255) NOT NULL,
    `budget` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `actual_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `start_date` DATE NULL,
    `end_date` DATE NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `description` TEXT NULL,
    `owner_id` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `crm_campaigns_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `crm_campaigns_company_id_name_key`(`company_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_campaign_members` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `campaign_id` CHAR(36) NOT NULL,
    `lead_id` CHAR(36) NULL,
    `customer_id` CHAR(36) NULL,
    `responded_at` DATETIME(3) NULL,
    `note` TEXT NULL,
    `added_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `crm_campaign_members_campaign_id_idx`(`campaign_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_tickets` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `ticket_no` VARCHAR(255) NOT NULL,
    `customer_id` CHAR(36) NOT NULL,
    `subject` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `priority` VARCHAR(255) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'open',
    `is_complaint` BOOLEAN NOT NULL DEFAULT false,
    `assignee_id` CHAR(36) NULL,
    `branch_id` CHAR(36) NULL,
    `sla_due_at` DATETIME(3) NOT NULL,
    `resolution` TEXT NULL,
    `resolved_at` DATETIME(3) NULL,
    `closed_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `crm_tickets_company_id_status_idx`(`company_id`, `status`),
    INDEX `crm_tickets_assignee_id_idx`(`assignee_id`),
    INDEX `crm_tickets_customer_id_idx`(`customer_id`),
    UNIQUE INDEX `crm_tickets_company_id_ticket_no_key`(`company_id`, `ticket_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_ticket_comments` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `company_id` CHAR(36) NOT NULL,
    `ticket_id` CHAR(36) NOT NULL,
    `author_id` CHAR(36) NULL,
    `body` TEXT NOT NULL,
    `is_internal` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `crm_ticket_comments_seq_key`(`seq`),
    INDEX `crm_ticket_comments_ticket_id_seq_idx`(`ticket_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_ticket_history` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `company_id` CHAR(36) NOT NULL,
    `ticket_id` CHAR(36) NOT NULL,
    `change_type` VARCHAR(255) NOT NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `changed_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `crm_ticket_history_seq_key`(`seq`),
    INDEX `crm_ticket_history_ticket_id_seq_idx`(`ticket_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recruitment_stages` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `kind` VARCHAR(255) NOT NULL DEFAULT 'in_progress',
    `position` INTEGER NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `recruitment_stages_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vacancies` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `vacancy_no` VARCHAR(255) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `department_id` CHAR(36) NOT NULL,
    `designation_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NOT NULL,
    `hiring_manager_id` CHAR(36) NULL,
    `headcount` INTEGER NOT NULL,
    `filled_count` INTEGER NOT NULL DEFAULT 0,
    `employment_type` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `workflow_instance_id` CHAR(36) NULL,
    `opened_at` DATETIME(3) NULL,
    `closed_at` DATETIME(3) NULL,
    `close_reason` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `vacancies_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `vacancies_company_id_vacancy_no_key`(`company_id`, `vacancy_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `candidates` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `first_name` VARCHAR(255) NOT NULL,
    `last_name` VARCHAR(255) NOT NULL,
    `email` VARCHAR(255) NULL,
    `email_norm` VARCHAR(255) NULL,
    `phone` VARCHAR(255) NULL,
    `phone_norm` VARCHAR(255) NULL,
    `source` VARCHAR(255) NOT NULL,
    `source_detail` TEXT NULL,
    `current_employer` VARCHAR(255) NULL,
    `notes` TEXT NULL,
    `consent_given` BOOLEAN NOT NULL DEFAULT false,
    `consent_at` DATETIME(3) NULL,
    `retention_until` DATE NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'active',
    `anonymised_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `candidates_company_id_status_idx`(`company_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recruitment_applications` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `candidate_id` CHAR(36) NOT NULL,
    `vacancy_id` CHAR(36) NOT NULL,
    `stage_id` CHAR(36) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'active',
    `rejection_reason` TEXT NULL,
    `notes` TEXT NULL,
    `applied_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `decided_at` DATETIME(3) NULL,
    `hired_employee_id` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `recruitment_applications_vacancy_id_status_idx`(`vacancy_id`, `status`),
    INDEX `recruitment_applications_company_id_stage_id_idx`(`company_id`, `stage_id`),
    UNIQUE INDEX `recruitment_applications_candidate_id_vacancy_id_key`(`candidate_id`, `vacancy_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `application_stage_history` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `company_id` CHAR(36) NOT NULL,
    `application_id` CHAR(36) NOT NULL,
    `from_stage_id` CHAR(36) NULL,
    `to_stage_id` CHAR(36) NOT NULL,
    `from_code` VARCHAR(255) NULL,
    `to_code` VARCHAR(255) NOT NULL,
    `changed_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `application_stage_history_seq_key`(`seq`),
    INDEX `application_stage_history_application_id_seq_idx`(`application_id`, `seq`),
    INDEX `application_stage_history_company_id_to_code_idx`(`company_id`, `to_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `interviews` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `application_id` CHAR(36) NOT NULL,
    `scheduled_at` DATETIME(3) NOT NULL,
    `duration_minutes` INTEGER NOT NULL,
    `mode` VARCHAR(255) NOT NULL,
    `location` VARCHAR(255) NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'scheduled',
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `interviews_application_id_idx`(`application_id`),
    INDEX `interviews_company_id_scheduled_at_idx`(`company_id`, `scheduled_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `interview_panel_members` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `interview_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,

    INDEX `interview_panel_members_employee_id_idx`(`employee_id`),
    UNIQUE INDEX `interview_panel_members_interview_id_employee_id_key`(`interview_id`, `employee_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `interview_feedback` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `interview_id` CHAR(36) NOT NULL,
    `interviewer_id` CHAR(36) NOT NULL,
    `rating` INTEGER NOT NULL,
    `recommendation` VARCHAR(255) NOT NULL,
    `comments` TEXT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `submitted_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `interview_feedback_interview_id_interviewer_id_key`(`interview_id`, `interviewer_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `job_offers` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `application_id` CHAR(36) NOT NULL,
    `offered_salary` DECIMAL(19, 4) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `start_date` DATE NOT NULL,
    `expiry_date` DATE NOT NULL,
    `notes` TEXT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `workflow_instance_id` CHAR(36) NULL,
    `sent_at` DATETIME(3) NULL,
    `responded_at` DATETIME(3) NULL,
    `decline_reason` TEXT NULL,
    `hired_employee_id` CHAR(36) NULL,
    `hired_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `job_offers_application_id_idx`(`application_id`),
    INDEX `job_offers_company_id_status_idx`(`company_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `performance_rating_levels` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `value` INTEGER NOT NULL,
    `label` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `performance_rating_levels_company_id_value_key`(`company_id`, `value`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `performance_competencies` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `performance_competencies_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `performance_kpis` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `unit` VARCHAR(255) NOT NULL,
    `target_type` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `performance_kpis_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `performance_cycles` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `self_due_date` DATE NULL,
    `manager_due_date` DATE NULL,
    `goals_share` DECIMAL(5, 2) NOT NULL DEFAULT 70,
    `scope` JSON NOT NULL,
    `opened_at` DATETIME(3) NULL,
    `closed_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `performance_cycles_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `performance_cycles_company_id_name_key`(`company_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `performance_cycle_competencies` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `cycle_id` CHAR(36) NOT NULL,
    `competency_id` CHAR(36) NOT NULL,
    `weight` DECIMAL(5, 2) NOT NULL,

    UNIQUE INDEX `performance_cycle_competencies_cycle_id_competency_id_key`(`cycle_id`, `competency_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `performance_appraisals` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `appraisal_no` VARCHAR(255) NOT NULL,
    `cycle_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `self_score` DECIMAL(6, 2) NULL,
    `manager_score` DECIMAL(6, 2) NULL,
    `calibrated_score` DECIMAL(6, 2) NULL,
    `calibration_note` TEXT NULL,
    `final_score` DECIMAL(6, 2) NULL,
    `final_rating_value` INTEGER NULL,
    `final_rating_label` VARCHAR(255) NULL,
    `self_comment` TEXT NULL,
    `manager_comment` TEXT NULL,
    `final_summary` TEXT NULL,
    `ack_comment` TEXT NULL,
    `self_submitted_at` DATETIME(3) NULL,
    `manager_submitted_at` DATETIME(3) NULL,
    `manager_submitted_by` CHAR(36) NULL,
    `calibrated_at` DATETIME(3) NULL,
    `calibrated_by` CHAR(36) NULL,
    `finalized_at` DATETIME(3) NULL,
    `finalized_by` CHAR(36) NULL,
    `acknowledged_at` DATETIME(3) NULL,
    `self_reminded_at` DATETIME(3) NULL,
    `manager_reminded_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `performance_appraisals_employee_id_idx`(`employee_id`),
    INDEX `performance_appraisals_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `performance_appraisals_cycle_id_employee_id_key`(`cycle_id`, `employee_id`),
    UNIQUE INDEX `performance_appraisals_company_id_appraisal_no_key`(`company_id`, `appraisal_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `performance_appraisal_ratings` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `appraisal_id` CHAR(36) NOT NULL,
    `rater_role` VARCHAR(255) NOT NULL,
    `goal_id` CHAR(36) NULL,
    `competency_id` CHAR(36) NULL,
    `rating` INTEGER NOT NULL,
    `comment` TEXT NULL,
    `weight` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `performance_appraisal_ratings_appraisal_id_rater_role_idx`(`appraisal_id`, `rater_role`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `performance_appraisal_history` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `company_id` CHAR(36) NOT NULL,
    `appraisal_id` CHAR(36) NOT NULL,
    `from_status` VARCHAR(255) NULL,
    `to_status` VARCHAR(255) NOT NULL,
    `actor_user_id` CHAR(36) NOT NULL,
    `note` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `performance_appraisal_history_seq_key`(`seq`),
    INDEX `performance_appraisal_history_appraisal_id_seq_idx`(`appraisal_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `performance_goals` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `cycle_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `weight` DECIMAL(5, 2) NOT NULL,
    `target_value` DECIMAL(19, 4) NULL,
    `due_date` DATE NOT NULL,
    `progress_percent` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `status` VARCHAR(255) NOT NULL DEFAULT 'not_started',
    `kpi_id` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `performance_goals_cycle_id_employee_id_idx`(`cycle_id`, `employee_id`),
    INDEX `performance_goals_company_id_status_idx`(`company_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `performance_feedback` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `cycle_id` CHAR(36) NOT NULL,
    `subject_employee_id` CHAR(36) NOT NULL,
    `reviewer_employee_id` CHAR(36) NOT NULL,
    `requested_by_user_id` CHAR(36) NOT NULL,
    `is_anonymous` BOOLEAN NOT NULL DEFAULT false,
    `status` VARCHAR(255) NOT NULL DEFAULT 'requested',
    `due_date` DATE NULL,
    `rating` INTEGER NULL,
    `strengths` TEXT NULL,
    `improvements` TEXT NULL,
    `responded_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `performance_feedback_reviewer_employee_id_status_idx`(`reviewer_employee_id`, `status`),
    INDEX `performance_feedback_subject_employee_id_idx`(`subject_employee_id`),
    UNIQUE INDEX `performance_feedback_cycle_id_subject_employee_id_reviewer_e_key`(`cycle_id`, `subject_employee_id`, `reviewer_employee_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `training_records` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `record_no` VARCHAR(255) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `course` VARCHAR(255) NOT NULL,
    `provider` VARCHAR(255) NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'planned',
    `hours` DECIMAL(7, 2) NULL,
    `notes` TEXT NULL,
    `source` VARCHAR(255) NOT NULL DEFAULT 'hr',
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `training_records_employee_id_status_idx`(`employee_id`, `status`),
    UNIQUE INDEX `training_records_company_id_record_no_key`(`company_id`, `record_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_categories` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `parent_id` CHAR(36) NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `product_categories_parent_id_idx`(`parent_id`),
    UNIQUE INDEX `product_categories_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `units` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `decimals` INTEGER NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `units_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `unit_conversions` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `from_unit_id` CHAR(36) NOT NULL,
    `to_unit_id` CHAR(36) NOT NULL,
    `factor` DECIMAL(19, 6) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `unit_conversions_to_unit_id_idx`(`to_unit_id`),
    UNIQUE INDEX `unit_conversions_company_id_from_unit_id_to_unit_id_key`(`company_id`, `from_unit_id`, `to_unit_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `products` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `category_id` CHAR(36) NULL,
    `unit_id` CHAR(36) NOT NULL,
    `product_type` VARCHAR(255) NOT NULL DEFAULT 'finished_good',
    `is_stock_tracked` BOOLEAN NOT NULL DEFAULT true,
    `cost_price` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `selling_price` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `products_company_id_is_active_idx`(`company_id`, `is_active`),
    INDEX `products_company_id_product_type_idx`(`company_id`, `product_type`),
    INDEX `products_category_id_idx`(`category_id`),
    INDEX `products_unit_id_idx`(`unit_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_variants` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `sku` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `attributes` JSON NOT NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `cost_price` DECIMAL(19, 4) NULL,
    `selling_price` DECIMAL(19, 4) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `product_variants_product_id_idx`(`product_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `barcodes` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `is_primary` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `barcodes_variant_id_idx`(`variant_id`),
    UNIQUE INDEX `barcodes_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `warehouses` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `address` TEXT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `warehouses_branch_id_idx`(`branch_id`),
    UNIQUE INDEX `warehouses_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `warehouse_locations` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `warehouse_locations_company_id_idx`(`company_id`),
    UNIQUE INDEX `warehouse_locations_warehouse_id_code_key`(`warehouse_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_balances` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `qty_on_hand` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `qty_reserved` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `avg_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `stock_balances_company_id_warehouse_id_idx`(`company_id`, `warehouse_id`),
    UNIQUE INDEX `stock_balances_variant_id_warehouse_id_key`(`variant_id`, `warehouse_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_ledger` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `company_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `location_id` CHAR(36) NULL,
    `movement_type` VARCHAR(255) NOT NULL,
    `qty_change` DECIMAL(19, 4) NOT NULL,
    `unit_cost` DECIMAL(19, 4) NOT NULL,
    `balance_after` DECIMAL(19, 4) NOT NULL,
    `ref_type` VARCHAR(255) NOT NULL,
    `ref_id` VARCHAR(255) NOT NULL,
    `ref_no` VARCHAR(255) NULL,
    `line_ref` VARCHAR(255) NULL,
    `note` TEXT NULL,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `stock_ledger_seq_key`(`seq`),
    INDEX `stock_ledger_company_id_created_at_idx`(`company_id`, `created_at`),
    INDEX `stock_ledger_variant_id_warehouse_id_idx`(`variant_id`, `warehouse_id`),
    INDEX `stock_ledger_ref_type_ref_id_idx`(`ref_type`, `ref_id`),
    INDEX `stock_ledger_warehouse_id_idx`(`warehouse_id`),
    INDEX `stock_ledger_location_id_idx`(`location_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_reservations` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `qty_reserved` DECIMAL(19, 4) NOT NULL,
    `qty_open` DECIMAL(19, 4) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'active',
    `ref_type` VARCHAR(255) NOT NULL,
    `ref_id` VARCHAR(255) NOT NULL,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `closed_at` DATETIME(3) NULL,

    INDEX `stock_reservations_company_id_status_idx`(`company_id`, `status`),
    INDEX `stock_reservations_variant_id_warehouse_id_idx`(`variant_id`, `warehouse_id`),
    INDEX `stock_reservations_ref_type_ref_id_idx`(`ref_type`, `ref_id`),
    INDEX `stock_reservations_warehouse_id_idx`(`warehouse_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `reorder_levels` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `reorder_level` DECIMAL(19, 4) NOT NULL,
    `reorder_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `reorder_levels_company_id_idx`(`company_id`),
    INDEX `reorder_levels_warehouse_id_idx`(`warehouse_id`),
    UNIQUE INDEX `reorder_levels_variant_id_warehouse_id_key`(`variant_id`, `warehouse_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_transfers` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `transfer_no` VARCHAR(255) NOT NULL,
    `from_warehouse_id` CHAR(36) NOT NULL,
    `to_warehouse_id` CHAR(36) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `note` TEXT NULL,
    `dispatched_at` DATETIME(3) NULL,
    `dispatched_by` CHAR(36) NULL,
    `received_at` DATETIME(3) NULL,
    `received_by` CHAR(36) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `stock_transfers_company_id_status_idx`(`company_id`, `status`),
    INDEX `stock_transfers_from_warehouse_id_idx`(`from_warehouse_id`),
    INDEX `stock_transfers_to_warehouse_id_idx`(`to_warehouse_id`),
    UNIQUE INDEX `stock_transfers_company_id_transfer_no_key`(`company_id`, `transfer_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_transfer_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `transfer_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `qty` DECIMAL(19, 4) NOT NULL,
    `unit_cost` DECIMAL(19, 4) NULL,

    INDEX `stock_transfer_lines_company_id_idx`(`company_id`),
    INDEX `stock_transfer_lines_variant_id_idx`(`variant_id`),
    UNIQUE INDEX `stock_transfer_lines_transfer_id_variant_id_key`(`transfer_id`, `variant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_adjustments` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `adjustment_no` VARCHAR(255) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `reason` TEXT NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `note` TEXT NULL,
    `workflow_instance_id` CHAR(36) NULL,
    `posted_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `stock_adjustments_company_id_status_idx`(`company_id`, `status`),
    INDEX `stock_adjustments_warehouse_id_idx`(`warehouse_id`),
    UNIQUE INDEX `stock_adjustments_company_id_adjustment_no_key`(`company_id`, `adjustment_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_adjustment_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `adjustment_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `qty_change` DECIMAL(19, 4) NOT NULL,
    `unit_cost` DECIMAL(19, 4) NULL,

    INDEX `stock_adjustment_lines_company_id_idx`(`company_id`),
    INDEX `stock_adjustment_lines_variant_id_idx`(`variant_id`),
    UNIQUE INDEX `stock_adjustment_lines_adjustment_id_variant_id_key`(`adjustment_id`, `variant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `gl_account_categories` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `cash_flow_section` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `gl_account_categories_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `gl_accounts` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `type` VARCHAR(255) NOT NULL,
    `category_id` CHAR(36) NULL,
    `parent_id` CHAR(36) NULL,
    `is_postable` BOOLEAN NOT NULL DEFAULT true,
    `normal_balance` VARCHAR(255) NOT NULL,
    `is_cash` BOOLEAN NOT NULL DEFAULT false,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `description` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `gl_accounts_parent_id_idx`(`parent_id`),
    UNIQUE INDEX `gl_accounts_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fiscal_years` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `fiscal_years_company_id_name_key`(`company_id`, `name`),
    UNIQUE INDEX `fiscal_years_company_id_start_date_key`(`company_id`, `start_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fiscal_periods` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `fiscal_year_id` CHAR(36) NOT NULL,
    `number` INTEGER NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'open',
    `closed_at` DATETIME(3) NULL,
    `closed_by` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `fiscal_periods_company_id_start_date_idx`(`company_id`, `start_date`),
    UNIQUE INDEX `fiscal_periods_fiscal_year_id_number_key`(`fiscal_year_id`, `number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `journal_entries` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `entry_no` VARCHAR(255) NULL,
    `entry_date` DATE NOT NULL,
    `period_id` CHAR(36) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `source_type` VARCHAR(255) NULL,
    `source_id` VARCHAR(255) NULL,
    `reverses_id` CHAR(36) NULL,
    `reversed_by_id` CHAR(36) NULL,
    `description` TEXT NOT NULL,
    `posted_at` DATETIME(3) NULL,
    `posted_by` CHAR(36) NULL,
    `created_by` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `journal_entries_reverses_id_key`(`reverses_id`),
    INDEX `journal_entries_company_id_entry_date_idx`(`company_id`, `entry_date`),
    INDEX `journal_entries_period_id_idx`(`period_id`),
    UNIQUE INDEX `journal_entries_company_id_entry_no_key`(`company_id`, `entry_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `journal_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `entry_id` CHAR(36) NOT NULL,
    `line_no` INTEGER NOT NULL,
    `account_id` CHAR(36) NOT NULL,
    `debit` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `credit` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `memo` TEXT NULL,
    `branch_id` CHAR(36) NULL,
    `department_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `journal_lines_company_id_account_id_idx`(`company_id`, `account_id`),
    UNIQUE INDEX `journal_lines_entry_id_line_no_key`(`entry_id`, `line_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `posting_rules` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `event_type` VARCHAR(255) NOT NULL,
    `version` INTEGER NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `mapping` JSON NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT false,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `deactivated_at` DATETIME(3) NULL,

    UNIQUE INDEX `posting_rules_company_id_event_type_version_key`(`company_id`, `event_type`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `posting_failures` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `event_id` CHAR(36) NULL,
    `event_type` VARCHAR(255) NOT NULL,
    `payload` JSON NOT NULL,
    `error_code` VARCHAR(255) NOT NULL,
    `error_message` TEXT NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'open',
    `attempts` INTEGER NOT NULL DEFAULT 1,
    `last_attempt_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `resolved_at` DATETIME(3) NULL,
    `journal_entry_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `posting_failures_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `posting_failures_company_id_event_id_key`(`company_id`, `event_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fin_bank_accounts` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `gl_account_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `bank_name` VARCHAR(255) NOT NULL,
    `branch_name` VARCHAR(255) NULL,
    `account_number_enc` VARCHAR(512) NOT NULL,
    `account_number_hash` VARCHAR(255) NOT NULL,
    `account_number_last4` VARCHAR(255) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fin_bank_accounts_gl_account_id_key`(`gl_account_id`),
    UNIQUE INDEX `fin_bank_accounts_company_id_account_number_hash_key`(`company_id`, `account_number_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fin_tax_codes` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `rate` DECIMAL(9, 6) NOT NULL,
    `is_inclusive` BOOLEAN NOT NULL DEFAULT false,
    `effective_from` DATE NOT NULL,
    `effective_to` DATE NULL,
    `input_account_id` CHAR(36) NULL,
    `output_account_id` CHAR(36) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fin_tax_codes_company_id_code_effective_from_key`(`company_id`, `code`, `effective_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fin_subledger_docs` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `ledger` VARCHAR(255) NOT NULL,
    `kind` VARCHAR(255) NOT NULL,
    `doc_no` VARCHAR(255) NOT NULL,
    `party_id` CHAR(36) NOT NULL,
    `party_name` VARCHAR(255) NOT NULL,
    `doc_date` DATE NOT NULL,
    `due_date` DATE NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `allocated` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `status` VARCHAR(255) NOT NULL DEFAULT 'open',
    `reference` VARCHAR(255) NULL,
    `description` TEXT NULL,
    `source_type` VARCHAR(255) NULL,
    `source_id` VARCHAR(255) NULL,
    `journal_entry_id` CHAR(36) NOT NULL,
    `voided_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `fin_subledger_docs_company_id_ledger_party_id_status_idx`(`company_id`, `ledger`, `party_id`, `status`),
    INDEX `fin_subledger_docs_company_id_ledger_due_date_idx`(`company_id`, `ledger`, `due_date`),
    UNIQUE INDEX `fin_subledger_docs_company_id_ledger_party_id_doc_no_key`(`company_id`, `ledger`, `party_id`, `doc_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fin_payments` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `direction` VARCHAR(255) NOT NULL,
    `payment_no` VARCHAR(255) NOT NULL,
    `party_id` CHAR(36) NOT NULL,
    `party_name` VARCHAR(255) NOT NULL,
    `payment_date` DATE NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `allocated` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `method` VARCHAR(255) NOT NULL,
    `reference` VARCHAR(255) NULL,
    `bank_account_id` CHAR(36) NULL,
    `bank_name` VARCHAR(255) NULL,
    `bank_branch` VARCHAR(255) NULL,
    `cheque_no` VARCHAR(255) NULL,
    `cheque_date` DATE NULL,
    `cheque_status` VARCHAR(255) NULL,
    `cash_account_id` CHAR(36) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'posted',
    `source_type` VARCHAR(255) NULL,
    `source_id` VARCHAR(255) NULL,
    `journal_entry_id` CHAR(36) NOT NULL,
    `voided_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `fin_payments_company_id_direction_party_id_idx`(`company_id`, `direction`, `party_id`),
    UNIQUE INDEX `fin_payments_company_id_direction_payment_no_key`(`company_id`, `direction`, `payment_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fin_allocations` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `payment_id` CHAR(36) NULL,
    `from_doc_id` CHAR(36) NULL,
    `to_doc_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `allocated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `allocated_by` CHAR(36) NULL,

    INDEX `fin_allocations_to_doc_id_idx`(`to_doc_id`),
    INDEX `fin_allocations_payment_id_idx`(`payment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fin_reconciliations` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `bank_account_id` CHAR(36) NOT NULL,
    `statement_date` DATE NOT NULL,
    `statement_balance` DECIMAL(19, 4) NOT NULL,
    `book_balance` DECIMAL(19, 4) NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `completed_at` DATETIME(3) NULL,
    `completed_by` CHAR(36) NULL,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `fin_reconciliations_bank_account_id_status_idx`(`bank_account_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fin_statement_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `bank_account_id` CHAR(36) NOT NULL,
    `line_date` DATE NOT NULL,
    `description` TEXT NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `reference` VARCHAR(255) NULL,
    `line_hash` VARCHAR(255) NOT NULL,
    `matched_journal_line_id` CHAR(36) NULL,
    `matched_at` DATETIME(3) NULL,
    `matched_by` CHAR(36) NULL,
    `reconciliation_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `fin_statement_lines_matched_journal_line_id_key`(`matched_journal_line_id`),
    INDEX `fin_statement_lines_bank_account_id_line_date_idx`(`bank_account_id`, `line_date`),
    UNIQUE INDEX `fin_statement_lines_bank_account_id_line_hash_key`(`bank_account_id`, `line_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `projects` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `project_no` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `client_name` VARCHAR(255) NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'planning',
    `start_date` DATE NULL,
    `end_date` DATE NULL,
    `manager_id` CHAR(36) NULL,
    `branch_id` CHAR(36) NULL,
    `is_billable` BOOLEAN NOT NULL DEFAULT true,
    `budget_hours` DECIMAL(10, 2) NULL,
    `completed_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `projects_company_id_status_idx`(`company_id`, `status`),
    INDEX `projects_manager_id_idx`(`manager_id`),
    UNIQUE INDEX `projects_company_id_project_no_key`(`company_id`, `project_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_members` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `role` VARCHAR(255) NOT NULL DEFAULT 'member',
    `cost_rate` DECIMAL(19, 4) NULL,
    `allocation_pct` DECIMAL(5, 2) NOT NULL DEFAULT 100,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `joined_on` DATE NOT NULL DEFAULT (CURDATE()),
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `project_members_employee_id_idx`(`employee_id`),
    UNIQUE INDEX `project_members_project_id_employee_id_key`(`project_id`, `employee_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_milestones` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `due_date` DATE NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'pending',
    `achieved_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `project_milestones_project_id_due_date_idx`(`project_id`, `due_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_tasks` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `task_no` INTEGER NOT NULL,
    `milestone_id` CHAR(36) NULL,
    `title` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'todo',
    `priority` VARCHAR(255) NOT NULL DEFAULT 'medium',
    `assignee_id` CHAR(36) NULL,
    `estimate_hours` DECIMAL(8, 2) NULL,
    `start_date` DATE NULL,
    `due_date` DATE NULL,
    `completed_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `project_tasks_project_id_status_idx`(`project_id`, `status`),
    INDEX `project_tasks_assignee_id_status_idx`(`assignee_id`, `status`),
    UNIQUE INDEX `project_tasks_project_id_task_no_key`(`project_id`, `task_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_task_dependencies` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `task_id` CHAR(36) NOT NULL,
    `depends_on_task_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `project_task_dependencies_depends_on_task_id_idx`(`depends_on_task_id`),
    UNIQUE INDEX `project_task_dependencies_task_id_depends_on_task_id_key`(`task_id`, `depends_on_task_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_task_comments` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `task_id` CHAR(36) NOT NULL,
    `author_id` CHAR(36) NOT NULL,
    `body` TEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `project_task_comments_task_id_created_at_idx`(`task_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_budget_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `category` VARCHAR(255) NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `project_budget_lines_project_id_category_key`(`project_id`, `category`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_cost_rates` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `hourly_rate` DECIMAL(19, 4) NOT NULL,
    `effective_from` DATE NOT NULL,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `project_cost_rates_employee_id_effective_from_key`(`employee_id`, `effective_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `timesheets` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `timesheet_no` VARCHAR(255) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `total_hours` DECIMAL(8, 2) NOT NULL DEFAULT 0,
    `workflow_instance_id` CHAR(36) NULL,
    `submitted_at` DATETIME(3) NULL,
    `decided_at` DATETIME(3) NULL,
    `reversed_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `timesheets_employee_id_status_idx`(`employee_id`, `status`),
    INDEX `timesheets_company_id_period_start_idx`(`company_id`, `period_start`),
    UNIQUE INDEX `timesheets_company_id_timesheet_no_key`(`company_id`, `timesheet_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `time_entries` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `timesheet_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `task_id` CHAR(36) NULL,
    `work_date` DATE NOT NULL,
    `hours` DECIMAL(5, 2) NOT NULL,
    `is_billable` BOOLEAN NOT NULL DEFAULT true,
    `description` TEXT NULL,
    `cost_rate` DECIMAL(19, 4) NULL,
    `cost_amount` DECIMAL(19, 4) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `time_entries_timesheet_id_idx`(`timesheet_id`),
    INDEX `time_entries_project_id_work_date_idx`(`project_id`, `work_date`),
    INDEX `time_entries_employee_id_work_date_idx`(`employee_id`, `work_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_expenses` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `category` VARCHAR(255) NOT NULL,
    `expense_date` DATE NOT NULL,
    `description` TEXT NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `reference` VARCHAR(255) NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'recorded',
    `voided_at` DATETIME(3) NULL,
    `void_reason` TEXT NULL,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `project_expenses_project_id_expense_date_idx`(`project_id`, `expense_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_cost_entries` (
    `id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL AUTO_INCREMENT,
    `company_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NULL,
    `category` VARCHAR(255) NOT NULL,
    `kind` VARCHAR(255) NOT NULL,
    `source_type` VARCHAR(255) NOT NULL,
    `source_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `hours` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `effective_date` DATE NOT NULL,
    `note` TEXT NULL,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `project_cost_entries_seq_key`(`seq`),
    INDEX `project_cost_entries_project_id_category_idx`(`project_id`, `category`),
    INDEX `project_cost_entries_project_id_effective_date_idx`(`project_id`, `effective_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `salary_components` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `kind` VARCHAR(255) NOT NULL,
    `calc_type` VARCHAR(255) NOT NULL DEFAULT 'fixed',
    `default_value` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `is_taxable` BOOLEAN NOT NULL DEFAULT true,
    `is_statutory_base` BOOLEAN NOT NULL DEFAULT false,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `salary_components_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `salary_structures` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `salary_structures_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `salary_structure_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `structure_id` CHAR(36) NOT NULL,
    `component_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,

    UNIQUE INDEX `salary_structure_lines_structure_id_component_id_key`(`structure_id`, `component_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_salaries` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `structure_id` CHAR(36) NOT NULL,
    `basic_salary` DECIMAL(19, 4) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `effective_from` DATE NOT NULL,
    `effective_to` DATE NULL,
    `overrides` JSON NOT NULL,
    `reason` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `employee_salaries_company_id_employee_id_effective_from_idx`(`company_id`, `employee_id`, `effective_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `statutory_rules` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `rule_type` VARCHAR(255) NOT NULL,
    `rate_percent` DECIMAL(9, 6) NULL,
    `brackets` JSON NOT NULL,
    `base_type` VARCHAR(255) NOT NULL DEFAULT 'statutory_base',
    `effective_from` DATE NOT NULL,
    `effective_to` DATE NULL,
    `is_demo_seed` BOOLEAN NOT NULL DEFAULT false,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `statutory_rules_company_id_code_effective_from_idx`(`company_id`, `code`, `effective_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payroll_runs` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `run_no` VARCHAR(255) NOT NULL,
    `year` INTEGER NOT NULL,
    `month` INTEGER NOT NULL,
    `pay_date` DATE NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `posting_status` VARCHAR(255) NOT NULL DEFAULT 'none',
    `posted_journal_id` CHAR(36) NULL,
    `workflow_instance_id` CHAR(36) NULL,
    `total_gross` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_deductions` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_net` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_employer_contrib` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `approved_at` DATETIME(3) NULL,
    `approved_by` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `payroll_runs_company_id_year_month_idx`(`company_id`, `year`, `month`),
    UNIQUE INDEX `payroll_runs_company_id_run_no_key`(`company_id`, `run_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payroll_items` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `run_id` CHAR(36) NOT NULL,
    `payslip_no` VARCHAR(255) NOT NULL,
    `employee_id` CHAR(36) NOT NULL,
    `working_days` INTEGER NOT NULL DEFAULT 0,
    `unpaid_leave_days` DECIMAL(6, 2) NOT NULL DEFAULT 0,
    `overtime_minutes` INTEGER NOT NULL DEFAULT 0,
    `basic_salary` DECIMAL(19, 4) NOT NULL,
    `overtime_pay` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `bonus_pay` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `unpaid_leave_deduction` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `gross_pay` DECIMAL(19, 4) NOT NULL,
    `total_deductions` DECIMAL(19, 4) NOT NULL,
    `net_pay` DECIMAL(19, 4) NOT NULL,
    `employer_contrib` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `lines` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payroll_items_company_id_employee_id_idx`(`company_id`, `employee_id`),
    UNIQUE INDEX `payroll_items_company_id_payslip_no_key`(`company_id`, `payslip_no`),
    UNIQUE INDEX `payroll_items_run_id_employee_id_key`(`run_id`, `employee_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `suppliers` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `supplier_no` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `category` VARCHAR(255) NULL,
    `registration_no` VARCHAR(255) NULL,
    `tax_id` VARCHAR(255) NULL,
    `email` VARCHAR(255) NULL,
    `phone` VARCHAR(255) NULL,
    `address` TEXT NULL,
    `payment_term_days` INTEGER NOT NULL DEFAULT 30,
    `currency` CHAR(3) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'active',
    `deleted_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `suppliers_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `suppliers_company_id_supplier_no_key`(`company_id`, `supplier_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplier_contacts` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `supplier_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `role` VARCHAR(255) NULL,
    `email` VARCHAR(255) NULL,
    `phone` VARCHAR(255) NULL,
    `is_primary` BOOLEAN NOT NULL DEFAULT false,

    INDEX `supplier_contacts_supplier_id_idx`(`supplier_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_requisitions` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `req_no` VARCHAR(255) NOT NULL,
    `requested_by` CHAR(36) NOT NULL,
    `needed_by` DATE NULL,
    `justification` TEXT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `workflow_instance_id` CHAR(36) NULL,
    `estimated_total` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `purchase_requisitions_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `purchase_requisitions_company_id_req_no_key`(`company_id`, `req_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_requisition_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `requisition_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `description` TEXT NULL,
    `qty` DECIMAL(19, 4) NOT NULL,
    `estimated_unit_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,

    INDEX `purchase_requisition_lines_requisition_id_idx`(`requisition_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rfqs` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `rfq_no` VARCHAR(255) NOT NULL,
    `requisition_id` CHAR(36) NULL,
    `title` VARCHAR(255) NOT NULL,
    `due_date` DATE NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'open',
    `items` JSON NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `rfqs_company_id_rfq_no_key`(`company_id`, `rfq_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplier_quotations` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `rfq_id` CHAR(36) NOT NULL,
    `supplier_id` CHAR(36) NOT NULL,
    `quote_ref` VARCHAR(255) NULL,
    `currency` CHAR(3) NOT NULL,
    `total_amount` DECIMAL(19, 4) NOT NULL,
    `lead_time_days` INTEGER NULL,
    `valid_until` DATE NULL,
    `lines` JSON NOT NULL,
    `is_selected` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `supplier_quotations_rfq_id_supplier_id_key`(`rfq_id`, `supplier_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_orders` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `po_no` VARCHAR(255) NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `supplier_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `requisition_id` CHAR(36) NULL,
    `order_date` DATE NOT NULL,
    `expected_date` DATE NULL,
    `currency` CHAR(3) NOT NULL,
    `subtotal` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `tax_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `workflow_instance_id` CHAR(36) NULL,
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `purchase_orders_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `purchase_orders_company_id_po_no_key`(`company_id`, `po_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_order_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `purchase_order_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `description` TEXT NULL,
    `qty_ordered` DECIMAL(19, 4) NOT NULL,
    `qty_received` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `qty_invoiced` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `unit_cost` DECIMAL(19, 4) NOT NULL,
    `tax_rate` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `line_total` DECIMAL(19, 4) NOT NULL,

    INDEX `purchase_order_lines_purchase_order_id_idx`(`purchase_order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `goods_received_notes` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `grn_no` VARCHAR(255) NOT NULL,
    `purchase_order_id` CHAR(36) NOT NULL,
    `supplier_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `received_date` DATE NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `total_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `notes` TEXT NULL,
    `posted_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `goods_received_notes_purchase_order_id_idx`(`purchase_order_id`),
    UNIQUE INDEX `goods_received_notes_company_id_grn_no_key`(`company_id`, `grn_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `goods_received_note_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `grn_id` CHAR(36) NOT NULL,
    `purchase_order_line_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `qty_received` DECIMAL(19, 4) NOT NULL,
    `unit_cost` DECIMAL(19, 4) NOT NULL,
    `batch_no` VARCHAR(255) NULL,
    `expiry_date` DATE NULL,

    INDEX `goods_received_note_lines_grn_id_idx`(`grn_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplier_invoices` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `invoice_no` VARCHAR(255) NOT NULL,
    `supplier_ref` VARCHAR(255) NOT NULL,
    `supplier_id` CHAR(36) NOT NULL,
    `purchase_order_id` CHAR(36) NULL,
    `grn_id` CHAR(36) NULL,
    `invoice_date` DATE NOT NULL,
    `due_date` DATE NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `subtotal` DECIMAL(19, 4) NOT NULL,
    `tax_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(19, 4) NOT NULL,
    `paid_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `match_status` VARCHAR(255) NOT NULL DEFAULT 'not_applicable',
    `match_details` JSON NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `approved_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `supplier_invoices_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `supplier_invoices_company_id_invoice_no_key`(`company_id`, `invoice_no`),
    UNIQUE INDEX `supplier_invoices_company_id_supplier_id_supplier_ref_key`(`company_id`, `supplier_id`, `supplier_ref`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplier_payments` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `payment_no` VARCHAR(255) NOT NULL,
    `supplier_id` CHAR(36) NOT NULL,
    `supplier_invoice_id` CHAR(36) NOT NULL,
    `payment_date` DATE NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `method` VARCHAR(255) NOT NULL,
    `reference` VARCHAR(255) NULL,
    `bank_account_id` CHAR(36) NULL,
    `bank_name` VARCHAR(255) NULL,
    `bank_branch` VARCHAR(255) NULL,
    `cheque_no` VARCHAR(255) NULL,
    `cheque_date` DATE NULL,
    `cheque_status` VARCHAR(255) NULL,
    `notes` TEXT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'posted',
    `voided_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `supplier_payments_company_id_status_idx`(`company_id`, `status`),
    INDEX `supplier_payments_supplier_invoice_id_idx`(`supplier_invoice_id`),
    INDEX `supplier_payments_supplier_id_idx`(`supplier_id`),
    UNIQUE INDEX `supplier_payments_company_id_payment_no_key`(`company_id`, `payment_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplier_invoice_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `supplier_invoice_id` CHAR(36) NOT NULL,
    `purchase_order_line_id` CHAR(36) NULL,
    `variant_id` CHAR(36) NULL,
    `description` TEXT NOT NULL,
    `qty` DECIMAL(19, 4) NOT NULL,
    `unit_cost` DECIMAL(19, 4) NOT NULL,
    `tax_rate` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `line_total` DECIMAL(19, 4) NOT NULL,

    INDEX `supplier_invoice_lines_supplier_invoice_id_idx`(`supplier_invoice_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_returns` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `return_no` VARCHAR(255) NOT NULL,
    `supplier_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `grn_id` CHAR(36) NULL,
    `return_date` DATE NOT NULL,
    `reason` TEXT NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `total_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `posted_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `purchase_returns_company_id_return_no_key`(`company_id`, `return_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_return_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `purchase_return_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `qty` DECIMAL(19, 4) NOT NULL,
    `unit_cost` DECIMAL(19, 4) NOT NULL,

    INDEX `purchase_return_lines_purchase_return_id_idx`(`purchase_return_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_quotations` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `quote_no` VARCHAR(255) NOT NULL,
    `customer_id` CHAR(36) NOT NULL,
    `quote_date` DATE NOT NULL,
    `valid_until` DATE NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `subtotal` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `discount_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `tax_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `workflow_instance_id` CHAR(36) NULL,
    `sales_rep_id` CHAR(36) NULL,
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `sales_quotations_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `sales_quotations_company_id_quote_no_key`(`company_id`, `quote_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_quotation_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `quotation_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `description` TEXT NULL,
    `qty` DECIMAL(19, 4) NOT NULL,
    `unit_price` DECIMAL(19, 4) NOT NULL,
    `discount_percent` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `tax_rate` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `line_total` DECIMAL(19, 4) NOT NULL,

    INDEX `sales_quotation_lines_quotation_id_idx`(`quotation_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_orders` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `order_no` VARCHAR(255) NOT NULL,
    `quotation_id` CHAR(36) NULL,
    `customer_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `order_date` DATE NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `subtotal` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `discount_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `tax_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `sales_rep_id` CHAR(36) NULL,
    `commission_rate` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `sales_orders_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `sales_orders_company_id_order_no_key`(`company_id`, `order_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_order_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `sales_order_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `description` TEXT NULL,
    `qty_ordered` DECIMAL(19, 4) NOT NULL,
    `qty_delivered` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `reservation_id` CHAR(36) NULL,
    `unit_price` DECIMAL(19, 4) NOT NULL,
    `discount_percent` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `tax_rate` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `line_total` DECIMAL(19, 4) NOT NULL,

    INDEX `sales_order_lines_sales_order_id_idx`(`sales_order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_deliveries` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `delivery_no` VARCHAR(255) NOT NULL,
    `sales_order_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `delivery_date` DATE NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'posted',
    `notes` TEXT NULL,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `sales_deliveries_company_id_delivery_no_key`(`company_id`, `delivery_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_delivery_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `delivery_id` CHAR(36) NOT NULL,
    `sales_order_line_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `qty_delivered` DECIMAL(19, 4) NOT NULL,
    `unit_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,

    INDEX `sales_delivery_lines_delivery_id_idx`(`delivery_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_invoices` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `invoice_no` VARCHAR(255) NOT NULL,
    `sales_order_id` CHAR(36) NULL,
    `customer_id` CHAR(36) NOT NULL,
    `invoice_date` DATE NOT NULL,
    `due_date` DATE NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `subtotal` DECIMAL(19, 4) NOT NULL,
    `discount_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `tax_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(19, 4) NOT NULL,
    `paid_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `sales_rep_id` CHAR(36) NULL,
    `commission_amt` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `issued_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `sales_invoices_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `sales_invoices_company_id_invoice_no_key`(`company_id`, `invoice_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_payments` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `payment_no` VARCHAR(255) NOT NULL,
    `customer_id` CHAR(36) NOT NULL,
    `sales_invoice_id` CHAR(36) NOT NULL,
    `payment_date` DATE NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `method` VARCHAR(255) NOT NULL,
    `reference` VARCHAR(255) NULL,
    `bank_account_id` CHAR(36) NULL,
    `bank_name` VARCHAR(255) NULL,
    `bank_branch` VARCHAR(255) NULL,
    `cheque_no` VARCHAR(255) NULL,
    `cheque_date` DATE NULL,
    `cheque_status` VARCHAR(255) NULL,
    `notes` TEXT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'posted',
    `voided_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `sales_payments_company_id_status_idx`(`company_id`, `status`),
    INDEX `sales_payments_sales_invoice_id_idx`(`sales_invoice_id`),
    INDEX `sales_payments_customer_id_idx`(`customer_id`),
    INDEX `sales_payments_company_id_cheque_no_idx`(`company_id`, `cheque_no`),
    UNIQUE INDEX `sales_payments_company_id_payment_no_key`(`company_id`, `payment_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_invoice_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NULL,
    `description` TEXT NOT NULL,
    `qty` DECIMAL(19, 4) NOT NULL,
    `unit_price` DECIMAL(19, 4) NOT NULL,
    `discount_percent` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `tax_rate` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `line_total` DECIMAL(19, 4) NOT NULL,

    INDEX `sales_invoice_lines_invoice_id_idx`(`invoice_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sales_credit_notes` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `credit_no` VARCHAR(255) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `customer_id` CHAR(36) NOT NULL,
    `credit_date` DATE NOT NULL,
    `reason` TEXT NOT NULL,
    `total_amount` DECIMAL(19, 4) NOT NULL,
    `restock` BOOLEAN NOT NULL DEFAULT false,
    `warehouse_id` CHAR(36) NULL,
    `lines` JSON NOT NULL,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `sales_credit_notes_company_id_credit_no_key`(`company_id`, `credit_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pos_registers` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `pos_registers_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pos_receipt_templates` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `format` VARCHAR(255) NOT NULL DEFAULT 'thermal_80mm',
    `header_text` TEXT NULL,
    `footer_text` TEXT NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `pos_receipt_templates_company_id_name_key`(`company_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pos_shifts` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NOT NULL,
    `register_id` CHAR(36) NOT NULL,
    `shift_no` VARCHAR(255) NOT NULL,
    `cashier_id` CHAR(36) NOT NULL,
    `opened_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `closed_at` DATETIME(3) NULL,
    `opening_float` DECIMAL(19, 4) NOT NULL,
    `expected_cash` DECIMAL(19, 4) NULL,
    `actual_cash` DECIMAL(19, 4) NULL,
    `variance` DECIMAL(19, 4) NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'open',
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,

    INDEX `pos_shifts_register_id_status_idx`(`register_id`, `status`),
    UNIQUE INDEX `pos_shifts_company_id_shift_no_key`(`company_id`, `shift_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pos_cash_movements` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `shift_id` CHAR(36) NOT NULL,
    `kind` VARCHAR(255) NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `reason` TEXT NOT NULL,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `pos_cash_movements_shift_id_idx`(`shift_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pos_sales` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `shift_id` CHAR(36) NOT NULL,
    `receipt_no` VARCHAR(255) NOT NULL,
    `customer_id` CHAR(36) NULL,
    `device_id` VARCHAR(255) NULL,
    `is_offline` BOOLEAN NOT NULL DEFAULT false,
    `sync_status` VARCHAR(255) NOT NULL DEFAULT 'synced',
    `conflict_details` JSON NULL,
    `currency` CHAR(3) NOT NULL,
    `subtotal` DECIMAL(19, 4) NOT NULL,
    `discount_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `tax_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(19, 4) NOT NULL,
    `cogs_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `loyalty_earned` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `status` VARCHAR(255) NOT NULL DEFAULT 'completed',
    `sold_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `pos_sales_company_id_shift_id_idx`(`company_id`, `shift_id`),
    INDEX `pos_sales_company_id_sync_status_idx`(`company_id`, `sync_status`),
    UNIQUE INDEX `pos_sales_company_id_receipt_no_key`(`company_id`, `receipt_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pos_sale_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `sale_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `qty` DECIMAL(19, 4) NOT NULL,
    `unit_price` DECIMAL(19, 4) NOT NULL,
    `unit_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `discount_percent` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `tax_rate` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `line_total` DECIMAL(19, 4) NOT NULL,

    INDEX `pos_sale_lines_sale_id_idx`(`sale_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pos_payments` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `sale_id` CHAR(36) NOT NULL,
    `method` VARCHAR(255) NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `reference` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `pos_payments_sale_id_idx`(`sale_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pos_refunds` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NOT NULL,
    `refund_no` VARCHAR(255) NOT NULL,
    `sale_id` CHAR(36) NOT NULL,
    `shift_id` CHAR(36) NOT NULL,
    `reason` TEXT NOT NULL,
    `refund_method` VARCHAR(255) NOT NULL,
    `total_amount` DECIMAL(19, 4) NOT NULL,
    `lines` JSON NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'pending',
    `requested_by` CHAR(36) NOT NULL,
    `approved_by` CHAR(36) NULL,
    `approved_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `pos_refunds_sale_id_idx`(`sale_id`),
    UNIQUE INDEX `pos_refunds_company_id_refund_no_key`(`company_id`, `refund_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `loyalty_ledger` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `customer_id` CHAR(36) NOT NULL,
    `kind` VARCHAR(255) NOT NULL,
    `points` DECIMAL(19, 4) NOT NULL,
    `source_type` VARCHAR(255) NOT NULL,
    `source_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `loyalty_ledger_company_id_customer_id_idx`(`company_id`, `customer_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `scheduled_reports` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `report_type` VARCHAR(255) NOT NULL,
    `format` VARCHAR(255) NOT NULL DEFAULT 'csv',
    `cadence` VARCHAR(255) NOT NULL DEFAULT 'weekly',
    `filters` JSON NOT NULL,
    `recipients` JSON NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `last_run_at` DATETIME(3) NULL,
    `next_run_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `scheduled_reports_company_id_is_active_idx`(`company_id`, `is_active`),
    UNIQUE INDEX `scheduled_reports_company_id_name_key`(`company_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `report_executions` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `scheduled_report_id` CHAR(36) NULL,
    `report_type` VARCHAR(255) NOT NULL,
    `format` VARCHAR(255) NOT NULL,
    `filters` JSON NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'completed',
    `row_count` INTEGER NOT NULL DEFAULT 0,
    `error_message` TEXT NULL,
    `executed_by` CHAR(36) NULL,
    `executed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `report_executions_company_id_executed_at_idx`(`company_id`, `executed_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `boms` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `finished_variant_id` CHAR(36) NOT NULL,
    `output_qty` DECIMAL(19, 4) NOT NULL DEFAULT 1,
    `margin_type` VARCHAR(255) NOT NULL DEFAULT 'percent',
    `margin_value` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `boms_company_id_finished_variant_id_idx`(`company_id`, `finished_variant_id`),
    UNIQUE INDEX `boms_company_id_code_key`(`company_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bom_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `bom_id` CHAR(36) NOT NULL,
    `component_variant_id` CHAR(36) NOT NULL,
    `qty_required` DECIMAL(19, 4) NOT NULL,
    `scrap_percent` DECIMAL(9, 6) NOT NULL DEFAULT 0,
    `notes` TEXT NULL,

    INDEX `bom_lines_bom_id_idx`(`bom_id`),
    UNIQUE INDEX `bom_lines_bom_id_component_variant_id_key`(`bom_id`, `component_variant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bom_cost_items` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `bom_id` CHAR(36) NOT NULL,
    `cost_type` VARCHAR(255) NOT NULL,
    `description` TEXT NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `basis` VARCHAR(255) NOT NULL DEFAULT 'per_unit',

    INDEX `bom_cost_items_bom_id_idx`(`bom_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `work_orders` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NULL,
    `work_order_no` VARCHAR(255) NOT NULL,
    `bom_id` CHAR(36) NOT NULL,
    `finished_variant_id` CHAR(36) NOT NULL,
    `source_warehouse_id` CHAR(36) NOT NULL,
    `destination_warehouse_id` CHAR(36) NOT NULL,
    `planned_qty` DECIMAL(19, 4) NOT NULL,
    `produced_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `scrap_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `materials_issued` BOOLEAN NOT NULL DEFAULT false,
    `margin_type` VARCHAR(255) NOT NULL DEFAULT 'percent',
    `margin_value` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `material_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `additional_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_manufacturing_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `unit_manufacturing_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `unit_margin` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `unit_selling_price` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `planned_start_date` DATE NULL,
    `planned_end_date` DATE NULL,
    `started_at` DATETIME(3) NULL,
    `completed_at` DATETIME(3) NULL,
    `batch_no` VARCHAR(255) NULL,
    `expiry_date` DATE NULL,
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `work_orders_company_id_status_idx`(`company_id`, `status`),
    UNIQUE INDEX `work_orders_company_id_work_order_no_key`(`company_id`, `work_order_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `work_order_materials` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `work_order_id` CHAR(36) NOT NULL,
    `component_variant_id` CHAR(36) NOT NULL,
    `planned_qty` DECIMAL(19, 4) NOT NULL,
    `issued_qty` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `actual_unit_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,

    INDEX `work_order_materials_work_order_id_idx`(`work_order_id`),
    UNIQUE INDEX `work_order_materials_work_order_id_component_variant_id_key`(`work_order_id`, `component_variant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `work_order_costs` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `work_order_id` CHAR(36) NOT NULL,
    `cost_type` VARCHAR(255) NOT NULL,
    `description` TEXT NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `basis` VARCHAR(255) NOT NULL DEFAULT 'per_unit',
    `computed_total` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `work_order_costs_work_order_id_idx`(`work_order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `manufacturing_transfers` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `transfer_no` VARCHAR(255) NOT NULL,
    `work_order_id` CHAR(36) NOT NULL,
    `finished_variant_id` CHAR(36) NOT NULL,
    `from_warehouse_id` CHAR(36) NOT NULL,
    `from_branch_id` CHAR(36) NULL,
    `to_warehouse_id` CHAR(36) NOT NULL,
    `to_branch_id` CHAR(36) NULL,
    `qty` DECIMAL(19, 4) NOT NULL,
    `unit_manufacturing_cost` DECIMAL(19, 4) NOT NULL,
    `include_margin` BOOLEAN NOT NULL DEFAULT false,
    `margin_type` VARCHAR(255) NOT NULL DEFAULT 'percent',
    `margin_value` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `unit_margin` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `unit_transfer_price` DECIMAL(19, 4) NOT NULL,
    `total_cost` DECIMAL(19, 4) NOT NULL,
    `total_margin` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_transfer_value` DECIMAL(19, 4) NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `dispatched_at` DATETIME(3) NULL,
    `received_at` DATETIME(3) NULL,
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `manufacturing_transfers_company_id_status_idx`(`company_id`, `status`),
    INDEX `manufacturing_transfers_work_order_id_idx`(`work_order_id`),
    UNIQUE INDEX `manufacturing_transfers_company_id_transfer_no_key`(`company_id`, `transfer_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `advisory_locks` (
    `slot` INTEGER NOT NULL,

    PRIMARY KEY (`slot`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `branches` ADD CONSTRAINT `branches_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_sessions` ADD CONSTRAINT `user_sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `roles` ADD CONSTRAINT `roles_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_permission_id_fkey` FOREIGN KEY (`permission_id`) REFERENCES `permissions`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_role_assignments` ADD CONSTRAINT `user_role_assignments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_role_assignments` ADD CONSTRAINT `user_role_assignments_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_role_assignments` ADD CONSTRAINT `user_role_assignments_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_role_assignments` ADD CONSTRAINT `user_role_assignments_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `notification_templates` ADD CONSTRAINT `notification_templates_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `notification_preferences` ADD CONSTRAINT `notification_preferences_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `notification_preferences` ADD CONSTRAINT `notification_preferences_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `notification_deliveries` ADD CONSTRAINT `notification_deliveries_notification_id_fkey` FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `workflow_definitions` ADD CONSTRAINT `workflow_definitions_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `workflow_steps` ADD CONSTRAINT `workflow_steps_definition_id_fkey` FOREIGN KEY (`definition_id`) REFERENCES `workflow_definitions`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `workflow_instances` ADD CONSTRAINT `workflow_instances_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `workflow_instances` ADD CONSTRAINT `workflow_instances_definition_id_fkey` FOREIGN KEY (`definition_id`) REFERENCES `workflow_definitions`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `workflow_tasks` ADD CONSTRAINT `workflow_tasks_instance_id_fkey` FOREIGN KEY (`instance_id`) REFERENCES `workflow_instances`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `workflow_tasks` ADD CONSTRAINT `workflow_tasks_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `workflow_actions` ADD CONSTRAINT `workflow_actions_instance_id_fkey` FOREIGN KEY (`instance_id`) REFERENCES `workflow_instances`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `number_sequences` ADD CONSTRAINT `number_sequences_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `number_sequence_configs` ADD CONSTRAINT `number_sequence_configs_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `settings` ADD CONSTRAINT `settings_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `outbox_handled` ADD CONSTRAINT `outbox_handled_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `outbox_events`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `documents` ADD CONSTRAINT `documents_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `job_grades` ADD CONSTRAINT `job_grades_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `designations` ADD CONSTRAINT `designations_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `designations` ADD CONSTRAINT `designations_job_grade_id_fkey` FOREIGN KEY (`job_grade_id`) REFERENCES `job_grades`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `departments` ADD CONSTRAINT `departments_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `departments` ADD CONSTRAINT `departments_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `departments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `departments` ADD CONSTRAINT `departments_head_employee_id_fkey` FOREIGN KEY (`head_employee_id`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `teams` ADD CONSTRAINT `teams_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `teams` ADD CONSTRAINT `teams_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `teams` ADD CONSTRAINT `teams_lead_employee_id_fkey` FOREIGN KEY (`lead_employee_id`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_designation_id_fkey` FOREIGN KEY (`designation_id`) REFERENCES `designations`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_manager_id_fkey` FOREIGN KEY (`manager_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employee_addresses` ADD CONSTRAINT `employee_addresses_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employee_emergency_contacts` ADD CONSTRAINT `employee_emergency_contacts_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employment_history` ADD CONSTRAINT `employment_history_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `leave_types` ADD CONSTRAINT `leave_types_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `holidays` ADD CONSTRAINT `holidays_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `leave_requests` ADD CONSTRAINT `leave_requests_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `leave_requests` ADD CONSTRAINT `leave_requests_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `leave_requests` ADD CONSTRAINT `leave_requests_leave_type_id_fkey` FOREIGN KEY (`leave_type_id`) REFERENCES `leave_types`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `leave_ledger` ADD CONSTRAINT `leave_ledger_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `leave_ledger` ADD CONSTRAINT `leave_ledger_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `leave_ledger` ADD CONSTRAINT `leave_ledger_leave_type_id_fkey` FOREIGN KEY (`leave_type_id`) REFERENCES `leave_types`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `leave_ledger` ADD CONSTRAINT `leave_ledger_leave_request_id_fkey` FOREIGN KEY (`leave_request_id`) REFERENCES `leave_requests`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `shifts` ADD CONSTRAINT `shifts_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `shift_assignments` ADD CONSTRAINT `shift_assignments_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `shift_assignments` ADD CONSTRAINT `shift_assignments_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `shift_assignments` ADD CONSTRAINT `shift_assignments_shift_id_fkey` FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_punches` ADD CONSTRAINT `attendance_punches_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_punches` ADD CONSTRAINT `attendance_punches_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_records` ADD CONSTRAINT `attendance_records_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_records` ADD CONSTRAINT `attendance_records_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_corrections` ADD CONSTRAINT `attendance_corrections_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_corrections` ADD CONSTRAINT `attendance_corrections_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_lead_sources` ADD CONSTRAINT `crm_lead_sources_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_scoring_rules` ADD CONSTRAINT `crm_scoring_rules_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_customer_categories` ADD CONSTRAINT `crm_customer_categories_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_leads` ADD CONSTRAINT `crm_leads_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_leads` ADD CONSTRAINT `crm_leads_source_id_fkey` FOREIGN KEY (`source_id`) REFERENCES `crm_lead_sources`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_leads` ADD CONSTRAINT `crm_leads_campaign_id_fkey` FOREIGN KEY (`campaign_id`) REFERENCES `crm_campaigns`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_leads` ADD CONSTRAINT `crm_leads_converted_customer_id_fkey` FOREIGN KEY (`converted_customer_id`) REFERENCES `crm_customers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_leads` ADD CONSTRAINT `crm_leads_converted_opportunity_id_fkey` FOREIGN KEY (`converted_opportunity_id`) REFERENCES `crm_opportunities`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_lead_history` ADD CONSTRAINT `crm_lead_history_lead_id_fkey` FOREIGN KEY (`lead_id`) REFERENCES `crm_leads`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_customers` ADD CONSTRAINT `crm_customers_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_customers` ADD CONSTRAINT `crm_customers_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `crm_customer_categories`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_customers` ADD CONSTRAINT `crm_customers_source_lead_id_fkey` FOREIGN KEY (`source_lead_id`) REFERENCES `crm_leads`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_customer_addresses` ADD CONSTRAINT `crm_customer_addresses_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `crm_customers`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_customer_contacts` ADD CONSTRAINT `crm_customer_contacts_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `crm_customers`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_pipelines` ADD CONSTRAINT `crm_pipelines_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_pipeline_stages` ADD CONSTRAINT `crm_pipeline_stages_pipeline_id_fkey` FOREIGN KEY (`pipeline_id`) REFERENCES `crm_pipelines`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_opportunities` ADD CONSTRAINT `crm_opportunities_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_opportunities` ADD CONSTRAINT `crm_opportunities_pipeline_id_fkey` FOREIGN KEY (`pipeline_id`) REFERENCES `crm_pipelines`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_opportunities` ADD CONSTRAINT `crm_opportunities_stage_id_fkey` FOREIGN KEY (`stage_id`) REFERENCES `crm_pipeline_stages`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_opportunities` ADD CONSTRAINT `crm_opportunities_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `crm_customers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_opportunities` ADD CONSTRAINT `crm_opportunities_lead_id_fkey` FOREIGN KEY (`lead_id`) REFERENCES `crm_leads`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_opportunity_history` ADD CONSTRAINT `crm_opportunity_history_opportunity_id_fkey` FOREIGN KEY (`opportunity_id`) REFERENCES `crm_opportunities`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_activities` ADD CONSTRAINT `crm_activities_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_activities` ADD CONSTRAINT `crm_activities_lead_id_fkey` FOREIGN KEY (`lead_id`) REFERENCES `crm_leads`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_activities` ADD CONSTRAINT `crm_activities_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `crm_customers`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_activities` ADD CONSTRAINT `crm_activities_opportunity_id_fkey` FOREIGN KEY (`opportunity_id`) REFERENCES `crm_opportunities`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_activities` ADD CONSTRAINT `crm_activities_ticket_id_fkey` FOREIGN KEY (`ticket_id`) REFERENCES `crm_tickets`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_campaigns` ADD CONSTRAINT `crm_campaigns_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_campaign_members` ADD CONSTRAINT `crm_campaign_members_campaign_id_fkey` FOREIGN KEY (`campaign_id`) REFERENCES `crm_campaigns`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_campaign_members` ADD CONSTRAINT `crm_campaign_members_lead_id_fkey` FOREIGN KEY (`lead_id`) REFERENCES `crm_leads`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_campaign_members` ADD CONSTRAINT `crm_campaign_members_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `crm_customers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_tickets` ADD CONSTRAINT `crm_tickets_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_tickets` ADD CONSTRAINT `crm_tickets_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `crm_customers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_ticket_comments` ADD CONSTRAINT `crm_ticket_comments_ticket_id_fkey` FOREIGN KEY (`ticket_id`) REFERENCES `crm_tickets`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `crm_ticket_history` ADD CONSTRAINT `crm_ticket_history_ticket_id_fkey` FOREIGN KEY (`ticket_id`) REFERENCES `crm_tickets`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `recruitment_applications` ADD CONSTRAINT `recruitment_applications_candidate_id_fkey` FOREIGN KEY (`candidate_id`) REFERENCES `candidates`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `recruitment_applications` ADD CONSTRAINT `recruitment_applications_vacancy_id_fkey` FOREIGN KEY (`vacancy_id`) REFERENCES `vacancies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `recruitment_applications` ADD CONSTRAINT `recruitment_applications_stage_id_fkey` FOREIGN KEY (`stage_id`) REFERENCES `recruitment_stages`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `application_stage_history` ADD CONSTRAINT `application_stage_history_application_id_fkey` FOREIGN KEY (`application_id`) REFERENCES `recruitment_applications`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `interviews` ADD CONSTRAINT `interviews_application_id_fkey` FOREIGN KEY (`application_id`) REFERENCES `recruitment_applications`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `interview_panel_members` ADD CONSTRAINT `interview_panel_members_interview_id_fkey` FOREIGN KEY (`interview_id`) REFERENCES `interviews`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `interview_feedback` ADD CONSTRAINT `interview_feedback_interview_id_fkey` FOREIGN KEY (`interview_id`) REFERENCES `interviews`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `job_offers` ADD CONSTRAINT `job_offers_application_id_fkey` FOREIGN KEY (`application_id`) REFERENCES `recruitment_applications`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_rating_levels` ADD CONSTRAINT `performance_rating_levels_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_competencies` ADD CONSTRAINT `performance_competencies_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_kpis` ADD CONSTRAINT `performance_kpis_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_cycles` ADD CONSTRAINT `performance_cycles_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_cycle_competencies` ADD CONSTRAINT `performance_cycle_competencies_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_cycle_competencies` ADD CONSTRAINT `performance_cycle_competencies_cycle_id_fkey` FOREIGN KEY (`cycle_id`) REFERENCES `performance_cycles`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_cycle_competencies` ADD CONSTRAINT `performance_cycle_competencies_competency_id_fkey` FOREIGN KEY (`competency_id`) REFERENCES `performance_competencies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_appraisals` ADD CONSTRAINT `performance_appraisals_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_appraisals` ADD CONSTRAINT `performance_appraisals_cycle_id_fkey` FOREIGN KEY (`cycle_id`) REFERENCES `performance_cycles`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_appraisals` ADD CONSTRAINT `performance_appraisals_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_appraisal_ratings` ADD CONSTRAINT `performance_appraisal_ratings_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_appraisal_ratings` ADD CONSTRAINT `performance_appraisal_ratings_appraisal_id_fkey` FOREIGN KEY (`appraisal_id`) REFERENCES `performance_appraisals`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_appraisal_ratings` ADD CONSTRAINT `performance_appraisal_ratings_goal_id_fkey` FOREIGN KEY (`goal_id`) REFERENCES `performance_goals`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_appraisal_ratings` ADD CONSTRAINT `performance_appraisal_ratings_competency_id_fkey` FOREIGN KEY (`competency_id`) REFERENCES `performance_competencies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_appraisal_history` ADD CONSTRAINT `performance_appraisal_history_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_appraisal_history` ADD CONSTRAINT `performance_appraisal_history_appraisal_id_fkey` FOREIGN KEY (`appraisal_id`) REFERENCES `performance_appraisals`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_goals` ADD CONSTRAINT `performance_goals_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_goals` ADD CONSTRAINT `performance_goals_cycle_id_fkey` FOREIGN KEY (`cycle_id`) REFERENCES `performance_cycles`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_goals` ADD CONSTRAINT `performance_goals_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_goals` ADD CONSTRAINT `performance_goals_kpi_id_fkey` FOREIGN KEY (`kpi_id`) REFERENCES `performance_kpis`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_feedback` ADD CONSTRAINT `performance_feedback_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_feedback` ADD CONSTRAINT `performance_feedback_cycle_id_fkey` FOREIGN KEY (`cycle_id`) REFERENCES `performance_cycles`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_feedback` ADD CONSTRAINT `performance_feedback_subject_employee_id_fkey` FOREIGN KEY (`subject_employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `performance_feedback` ADD CONSTRAINT `performance_feedback_reviewer_employee_id_fkey` FOREIGN KEY (`reviewer_employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `training_records` ADD CONSTRAINT `training_records_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `training_records` ADD CONSTRAINT `training_records_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `product_categories` ADD CONSTRAINT `product_categories_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `product_categories` ADD CONSTRAINT `product_categories_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `product_categories`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `units` ADD CONSTRAINT `units_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `unit_conversions` ADD CONSTRAINT `unit_conversions_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `unit_conversions` ADD CONSTRAINT `unit_conversions_from_unit_id_fkey` FOREIGN KEY (`from_unit_id`) REFERENCES `units`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `unit_conversions` ADD CONSTRAINT `unit_conversions_to_unit_id_fkey` FOREIGN KEY (`to_unit_id`) REFERENCES `units`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `products` ADD CONSTRAINT `products_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `products` ADD CONSTRAINT `products_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `product_categories`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `products` ADD CONSTRAINT `products_unit_id_fkey` FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `product_variants` ADD CONSTRAINT `product_variants_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `product_variants` ADD CONSTRAINT `product_variants_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `barcodes` ADD CONSTRAINT `barcodes_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `barcodes` ADD CONSTRAINT `barcodes_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `warehouses` ADD CONSTRAINT `warehouses_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `warehouses` ADD CONSTRAINT `warehouses_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `warehouse_locations` ADD CONSTRAINT `warehouse_locations_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `warehouse_locations` ADD CONSTRAINT `warehouse_locations_warehouse_id_fkey` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_balances` ADD CONSTRAINT `stock_balances_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_balances` ADD CONSTRAINT `stock_balances_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_balances` ADD CONSTRAINT `stock_balances_warehouse_id_fkey` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_ledger` ADD CONSTRAINT `stock_ledger_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_ledger` ADD CONSTRAINT `stock_ledger_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_ledger` ADD CONSTRAINT `stock_ledger_warehouse_id_fkey` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_ledger` ADD CONSTRAINT `stock_ledger_location_id_fkey` FOREIGN KEY (`location_id`) REFERENCES `warehouse_locations`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_reservations` ADD CONSTRAINT `stock_reservations_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_reservations` ADD CONSTRAINT `stock_reservations_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_reservations` ADD CONSTRAINT `stock_reservations_warehouse_id_fkey` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `reorder_levels` ADD CONSTRAINT `reorder_levels_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `reorder_levels` ADD CONSTRAINT `reorder_levels_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `reorder_levels` ADD CONSTRAINT `reorder_levels_warehouse_id_fkey` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_from_warehouse_id_fkey` FOREIGN KEY (`from_warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_to_warehouse_id_fkey` FOREIGN KEY (`to_warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_transfer_lines` ADD CONSTRAINT `stock_transfer_lines_transfer_id_fkey` FOREIGN KEY (`transfer_id`) REFERENCES `stock_transfers`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_transfer_lines` ADD CONSTRAINT `stock_transfer_lines_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_adjustments` ADD CONSTRAINT `stock_adjustments_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_adjustments` ADD CONSTRAINT `stock_adjustments_warehouse_id_fkey` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_adjustment_lines` ADD CONSTRAINT `stock_adjustment_lines_adjustment_id_fkey` FOREIGN KEY (`adjustment_id`) REFERENCES `stock_adjustments`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `stock_adjustment_lines` ADD CONSTRAINT `stock_adjustment_lines_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `gl_account_categories` ADD CONSTRAINT `gl_account_categories_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `gl_accounts` ADD CONSTRAINT `gl_accounts_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `gl_accounts` ADD CONSTRAINT `gl_accounts_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `gl_account_categories`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `gl_accounts` ADD CONSTRAINT `gl_accounts_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `gl_accounts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fiscal_years` ADD CONSTRAINT `fiscal_years_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fiscal_periods` ADD CONSTRAINT `fiscal_periods_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fiscal_periods` ADD CONSTRAINT `fiscal_periods_fiscal_year_id_fkey` FOREIGN KEY (`fiscal_year_id`) REFERENCES `fiscal_years`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_period_id_fkey` FOREIGN KEY (`period_id`) REFERENCES `fiscal_periods`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_reverses_id_fkey` FOREIGN KEY (`reverses_id`) REFERENCES `journal_entries`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_entry_id_fkey` FOREIGN KEY (`entry_id`) REFERENCES `journal_entries`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `gl_accounts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `posting_rules` ADD CONSTRAINT `posting_rules_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `posting_failures` ADD CONSTRAINT `posting_failures_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_bank_accounts` ADD CONSTRAINT `fin_bank_accounts_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_bank_accounts` ADD CONSTRAINT `fin_bank_accounts_gl_account_id_fkey` FOREIGN KEY (`gl_account_id`) REFERENCES `gl_accounts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_tax_codes` ADD CONSTRAINT `fin_tax_codes_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_subledger_docs` ADD CONSTRAINT `fin_subledger_docs_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_subledger_docs` ADD CONSTRAINT `fin_subledger_docs_journal_entry_id_fkey` FOREIGN KEY (`journal_entry_id`) REFERENCES `journal_entries`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_payments` ADD CONSTRAINT `fin_payments_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_payments` ADD CONSTRAINT `fin_payments_cash_account_id_fkey` FOREIGN KEY (`cash_account_id`) REFERENCES `gl_accounts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_payments` ADD CONSTRAINT `fin_payments_journal_entry_id_fkey` FOREIGN KEY (`journal_entry_id`) REFERENCES `journal_entries`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_allocations` ADD CONSTRAINT `fin_allocations_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_allocations` ADD CONSTRAINT `fin_allocations_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `fin_payments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_allocations` ADD CONSTRAINT `fin_allocations_from_doc_id_fkey` FOREIGN KEY (`from_doc_id`) REFERENCES `fin_subledger_docs`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_allocations` ADD CONSTRAINT `fin_allocations_to_doc_id_fkey` FOREIGN KEY (`to_doc_id`) REFERENCES `fin_subledger_docs`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_reconciliations` ADD CONSTRAINT `fin_reconciliations_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_reconciliations` ADD CONSTRAINT `fin_reconciliations_bank_account_id_fkey` FOREIGN KEY (`bank_account_id`) REFERENCES `fin_bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_statement_lines` ADD CONSTRAINT `fin_statement_lines_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_statement_lines` ADD CONSTRAINT `fin_statement_lines_bank_account_id_fkey` FOREIGN KEY (`bank_account_id`) REFERENCES `fin_bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_statement_lines` ADD CONSTRAINT `fin_statement_lines_matched_journal_line_id_fkey` FOREIGN KEY (`matched_journal_line_id`) REFERENCES `journal_lines`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `fin_statement_lines` ADD CONSTRAINT `fin_statement_lines_reconciliation_id_fkey` FOREIGN KEY (`reconciliation_id`) REFERENCES `fin_reconciliations`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `projects` ADD CONSTRAINT `projects_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `projects` ADD CONSTRAINT `projects_manager_id_fkey` FOREIGN KEY (`manager_id`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `projects` ADD CONSTRAINT `projects_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_members` ADD CONSTRAINT `project_members_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_members` ADD CONSTRAINT `project_members_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_members` ADD CONSTRAINT `project_members_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_milestones` ADD CONSTRAINT `project_milestones_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_milestones` ADD CONSTRAINT `project_milestones_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_tasks` ADD CONSTRAINT `project_tasks_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_tasks` ADD CONSTRAINT `project_tasks_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_tasks` ADD CONSTRAINT `project_tasks_milestone_id_fkey` FOREIGN KEY (`milestone_id`) REFERENCES `project_milestones`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_tasks` ADD CONSTRAINT `project_tasks_assignee_id_fkey` FOREIGN KEY (`assignee_id`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_task_dependencies` ADD CONSTRAINT `project_task_dependencies_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_task_dependencies` ADD CONSTRAINT `project_task_dependencies_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `project_tasks`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_task_dependencies` ADD CONSTRAINT `project_task_dependencies_depends_on_task_id_fkey` FOREIGN KEY (`depends_on_task_id`) REFERENCES `project_tasks`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_task_comments` ADD CONSTRAINT `project_task_comments_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_task_comments` ADD CONSTRAINT `project_task_comments_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `project_tasks`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_budget_lines` ADD CONSTRAINT `project_budget_lines_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_budget_lines` ADD CONSTRAINT `project_budget_lines_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_cost_rates` ADD CONSTRAINT `project_cost_rates_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_cost_rates` ADD CONSTRAINT `project_cost_rates_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `timesheets` ADD CONSTRAINT `timesheets_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `timesheets` ADD CONSTRAINT `timesheets_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_timesheet_id_fkey` FOREIGN KEY (`timesheet_id`) REFERENCES `timesheets`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `time_entries` ADD CONSTRAINT `time_entries_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `project_tasks`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_cost_entries` ADD CONSTRAINT `project_cost_entries_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_cost_entries` ADD CONSTRAINT `project_cost_entries_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_cost_entries` ADD CONSTRAINT `project_cost_entries_employee_id_fkey` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `salary_structure_lines` ADD CONSTRAINT `salary_structure_lines_structure_id_fkey` FOREIGN KEY (`structure_id`) REFERENCES `salary_structures`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `salary_structure_lines` ADD CONSTRAINT `salary_structure_lines_component_id_fkey` FOREIGN KEY (`component_id`) REFERENCES `salary_components`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `employee_salaries` ADD CONSTRAINT `employee_salaries_structure_id_fkey` FOREIGN KEY (`structure_id`) REFERENCES `salary_structures`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `payroll_items` ADD CONSTRAINT `payroll_items_run_id_fkey` FOREIGN KEY (`run_id`) REFERENCES `payroll_runs`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `supplier_contacts` ADD CONSTRAINT `supplier_contacts_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `purchase_requisition_lines` ADD CONSTRAINT `purchase_requisition_lines_requisition_id_fkey` FOREIGN KEY (`requisition_id`) REFERENCES `purchase_requisitions`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `supplier_quotations` ADD CONSTRAINT `supplier_quotations_rfq_id_fkey` FOREIGN KEY (`rfq_id`) REFERENCES `rfqs`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `supplier_quotations` ADD CONSTRAINT `supplier_quotations_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `purchase_orders` ADD CONSTRAINT `purchase_orders_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `purchase_order_lines` ADD CONSTRAINT `purchase_order_lines_purchase_order_id_fkey` FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `goods_received_notes` ADD CONSTRAINT `goods_received_notes_purchase_order_id_fkey` FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `goods_received_notes` ADD CONSTRAINT `goods_received_notes_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `goods_received_note_lines` ADD CONSTRAINT `goods_received_note_lines_grn_id_fkey` FOREIGN KEY (`grn_id`) REFERENCES `goods_received_notes`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `supplier_invoices` ADD CONSTRAINT `supplier_invoices_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `supplier_invoices` ADD CONSTRAINT `supplier_invoices_purchase_order_id_fkey` FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `supplier_payments` ADD CONSTRAINT `supplier_payments_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `supplier_payments` ADD CONSTRAINT `supplier_payments_supplier_invoice_id_fkey` FOREIGN KEY (`supplier_invoice_id`) REFERENCES `supplier_invoices`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `supplier_invoice_lines` ADD CONSTRAINT `supplier_invoice_lines_supplier_invoice_id_fkey` FOREIGN KEY (`supplier_invoice_id`) REFERENCES `supplier_invoices`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `purchase_returns` ADD CONSTRAINT `purchase_returns_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `purchase_return_lines` ADD CONSTRAINT `purchase_return_lines_purchase_return_id_fkey` FOREIGN KEY (`purchase_return_id`) REFERENCES `purchase_returns`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `sales_quotation_lines` ADD CONSTRAINT `sales_quotation_lines_quotation_id_fkey` FOREIGN KEY (`quotation_id`) REFERENCES `sales_quotations`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `sales_order_lines` ADD CONSTRAINT `sales_order_lines_sales_order_id_fkey` FOREIGN KEY (`sales_order_id`) REFERENCES `sales_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `sales_deliveries` ADD CONSTRAINT `sales_deliveries_sales_order_id_fkey` FOREIGN KEY (`sales_order_id`) REFERENCES `sales_orders`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `sales_delivery_lines` ADD CONSTRAINT `sales_delivery_lines_delivery_id_fkey` FOREIGN KEY (`delivery_id`) REFERENCES `sales_deliveries`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `sales_invoices` ADD CONSTRAINT `sales_invoices_sales_order_id_fkey` FOREIGN KEY (`sales_order_id`) REFERENCES `sales_orders`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `sales_payments` ADD CONSTRAINT `sales_payments_sales_invoice_id_fkey` FOREIGN KEY (`sales_invoice_id`) REFERENCES `sales_invoices`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `sales_invoice_lines` ADD CONSTRAINT `sales_invoice_lines_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `sales_invoices`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `sales_credit_notes` ADD CONSTRAINT `sales_credit_notes_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `sales_invoices`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `pos_shifts` ADD CONSTRAINT `pos_shifts_register_id_fkey` FOREIGN KEY (`register_id`) REFERENCES `pos_registers`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `pos_cash_movements` ADD CONSTRAINT `pos_cash_movements_shift_id_fkey` FOREIGN KEY (`shift_id`) REFERENCES `pos_shifts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `pos_sales` ADD CONSTRAINT `pos_sales_shift_id_fkey` FOREIGN KEY (`shift_id`) REFERENCES `pos_shifts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `pos_sale_lines` ADD CONSTRAINT `pos_sale_lines_sale_id_fkey` FOREIGN KEY (`sale_id`) REFERENCES `pos_sales`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `pos_payments` ADD CONSTRAINT `pos_payments_sale_id_fkey` FOREIGN KEY (`sale_id`) REFERENCES `pos_sales`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `pos_refunds` ADD CONSTRAINT `pos_refunds_sale_id_fkey` FOREIGN KEY (`sale_id`) REFERENCES `pos_sales`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `report_executions` ADD CONSTRAINT `report_executions_scheduled_report_id_fkey` FOREIGN KEY (`scheduled_report_id`) REFERENCES `scheduled_reports`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `bom_lines` ADD CONSTRAINT `bom_lines_bom_id_fkey` FOREIGN KEY (`bom_id`) REFERENCES `boms`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `bom_cost_items` ADD CONSTRAINT `bom_cost_items_bom_id_fkey` FOREIGN KEY (`bom_id`) REFERENCES `boms`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `work_orders` ADD CONSTRAINT `work_orders_bom_id_fkey` FOREIGN KEY (`bom_id`) REFERENCES `boms`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `work_order_materials` ADD CONSTRAINT `work_order_materials_work_order_id_fkey` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `work_order_costs` ADD CONSTRAINT `work_order_costs_work_order_id_fkey` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `manufacturing_transfers` ADD CONSTRAINT `manufacturing_transfers_work_order_id_fkey` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

