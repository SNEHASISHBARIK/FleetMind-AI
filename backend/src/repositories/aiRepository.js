const OPEN = ['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELAYED'];
const scope = (org) => {
  if (typeof org !== 'string' || !org) throw Error('Organization scope required.');
  return { organizationId: org };
};
const sum = (rows) => rows.reduce((n, r) => n + r._count._all, 0);
const status = (rows, value) => rows.find((r) => r.status === value)?._count._all || 0;
const runSelect = {
  id: true,
  agentName: true,
  status: true,
  output: true,
  error: true,
  createdAt: true,
  startedAt: true,
  finishedAt: true,
};
const commandFilter = { agentName: { startsWith: 'command:' } };
export function aiRepository(db) {
  return {
    async snapshot(org, now = new Date()) {
      const where = scope(org),
        group = (model) => model.groupBy({ by: ['status'], where, _count: { _all: true } });
      const [
        v,
        d,
        s,
        r,
        overdue,
        unassigned,
        assignments,
        fuel,
        inrFuel,
        maintenance,
        completed,
        failed,
      ] = await Promise.all([
        group(db.vehicle),
        group(db.driver),
        group(db.shipment),
        group(db.routePlan),
        db.shipment.count({
          where: { ...where, status: { in: OPEN }, scheduledDeliveryAt: { lt: now } },
        }),
        db.shipment.count({
          where: { ...where, status: 'PENDING', OR: [{ driverId: null }, { vehicleId: null }] },
        }),
        db.vehicleAssignment.count({ where: { ...where, endedAt: null } }),
        db.fuelRecord.aggregate({ where, _count: { _all: true }, _sum: { litres: true } }),
        db.fuelRecord.aggregate({
          where: { ...where, currency: 'INR' },
          _count: { _all: true },
          _sum: { totalCost: true },
        }),
        db.maintenanceRecord.count({
          where: { ...where, status: { in: ['SCHEDULED', 'IN_PROGRESS'] }, scheduledAt: { lt: now } },
        }),
        db.agentRun.count({ where: { ...where, ...commandFilter, status: 'SUCCEEDED' } }),
        db.agentRun.count({ where: { ...where, ...commandFilter, status: 'FAILED' } }),
      ]);
      return {
        capturedAt: now.toISOString(),
        vehicles: sum(v),
        availableVehicles: status(v, 'AVAILABLE'),
        inTransitVehicles: status(v, 'IN_TRANSIT'),
        maintenanceVehicles: status(v, 'MAINTENANCE'),
        drivers: sum(d),
        availableDrivers: status(d, 'AVAILABLE'),
        onDutyDrivers: status(d, 'ON_DUTY'),
        activeAssignments: assignments,
        shipments: sum(s),
        pendingShipments: status(s, 'PENDING'),
        assignedShipments: status(s, 'ASSIGNED'),
        inTransitShipments: status(s, 'IN_TRANSIT'),
        delayedShipments: status(s, 'DELAYED'),
        deliveredShipments: status(s, 'DELIVERED'),
        overdueOpenShipments: overdue,
        unassignedPendingShipments: unassigned,
        plannedRoutes: status(r, 'PLANNED'),
        activeRoutes: status(r, 'ACTIVE'),
        fuelRecords: fuel._count._all,
        fuelLitres: Number(fuel._sum.litres || 0),
        inrFuelRecords: inrFuel._count._all,
        fuelCostInr: Number(inrFuel._sum.totalCost || 0),
        overdueMaintenance: maintenance,
        completedRuns: completed,
        failedRuns: failed,
      };
    },
    async history(org, page) {
      const items = await db.agentRun.findMany({
        where: { ...scope(org), ...commandFilter },
        select: runSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * 20,
        take: 21,
      });
      return { items: items.slice(0, 20), page, hasNext: items.length > 20 };
    },
    async record(org, actor, agent, { startedAt, output, error, input }) {
      // No questions, secrets, or Gemini messages are persisted by the command center.
      return db.$transaction(async (tx) => {
        const row = await tx.agentRun.create({
          data: {
            ...scope(org),
            agentName: 'command:' + agent,
            status: error ? 'FAILED' : 'SUCCEEDED',
            startedAt,
            finishedAt: new Date(),
            input,
            output: output || undefined,
            error: error || null,
          },
          select: runSelect,
        });
        await tx.auditLog.create({
          data: {
            ...scope(org),
            actorId: actor,
            action: 'RUN_FLEET_AGENT',
            resourceType: 'AGENT_RUN',
            resourceId: row.id,
            metadata: { agent, status: row.status },
          },
        });
        return row;
      });
    },
  };
}
