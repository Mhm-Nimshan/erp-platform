-- AlterTable: Extend fin_bank_accounts with Sri Lankan bank structure & account metadata
ALTER TABLE `fin_bank_accounts`
    ADD COLUMN `bank_code` VARCHAR(16) NULL,
    ADD COLUMN `branch_code` VARCHAR(16) NULL,
    ADD COLUMN `swift_code` VARCHAR(16) NULL,
    ADD COLUMN `account_holder_name` VARCHAR(255) NULL,
    ADD COLUMN `account_type` VARCHAR(32) NOT NULL DEFAULT 'current',
    ADD COLUMN `iban` VARCHAR(64) NULL,
    ADD COLUMN `opening_balance` DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    ADD COLUMN `opening_balance_date` DATE NULL,
    ADD COLUMN `overdraft_limit` DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    ADD COLUMN `is_default` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `address` TEXT NULL,
    ADD COLUMN `contact_phone` VARCHAR(64) NULL,
    ADD COLUMN `contact_email` VARCHAR(120) NULL,
    ADD COLUMN `relationship_manager` VARCHAR(120) NULL,
    ADD COLUMN `notes` TEXT NULL;

-- CreateIndex
CREATE INDEX `fin_bank_accounts_company_id_is_active_idx` ON `fin_bank_accounts`(`company_id`, `is_active`);

-- CreateTable: fin_cheque_books
CREATE TABLE `fin_cheque_books` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `bank_account_id` CHAR(36) NOT NULL,
    `book_no` VARCHAR(64) NOT NULL,
    `series_prefix` VARCHAR(16) NULL,
    `start_number` INTEGER NOT NULL,
    `end_number` INTEGER NOT NULL,
    `leaf_count` INTEGER NOT NULL,
    `next_number` INTEGER NOT NULL,
    `number_padding` INTEGER NOT NULL DEFAULT 6,
    `issued_date` DATE NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'active',
    `notes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `fin_cheque_books_company_id_bank_account_id_status_idx`(`company_id`, `bank_account_id`, `status`),
    UNIQUE INDEX `fin_cheque_books_company_id_bank_account_id_book_no_key`(`company_id`, `bank_account_id`, `book_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: fin_cheques
CREATE TABLE `fin_cheques` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `cheque_ref` VARCHAR(64) NOT NULL,
    `direction` VARCHAR(16) NOT NULL,
    `cheque_no` VARCHAR(64) NOT NULL,
    `cheque_date` DATE NOT NULL,
    `issue_date` DATE NOT NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'LKR',
    `payee_name` VARCHAR(255) NOT NULL,
    `party_type` VARCHAR(32) NULL,
    `party_id` CHAR(36) NULL,
    `crossing_type` VARCHAR(32) NOT NULL DEFAULT 'account_payee',
    `is_post_dated` BOOLEAN NOT NULL DEFAULT false,
    `bank_account_id` CHAR(36) NULL,
    `cheque_book_id` CHAR(36) NULL,
    `drawer_bank_name` VARCHAR(255) NULL,
    `drawer_bank_code` VARCHAR(16) NULL,
    `drawer_branch_name` VARCHAR(255) NULL,
    `drawer_branch_code` VARCHAR(16) NULL,
    `drawer_account_no` VARCHAR(64) NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'pending',
    `deposit_date` DATE NULL,
    `deposit_slip_no` VARCHAR(120) NULL,
    `cleared_date` DATE NULL,
    `bounced_date` DATE NULL,
    `bounce_reason` VARCHAR(255) NULL,
    `return_charges` DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    `cancelled_date` DATE NULL,
    `cancel_reason` VARCHAR(255) NULL,
    `counter_account_id` CHAR(36) NULL,
    `journal_entry_id` CHAR(36) NULL,
    `reversal_journal_id` CHAR(36) NULL,
    `source_type` VARCHAR(64) NULL,
    `source_id` CHAR(36) NULL,
    `memo` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `fin_cheques_company_id_direction_status_idx`(`company_id`, `direction`, `status`),
    INDEX `fin_cheques_company_id_cheque_date_idx`(`company_id`, `cheque_date`),
    INDEX `fin_cheques_company_id_cheque_no_idx`(`company_id`, `cheque_no`),
    INDEX `fin_cheques_bank_account_id_idx`(`bank_account_id`),
    INDEX `fin_cheques_company_id_source_type_source_id_idx`(`company_id`, `source_type`, `source_id`),
    UNIQUE INDEX `fin_cheques_company_id_cheque_ref_key`(`company_id`, `cheque_ref`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: fin_bank_transactions
CREATE TABLE `fin_bank_transactions` (
    `id` CHAR(36) NOT NULL,
    `company_id` CHAR(36) NOT NULL,
    `txn_no` VARCHAR(64) NOT NULL,
    `bank_account_id` CHAR(36) NOT NULL,
    `txn_type` VARCHAR(32) NOT NULL,
    `direction` VARCHAR(16) NOT NULL,
    `txn_date` DATE NOT NULL,
    `value_date` DATE NULL,
    `amount` DECIMAL(19, 4) NOT NULL,
    `fee_amount` DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    `net_amount` DECIMAL(19, 4) NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'LKR',
    `reference` VARCHAR(120) NULL,
    `payment_channel` VARCHAR(32) NULL,
    `card_brand` VARCHAR(32) NULL,
    `card_type` VARCHAR(16) NULL,
    `card_last4` VARCHAR(4) NULL,
    `approval_code` VARCHAR(64) NULL,
    `terminal_id` VARCHAR(64) NULL,
    `batch_no` VARCHAR(64) NULL,
    `card_holder_name` VARCHAR(120) NULL,
    `deposit_slip_no` VARCHAR(120) NULL,
    `deposited_by` VARCHAR(120) NULL,
    `counterparty_name` VARCHAR(255) NULL,
    `counterparty_bank` VARCHAR(255) NULL,
    `counterparty_account` VARCHAR(64) NULL,
    `transfer_to_bank_account_id` CHAR(36) NULL,
    `linked_txn_id` CHAR(36) NULL,
    `cash_denomination_json` TEXT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'posted',
    `counter_account_id` CHAR(36) NULL,
    `fee_account_id` CHAR(36) NULL,
    `journal_entry_id` CHAR(36) NULL,
    `reversal_journal_id` CHAR(36) NULL,
    `branch_id` CHAR(36) NULL,
    `cheque_id` CHAR(36) NULL,
    `notes` TEXT NULL,
    `voided_at` DATETIME(3) NULL,
    `void_reason` VARCHAR(255) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `fin_bank_transactions_company_id_bank_account_id_txn_date_idx`(`company_id`, `bank_account_id`, `txn_date`),
    INDEX `fin_bank_transactions_company_id_txn_type_status_idx`(`company_id`, `txn_type`, `status`),
    INDEX `fin_bank_transactions_cheque_id_idx`(`cheque_id`),
    UNIQUE INDEX `fin_bank_transactions_company_id_txn_no_key`(`company_id`, `txn_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `fin_cheque_books` ADD CONSTRAINT `fin_cheque_books_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE `fin_cheque_books` ADD CONSTRAINT `fin_cheque_books_bank_account_id_fkey` FOREIGN KEY (`bank_account_id`) REFERENCES `fin_bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE `fin_cheques` ADD CONSTRAINT `fin_cheques_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE `fin_cheques` ADD CONSTRAINT `fin_cheques_bank_account_id_fkey` FOREIGN KEY (`bank_account_id`) REFERENCES `fin_bank_accounts`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE `fin_cheques` ADD CONSTRAINT `fin_cheques_cheque_book_id_fkey` FOREIGN KEY (`cheque_book_id`) REFERENCES `fin_cheque_books`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE `fin_bank_transactions` ADD CONSTRAINT `fin_bank_transactions_company_id_fkey` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE `fin_bank_transactions` ADD CONSTRAINT `fin_bank_transactions_bank_account_id_fkey` FOREIGN KEY (`bank_account_id`) REFERENCES `fin_bank_accounts`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE `fin_bank_transactions` ADD CONSTRAINT `fin_bank_transactions_transfer_to_bank_account_id_fkey` FOREIGN KEY (`transfer_to_bank_account_id`) REFERENCES `fin_bank_accounts`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE `fin_bank_transactions` ADD CONSTRAINT `fin_bank_transactions_cheque_id_fkey` FOREIGN KEY (`cheque_id`) REFERENCES `fin_cheques`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
