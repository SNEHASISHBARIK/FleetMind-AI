/*
  Warnings:

  - A unique constraint covering the columns `[organizationId,driverId]` on the table `shipments` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[organizationId,vehicleId]` on the table `shipments` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "shipment_active_driver_key";

-- DropIndex
DROP INDEX "shipment_active_vehicle_key";

-- CreateIndex
CREATE UNIQUE INDEX "shipment_active_driver_key" ON "shipments"("organizationId", "driverId") WHERE ("status" IN ('ASSIGNED', 'IN_TRANSIT', 'DELAYED') AND "driverId" IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "shipment_active_vehicle_key" ON "shipments"("organizationId", "vehicleId") WHERE ("status" IN ('ASSIGNED', 'IN_TRANSIT', 'DELAYED') AND "vehicleId" IS NOT NULL);
