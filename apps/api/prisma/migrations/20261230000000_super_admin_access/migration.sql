-- Super Admin access control: editable system roles and per-user permission exceptions.

ALTER TABLE `roles` ADD COLUMN `customized_at` DATETIME(3) NULL;

CREATE TABLE `user_permission_overrides` (
    `company_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `permission_id` CHAR(36) NOT NULL,
    `effect` VARCHAR(16) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `user_permission_overrides_user_id_idx`(`user_id`),
    INDEX `user_permission_overrides_permission_id_idx`(`permission_id`),
    PRIMARY KEY (`company_id`, `user_id`, `permission_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `user_permission_overrides` ADD CONSTRAINT `user_permission_overrides_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE `user_permission_overrides` ADD CONSTRAINT `user_permission_overrides_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `user_permission_overrides` ADD CONSTRAINT `user_permission_overrides_permission_id_fkey` FOREIGN KEY (`permission_id`) REFERENCES `permissions`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE `user_permission_overrides` ADD CONSTRAINT `user_permission_overrides_effect_valid` CHECK (`effect` IN ('grant', 'deny'));
