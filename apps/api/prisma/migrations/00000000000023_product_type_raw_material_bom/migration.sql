-- AlterTable: classify products as raw_material or finished_good (complete product)
-- Both can be purchased in Procurement; only raw_material products can be added as BOM components,
-- and only finished_good products can be manufactured finished products in a BOM.
ALTER TABLE "products"
  ADD COLUMN "product_type" TEXT NOT NULL DEFAULT 'finished_good';

ALTER TABLE "products"
  ADD CONSTRAINT "products_product_type_valid"
  CHECK (product_type IN ('raw_material', 'finished_good'));

CREATE INDEX "products_company_id_product_type_idx" ON "products"("company_id", "product_type");
