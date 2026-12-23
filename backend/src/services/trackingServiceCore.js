import { AuthError } from '../utils/authError.js';
import { routeFor, progressAt, nextLocation } from '../validators/trackingValidator.js';
import { trackingRepository } from '../repositories/trackingRepository.js';
import { directPath, savedPath, routeProgress, savedLocation } from './trackingPath.js';
const notFound = () => new AuthError(404, 'Shipment not found.', 'SHIPMENT_NOT_FOUND');
const conflict = (m) => new AuthError(409, m, 'TRACKING_CONFLICT');
const serialize = (event) =>
  event
    ? {
        ...event,
        latitude: Number(event.latitude),
        longitude: Number(event.longitude),
        speedKph: event.speedKph == null ? null : Number(event.speedKph),
      }
    : null;
const roundProgress = (p) => (p == null ? null : p >= 0.9999 ? 100 : Math.min(99, Math.round(p * 100)));
const permittedPlan = (p) => ['PLANNED', 'ACTIVE'].includes(p?.status);
export function assertTrackable(row, pair) {
  if (!row) throw notFound();
  if (
    row.status !== 'IN_TRANSIT' ||
    !row.vehicleId ||
    !row.driverId ||
    row.vehicle?.status !== 'IN_TRANSIT' ||
    row.driver?.status !== 'ON_DUTY' ||
    !pair
  )
    throw new AuthError(
      409,
      'Start transit with a valid active fleet assignment before simulating.',
      'SHIPMENT_NOT_IN_TRANSIT',
    );
  const route = routeFor(row.origin, row.destination);
  if (!route)
    throw new AuthError(
      409,
      'Use two different supported cities for this simulation.',
      'UNSUPPORTED_ROUTE',
    );
  return route;
}
export function createTrackingService(
  db,
  { intervalMs = 3000, maximum = 100, notify = () => {}, authorize = async () => true } = {},
) {
  const repo = trackingRepository(db),
    running = new Map(),
    starting = new Set();
  let timer = null,
    ticking = false;
  const key = (org, id) => org + ':' + id;
  async function lookup(tx, org, id) {
    const row = await tx.shipment(org, id);
    if (!row) throw notFound();
    return row;
  }
  async function bound(tx, org, id) {
    const rows = await tx.bound(org, id);
    if (rows.length > 1)
      throw conflict('Multiple historical route bindings found. Contact the fleet administrator.');
    return rows[0] || null;
  }
  async function snapshot(tx, org, id) {
    const row = await lookup(tx, org, id),
      [plan, latest] = await Promise.all([bound(tx, org, id), tx.latest(org, id)]);
    const count = plan ? await tx.count(org, id) : null;
    let route = null,
      routeError = '';
    try {
      route = plan ? savedPath(row, plan) : directPath(row);
    } catch (e) {
      if (!(e instanceof AuthError)) throw e;
      routeError = e.message;
    }
    if (plan && !permittedPlan(plan))
      routeError =
        'The bound route plan is no longer available for simulation. Existing tracking history is retained.';
    if (plan && !latest)
      routeError = 'The bound route has no recorded starting location. Contact the fleet administrator.';
    if (latest && row.vehicleId && latest.vehicleId !== row.vehicleId)
      routeError = 'The shipment vehicle changed after tracking began. Existing history is retained.';
    const fraction = route ? (plan ? routeProgress(count) : progressAt(route, latest)) : null;
    return { row, plan, latest, count, route, routeError, fraction };
  }
  function info(s, isRunning) {
    const { row, plan, latest, route, routeError, fraction } = s;
    return {
      ...row,
      route,
      routeError,
      routePlanId: plan?.id ?? null,
      latest: serialize(latest),
      progress: roundProgress(fraction),
      running: !!isRunning,
    };
  }
  async function state(org, id) {
    return db.$transaction(
      async (dbtx) => info(await snapshot(trackingRepository(dbtx), org, id), running.has(key(org, id))),
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async function options(org, id) {
    return db.$transaction(
      async (dbtx) => {
        const tx = trackingRepository(dbtx),
          s = await snapshot(tx, org, id);
        if (s.latest || s.plan || s.row.status !== 'IN_TRANSIT') return { items: [], locked: true };
        const items = [];
        for (const plan of await tx.plans(org, id)) {
          try {
            items.push({ id: plan.id, name: plan.name, route: savedPath(s.row, plan) });
          } catch (e) {
            if (!(e instanceof AuthError)) throw e;
          }
        }
        return { items, locked: false };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async function check(tx, org, id) {
    const s = await snapshot(tx, org, id);
    const { row } = s,
      pair = row.vehicleId && row.driverId ? await tx.pair(org, row.vehicleId, row.driverId) : null;
    assertTrackable(row, pair);
    if (s.routeError) throw conflict(s.routeError);
    if (!s.route) throw conflict('No supported simulation route.');
    return s;
  }
  function changed(org) {
    Promise.resolve()
      .then(() => notify(org))
      .catch(() => {});
  }
  async function start(org, id, claims, input = {}) {
    const k = key(org, id);
    if (starting.has(k)) throw conflict('Simulation start is already in progress. Refresh and retry.');
    if (running.has(k)) {
      const current = await state(org, id);
      if (input.routePlanId && current.routePlanId !== input.routePlanId)
        throw conflict('The simulation path is already locked.');
      return current;
    }
    if (running.size + starting.size >= maximum)
      throw new AuthError(
        429,
        'Simulation limit reached. Pause another shipment first.',
        'SIMULATION_LIMIT',
      );
    starting.add(k);
    try {
      await db.$transaction(
        async (dbtx) => {
          const tx = trackingRepository(dbtx),
            s = await check(tx, org, id);
          if (s.latest && s.fraction >= 0.9999)
            throw conflict('Simulation already reached the destination. Mark delivery separately.');
          if (s.latest) {
            if (input.routePlanId && input.routePlanId !== s.plan?.id)
              throw conflict('The path cannot change after recording tracking locations.');
            return;
          }
          let path = s.route;
          if (input.routePlanId) {
            const plan = await tx.plan(org, id, input.routePlanId);
            if (!plan) throw new AuthError(404, 'Saved shipment route not found.', 'NOT_FOUND');
            if (!permittedPlan(plan)) throw conflict('Select a planned or active route.');
            path = savedPath(s.row, plan);
            if ((await tx.bind(org, id, plan)).count !== 1)
              throw conflict('Saved route changed. Refresh and try again.');
          }
          // Record the first point atomically with the binding; no route switch after this.
          await tx.insert(
            org,
            id,
            s.row.vehicleId,
            path.planId ? savedLocation(path, 0) : nextLocation(path, null),
          );
        },
        { isolationLevel: 'Serializable' },
      );
      running.set(k, { org, id, claims });
      changed(org);
      return state(org, id);
    } catch (e) {
      if (e?.code === 'P2034') throw conflict('Concurrent tracking update. Refresh and try again.');
      throw e;
    } finally {
      starting.delete(k);
    }
  }
  async function pause(org, id) {
    await lookup(repo, org, id);
    if (starting.has(key(org, id))) throw conflict('Wait for simulation start to finish.');
    running.delete(key(org, id));
    changed(org);
    return state(org, id);
  }
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      for (const [k, job] of [...running.entries()]) {
        if (running.get(k) !== job) continue;
        try {
          if (!(await authorize(job.claims, job.org))) {
            running.delete(k);
            changed(job.org);
            continue;
          }
          if (running.get(k) !== job) continue;
          const done = await db.$transaction(
            async (dbtx) => {
              const tx = trackingRepository(dbtx),
                s = await check(tx, job.org, job.id);
              if (running.get(k) !== job) return true;
              if (s.fraction >= 0.9999) return true;
              const location = s.plan
                ? savedLocation(s.route, s.count)
                : nextLocation(s.route, s.latest);
              await tx.insert(job.org, job.id, s.row.vehicleId, location);
              return location.complete;
            },
            { isolationLevel: 'Serializable' },
          );
          if (done && running.get(k) === job) running.delete(k);
          changed(job.org);
        } catch (e) {
          if (e?.code === 'P2034') continue;
          if (running.get(k) === job) running.delete(k);
          if (!(e instanceof AuthError))
            console.error('FleetMind tracking simulation paused:', e?.code || e?.name || 'Error');
          changed(job.org);
        }
      }
    } finally {
      ticking = false;
    }
  }
  function summaries(org, rows) {
    return rows.map((r) => {
      const { trackingEvents, routePlans, _count, ...row } = r,
        latest = trackingEvents[0],
        planId = routePlans[0]?.id ?? null,
        route = planId ? null : directPath(row);
      return {
        ...row,
        routePlanId: planId,
        route,
        latest: serialize(latest),
        progress: roundProgress(
          planId ? routeProgress(_count.trackingEvents) : route ? progressAt(route, latest) : null,
        ),
        running: running.has(key(org, row.id)),
      };
    });
  }
  return {
    async list(org) {
      return summaries(org, await repo.list(org));
    },
    async overview(org) {
      const [rows, counts] = await Promise.all([repo.list(org), repo.counts(org)]);
      return {
        items: summaries(org, rows),
        counts: { ...counts, running: [...running.values()].filter((j) => j.org === org).length },
        limited: counts.active + counts.history > rows.length,
      };
    },
    state,
    options,
    async history(org, id, limit) {
      await lookup(repo, org, id);
      return (await repo.history(org, id, limit)).map(serialize);
    },
    start,
    pause,
    tick,
    run() {
      if (!timer) {
        timer = setInterval(() => void tick(), intervalMs);
        timer.unref?.();
      }
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      running.clear();
      starting.clear();
    },
  };
}
