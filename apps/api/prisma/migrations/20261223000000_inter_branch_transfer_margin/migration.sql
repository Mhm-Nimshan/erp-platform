-- Inter-branch transfer margin + finance posting support.

-- AlterTable: margin settings and dispatch totals on stock transfers
ALTER TABLE `stock_transfers`
    ADD COLUMN `include_margin` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `margin_type` VARCHAR(255) NOT NULL DEFAULT 'percent',
    ADD COLUMN `margin_value` DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    ADD COLUMN `total_cost` DECIMAL(19, 4) NULL,
    ADD COLUMN `total_margin` DECIMAL(19, 4) NULL,
    ADD COLUMN `total_transfer_value` DECIMAL(19, 4) NULL;

ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_margin_type_valid` CHECK ((margin_type IN ('percent', 'fixed')));
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_margin_value_non_negative` CHECK ((margin_value >= 0));

-- AlterTable: per-line margin and transfer price
ALTER TABLE `stock_transfer_lines`
    ADD COLUMN `unit_margin` DECIMAL(19, 4) NULL,
    ADD COLUMN `unit_transfer_price` DECIMAL(19, 4) NULL;

-- AlterTable: actual issued cost on manufacturing transfers
ALTER TABLE `manufacturing_transfers`
    ADD COLUMN `dispatch_cost` DECIMAL(19, 4) NULL;
