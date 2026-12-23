BEGIN;

ALTER TABLE "vehicles"
  ADD COLUMN "passengerSeats" SMALLINT,
  ADD CONSTRAINT "vehicles_positive_passenger_seats" CHECK ("passengerSeats" > 0);

-- Existing freight rows have a null count. Passenger trips carry no cargo measurements.
ALTER TABLE "shipments"
  ADD COLUMN "passengerCount" SMALLINT,
  ADD CONSTRAINT "shipments_passenger_trip_fields" CHECK (
    "passengerCount" IS NULL OR (
      "passengerCount" > 0 AND "cargoDescription" IS NULL
      AND "weightKg" IS NULL AND "scheduledDeliveryAt" IS NOT NULL
    )
  );

COMMIT;
