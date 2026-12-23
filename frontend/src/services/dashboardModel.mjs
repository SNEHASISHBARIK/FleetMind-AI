export const READ_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
export const ACTIVE = ['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELAYED'];
export const PERIODS = [7, 30, 90];
export const AGENTS = {
  orchestrator: 'Orchestrator',
  route: 'Route Optimizer',
  monitor: 'Fleet Monitoring',
  cost: 'Cost Intelligence',
  maintenance: 'Maintenance Review',
  report: 'Reporting',
};
export const label = (value) =>
  typeof value === 'string'
    ? value
        .toLowerCase()
        .replaceAll('_', ' ')
        .replace(/^./, (c) => c.toUpperCase())
    : '—';
export const number = (value) =>
  typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString('en-IN', { maximumFractionDigits: 2 })
    : '—';
export const date = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isFinite(d.getTime())
    ? d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : '—';
};
export const money = (value, currency) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  try {
    return Number(value).toLocaleString('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    });
  } catch {
    return number(Number(value)) + ' ' + currency;
  }
};
export function activeCount(shipments) {
  if (!shipments || !ACTIVE.every((k) => Number.isSafeInteger(shipments[k]) && shipments[k] >= 0))
    return null;
  return ACTIVE.reduce((total, k) => total + shipments[k], 0);
}
export const currencyRow = (rows, currency) =>
  Array.isArray(rows) ? (rows.find((r) => r.currency === currency) ?? null) : null;
export function defaultTracking(items, selected) {
  if (!Array.isArray(items)) return '';
  return items.some((r) => r.id === selected)
    ? selected
    : items.find((r) => r.running)?.id ||
        items.find((r) => ['IN_TRANSIT', 'DELAYED'].includes(r.status))?.id ||
        items[0]?.id ||
        '';
}
export function safeRoute(detail) {
  const r = detail?.route;
  const valid = (p) =>
    Array.isArray(p) &&
    p.length === 2 &&
    p.every(Number.isFinite) &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 85;
  if (!r || !valid(r.start) || !valid(r.end)) return null;
  const coordinates = r.coordinates ?? [r.start, r.end];
  if (
    !Array.isArray(coordinates) ||
    coordinates.length < 2 ||
    coordinates.length > 20000 ||
    !coordinates.every(valid)
  )
    return null;
  return { ...r, coordinates, source: r.source || 'STRAIGHT_LINE_ESTIMATE' };
}
export function validLocation(latest) {
  return latest &&
    Number.isFinite(latest.latitude) &&
    Number.isFinite(latest.longitude) &&
    Math.abs(latest.latitude) <= 85 &&
    Math.abs(latest.longitude) <= 180
    ? latest
    : null;
}
export function agentName(row) {
  const name = String(row?.agentName || '').replace(/^command:/, '');
  return AGENTS[name] || label(name);
}
export function recentAnalysis(row) {
  return typeof row?.output?.answer === 'string' ? row.output.answer.trim().slice(0, 450) : '';
}
export function dashboardMetrics(snapshot) {
  const c = snapshot?.current,
    d = snapshot?.delivery;
  return {
    vehicles: c?.totalVehicles ?? null,
    available: c?.vehicles?.AVAILABLE ?? null,
    drivers: c?.totalDrivers ?? null,
    onDuty: c?.drivers?.ON_DUTY ?? null,
    active: activeCount(c?.shipments),
    inTransit: c?.shipments?.IN_TRANSIT ?? null,
    delivered: d?.delivered ?? null,
    onTimeRate: d?.onTimeRate ?? null,
    fuel: snapshot?.fuel?.litres ?? null,
    expense: currencyRow(snapshot?.expenses, 'INR')?.amount ?? null,
  };
}
