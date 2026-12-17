-- AlterTable: Add opening balance fields to suppliers
ALTER TABLE `suppliers`
    ADD COLUMN `opening_balance` DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    ADD COLUMN `opening_balance_date` DATE NULL;
