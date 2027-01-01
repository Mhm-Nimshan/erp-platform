-- Production-unit items: a BOM can belong to a production unit (mfg_departments), and a new "semi_finished"
-- product type covers the items a unit makes that are then combined into a final product BOM.

ALTER TABLE `products` DROP CONSTRAINT `products_product_type_valid`;
ALTER TABLE `products` ADD CONSTRAINT `products_product_type_valid` CHECK ((product_type IN ('raw_material', 'semi_finished', 'finished_good')));

ALTER TABLE `boms` ADD COLUMN `department_id` CHAR(36) NULL;
CREATE INDEX `boms_company_id_department_id_idx` ON `boms`(`company_id`, `department_id`);
CREATE INDEX `boms_department_id_idx` ON `boms`(`department_id`);
ALTER TABLE `boms` ADD CONSTRAINT `boms_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `mfg_departments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
