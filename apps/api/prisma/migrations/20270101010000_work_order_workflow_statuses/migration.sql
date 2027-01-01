-- The phase 2-6 manufacturing workflow added statuses that the original CHECK constraint still rejected, so branch
-- orders, scheduling, QC and dispatch could not be saved. "released" stays valid for the basic work order flow.
ALTER TABLE `work_orders` DROP CONSTRAINT `work_orders_status_valid`;
ALTER TABLE `work_orders` ADD CONSTRAINT `work_orders_status_valid` CHECK ((status IN ('draft', 'submitted', 'approved', 'scheduled', 'awaiting_materials', 'ready_for_production', 'released', 'in_progress', 'partially_completed', 'on_hold', 'quality_inspection', 'rework_required', 'completed', 'ready_for_dispatch', 'dispatched', 'cancelled')));
