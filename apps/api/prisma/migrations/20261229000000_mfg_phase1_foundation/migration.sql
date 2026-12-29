-- Phase 1: Enterprise Furniture Manufacturing Foundation
-- Additive, backward-compatible MySQL/MariaDB migration for Material Groups, FIFO Cost Layers,
-- Material Conversions, Configurable Manufacturing Departments/Stages/Workflow Templates,
-- Status Configs, Custom Fields, and Config Version History.

CREATE TABLE `material_groups` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `category_id` CHAR(36) NULL,
    `subcategory_name` VARCHAR(255) NULL,
    `dimensions_json` JSON NULL,
    `base_unit_id` CHAR(36) NOT NULL,
    `valuation_method` VARCHAR(255) NOT NULL DEFAULT 'fifo',
    `merge_rule_json` JSON NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `material_groups_company_id_code_key`(`company_id`, `code`),
    INDEX `material_groups_company_id_is_active_idx`(`company_id`, `is_active`),
    INDEX `material_groups_company_id_category_id_idx`(`company_id`, `category_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `material_group_members` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `material_group_id` CHAR(36) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `conversion_factor` DECIMAL(19, 6) NOT NULL DEFAULT 1,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `material_group_members_company_id_material_group_id_variant__key`(`company_id`, `material_group_id`, `variant_id`),
    INDEX `material_group_members_company_id_variant_id_idx`(`company_id`, `variant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `material_conversion_rules` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `source_group_id` CHAR(36) NULL,
    `source_variant_id` CHAR(36) NULL,
    `target_group_id` CHAR(36) NULL,
    `target_variant_id` CHAR(36) NULL,
    `yield_factor` DECIMAL(19, 6) NOT NULL DEFAULT 1,
    `max_wastage_pct` DECIMAL(9, 6) NOT NULL DEFAULT 10,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `material_conversion_rules_company_id_code_key`(`company_id`, `code`),
    INDEX `material_conversion_rules_company_id_is_active_idx`(`company_id`, `is_active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `material_conversions` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `conversion_no` VARCHAR(255) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `rule_id` CHAR(36) NULL,
    `conversion_date` DATE NOT NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
    `total_input_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_output_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_wastage_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NOT NULL,
    `posted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `material_conversions_company_id_conversion_no_key`(`company_id`, `conversion_no`),
    INDEX `material_conversions_company_id_status_idx`(`company_id`, `status`),
    INDEX `material_conversions_company_id_warehouse_id_idx`(`company_id`, `warehouse_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `material_conversion_lines` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `conversion_id` CHAR(36) NOT NULL,
    `direction` VARCHAR(255) NOT NULL,
    `variant_id` CHAR(36) NOT NULL,
    `qty` DECIMAL(19, 4) NOT NULL,
    `unit_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `total_cost` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `notes` TEXT NULL,

    INDEX `material_conversion_lines_conversion_id_idx`(`conversion_id`),
    INDEX `material_conversion_lines_company_id_variant_id_idx`(`company_id`, `variant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `stock_fifo_layers` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `lot_no` VARCHAR(255) NOT NULL,
    `serial_no` VARCHAR(255) NULL,
    `variant_id` CHAR(36) NOT NULL,
    `warehouse_id` CHAR(36) NOT NULL,
    `supplier_id` CHAR(36) NULL,
    `grn_id` CHAR(36) NULL,
    `purchase_invoice_id` CHAR(36) NULL,
    `ref_type` VARCHAR(255) NOT NULL,
    `ref_id` CHAR(36) NOT NULL,
    `ref_no` VARCHAR(255) NULL,
    `unit_cost` DECIMAL(19, 4) NOT NULL,
    `qty_received` DECIMAL(19, 4) NOT NULL,
    `qty_remaining` DECIMAL(19, 4) NOT NULL,
    `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiry_date` DATE NULL,
    `status` VARCHAR(255) NOT NULL DEFAULT 'open',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `stock_fifo_layers_company_id_variant_id_warehouse_id_status__idx`(`company_id`, `variant_id`, `warehouse_id`, `status`, `received_at`),
    INDEX `stock_fifo_layers_company_id_lot_no_idx`(`company_id`, `lot_no`),
    INDEX `stock_fifo_layers_company_id_supplier_id_idx`(`company_id`, `supplier_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_departments` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `daily_capacity_sets` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `mfg_departments_company_id_code_key`(`company_id`, `code`),
    INDEX `mfg_departments_company_id_is_active_sort_order_idx`(`company_id`, `is_active`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_stages` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `department_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `default_duration_minutes` INTEGER NOT NULL DEFAULT 60,
    `requires_qc` BOOLEAN NOT NULL DEFAULT false,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `mfg_stages_company_id_code_key`(`company_id`, `code`),
    INDEX `mfg_stages_company_id_department_id_sort_order_idx`(`company_id`, `department_id`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_workflow_templates` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `product_category_id` CHAR(36) NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `mfg_workflow_templates_company_id_code_key`(`company_id`, `code`),
    INDEX `mfg_workflow_templates_company_id_is_active_idx`(`company_id`, `is_active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_workflow_template_stages` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `template_id` CHAR(36) NOT NULL,
    `stage_id` CHAR(36) NOT NULL,
    `sequence_order` INTEGER NOT NULL DEFAULT 0,
    `depends_on_stage_ids_json` JSON NULL,
    `target_qty_multiplier` DECIMAL(9, 4) NOT NULL DEFAULT 1,
    `estimated_minutes` INTEGER NOT NULL DEFAULT 60,

    UNIQUE INDEX `mfg_workflow_template_stages_company_id_template_id_stage_id_key`(`company_id`, `template_id`, `stage_id`),
    INDEX `mfg_workflow_template_stages_template_id_sequence_order_idx`(`template_id`, `sequence_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_status_configs` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `code` VARCHAR(255) NOT NULL,
    `label` VARCHAR(255) NOT NULL,
    `color_tone` VARCHAR(255) NOT NULL DEFAULT 'neutral',
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `allowed_next_codes_json` JSON NULL,
    `is_terminal` BOOLEAN NOT NULL DEFAULT false,
    `is_system` BOOLEAN NOT NULL DEFAULT false,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `mfg_status_configs_company_id_code_key`(`company_id`, `code`),
    INDEX `mfg_status_configs_company_id_sort_order_idx`(`company_id`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_custom_fields` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `entity_type` VARCHAR(255) NOT NULL,
    `field_key` VARCHAR(255) NOT NULL,
    `label` VARCHAR(255) NOT NULL,
    `field_type` VARCHAR(255) NOT NULL DEFAULT 'text',
    `options_json` JSON NULL,
    `is_required` BOOLEAN NOT NULL DEFAULT false,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `mfg_custom_fields_company_id_entity_type_field_key_key`(`company_id`, `entity_type`, `field_key`),
    INDEX `mfg_custom_fields_company_id_entity_type_sort_order_idx`(`company_id`, `entity_type`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `mfg_config_versions` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `entity_type` VARCHAR(255) NOT NULL,
    `entity_id` CHAR(36) NOT NULL,
    `version_number` INTEGER NOT NULL,
    `effective_from` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `snapshot_json` JSON NOT NULL,
    `changed_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mfg_config_versions_company_id_entity_type_entity_id_version_idx`(`company_id`, `entity_type`, `entity_id`, `version_number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `material_group_members` ADD CONSTRAINT `material_group_members_material_group_id_fkey` FOREIGN KEY (`material_group_id`) REFERENCES `material_groups`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `material_conversion_rules` ADD CONSTRAINT `material_conversion_rules_source_group_id_fkey` FOREIGN KEY (`source_group_id`) REFERENCES `material_groups`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE `material_conversion_rules` ADD CONSTRAINT `material_conversion_rules_target_group_id_fkey` FOREIGN KEY (`target_group_id`) REFERENCES `material_groups`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE `material_conversions` ADD CONSTRAINT `material_conversions_rule_id_fkey` FOREIGN KEY (`rule_id`) REFERENCES `material_conversion_rules`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE `material_conversion_lines` ADD CONSTRAINT `material_conversion_lines_conversion_id_fkey` FOREIGN KEY (`conversion_id`) REFERENCES `material_conversions`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `mfg_stages` ADD CONSTRAINT `mfg_stages_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `mfg_departments`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `mfg_workflow_template_stages` ADD CONSTRAINT `mfg_workflow_template_stages_template_id_fkey` FOREIGN KEY (`template_id`) REFERENCES `mfg_workflow_templates`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `mfg_workflow_template_stages` ADD CONSTRAINT `mfg_workflow_template_stages_stage_id_fkey` FOREIGN KEY (`stage_id`) REFERENCES `mfg_stages`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
