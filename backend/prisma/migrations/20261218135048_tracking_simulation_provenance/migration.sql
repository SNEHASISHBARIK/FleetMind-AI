-- Phase 2.9: preserve tracking provenance and associate simulation points with shipments.
-- Existing tracking events remain UNKNOWN, with no shipment association.
BEGIN;
ALTER TABLE "tracking_events"
  ADD COLUMN "shipmentId" UUID,
  ADD COLUMN "source" VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN';

CREATE INDEX "tracking_events_shipment_history_idx"
  ON "tracking_events"("organizationId", "shipmentId", "recordedAt");

ALTER TABLE "tracking_events" ADD CONSTRAINT "tracking_events_shipment_fk"
  FOREIGN KEY ("organizationId", "shipmentId")
  REFERENCES "shipments"("organizationId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
