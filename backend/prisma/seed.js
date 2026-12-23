// Explicit, repeat-safe DEVELOPMENT seed. Creates no login credentials.
import { prisma, disconnectDatabase } from "../src/config/database.js";

if (process.env.NODE_ENV === "production") {
  console.error("Demo seeding is disabled in production.");
  process.exitCode = 1;
} else if (process.env.FLEETMIND_ALLOW_DEMO_SEED !== "yes") {
  console.error("For local development only, set FLEETMIND_ALLOW_DEMO_SEED=yes.");
  process.exitCode = 1;
} else {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const organization = await tx.organization.upsert({
        where: { slug: "fleetmind-demo" },
        create: { slug: "fleetmind-demo", name: "FleetMind Demo" },
        update: {},
      });
      const organizationId = organization.id;

      await tx.organizationSettings.upsert({
        where: { organizationId },
        create: { organizationId, timezone: "Asia/Kolkata", currency: "INR" },
        update: {},
      });

      const vehicles = [
        {
          registrationNumber: "FM-DEMO-001",
          name: "Demo delivery truck",
          vehicleType: "TRUCK",
          capacityKg: "3500"
        },
        {
          registrationNumber: "FM-DEMO-002",
          name: "Demo delivery van",
          vehicleType: "VAN",
          capacityKg: "1200"
        },
      ];

      for (const vehicle of vehicles) {
        await tx.vehicle.upsert({
          where: {
            organizationId_registrationNumber: {
              organizationId,
              registrationNumber: vehicle.registrationNumber
            }
          },
          create: { organizationId, ...vehicle },
          update: {},
        });
      }

      const drivers = [
        { name: "Demo Driver One", licenseNumber: "FM-DEMO-LIC-001" },
        { name: "Demo Driver Two", licenseNumber: "FM-DEMO-LIC-002" },
      ];

      for (const driver of drivers) {
        await tx.driver.upsert({
          where: {
            organizationId_licenseNumber: { organizationId, licenseNumber: driver.licenseNumber }
          },
          create: { organizationId, ...driver },
          update: {},
        });
      }

      await tx.shipment.upsert({
        where: { organizationId_reference: { organizationId, reference: "FM-DEMO-SHP-001" } },
        create: {
          organizationId,
          reference: "FM-DEMO-SHP-001",
          customerName: "Demo Customer",
          origin: "Bhubaneswar",
          destination: "Cuttack",
          weightKg: "120",
          status: "PENDING",
        },
        update: {},
      });

      return {
        organization: organization.slug,
        vehicles: await tx.vehicle.count({ where: { organizationId } }),
        drivers: await tx.driver.count({ where: { organizationId } }),
        shipments: await tx.shipment.count({ where: { organizationId } }),
      };
    });
    console.log("Demo seed completed.");
    console.table([result]);
  } catch (error) {
    console.error("Seed failed:", error.code || error.name);
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}
