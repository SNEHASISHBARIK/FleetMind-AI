/*
  Warnings:

  - A unique constraint covering the columns `[organizationId,driverId]` on the table `vehicle_assignments` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[organizationId,vehicleId]` on the table `vehicle_assignments` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "vehicle_assignment_active_driver_key" ON "vehicle_assignments"("organizationId", "driverId") WHERE ("endedAt" IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_assignment_active_vehicle_key" ON "vehicle_assignments"("organizationId", "vehicleId") WHERE ("endedAt" IS NULL);
