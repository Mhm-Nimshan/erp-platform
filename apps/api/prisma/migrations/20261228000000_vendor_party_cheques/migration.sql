-- Vendor own & party (endorsed customer) cheque support.

-- AlterTable: fin_cheques endorsement tracking
ALTER TABLE `fin_cheques`
    ADD COLUMN `endorsed_to_supplier_id` CHAR(36) NULL,
    ADD COLUMN `endorsed_to_name` VARCHAR(255) NULL,
    ADD COLUMN `endorsed_date` DATE NULL,
    ADD COLUMN `endorsed_payment_id` CHAR(36) NULL;

-- AlterTable: supplier_payments own vs party cheque source and linkage
ALTER TABLE `supplier_payments`
    ADD COLUMN `cheque_source` VARCHAR(32) NULL,
    ADD COLUMN `party_cheque_sales_payment_id` CHAR(36) NULL,
    ADD COLUMN `party_cheque_id` CHAR(36) NULL,
    ADD COLUMN `party_drawer_name` VARCHAR(255) NULL;

CREATE INDEX `supplier_payments_company_id_party_cheque_sales_payment_id_idx` ON `supplier_payments`(`company_id`, `party_cheque_sales_payment_id`);
CREATE INDEX `supplier_payments_company_id_party_cheque_id_idx` ON `supplier_payments`(`company_id`, `party_cheque_id`);

ALTER TABLE `supplier_payments` DROP CONSTRAINT `supplier_payments_cheque_status_valid`;
ALTER TABLE `supplier_payments` ADD CONSTRAINT `supplier_payments_cheque_status_valid` CHECK (((cheque_status IS NULL) OR (cheque_status IN ('pending', 'deposited', 'cleared', 'bounced', 'cancelled', 'endorsed'))));
ALTER TABLE `supplier_payments` ADD CONSTRAINT `supplier_payments_cheque_source_valid` CHECK (((cheque_source IS NULL) OR (cheque_source IN ('own', 'party'))));

-- AlterTable: sales_payments endorsement tracking and status update
ALTER TABLE `sales_payments`
    ADD COLUMN `endorsed_to_supplier_id` CHAR(36) NULL,
    ADD COLUMN `endorsed_to_supplier_name` VARCHAR(255) NULL;

ALTER TABLE `sales_payments` DROP CONSTRAINT `sales_payments_cheque_status_valid`;
ALTER TABLE `sales_payments` ADD CONSTRAINT `sales_payments_cheque_status_valid` CHECK (((cheque_status IS NULL) OR (cheque_status IN ('pending', 'deposited', 'cleared', 'bounced', 'cancelled', 'endorsed'))));

-- AlterTable: fin_payments cheque_status check constraint update
ALTER TABLE `fin_payments` DROP CONSTRAINT `fin_payments_cheque_status_valid`;
ALTER TABLE `fin_payments` ADD CONSTRAINT `fin_payments_cheque_status_valid` CHECK (((cheque_status IS NULL) OR (cheque_status IN ('pending', 'deposited', 'cleared', 'bounced', 'cancelled', 'endorsed'))));
