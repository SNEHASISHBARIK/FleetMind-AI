const LABELS = {
  orchestrator: 'Orchestrator',
  monitor: 'Fleet Monitoring',
  route: 'Route Optimizer',
  cost: 'Cost Intelligence',
  maintenance: 'Maintenance Review',
  report: 'Reporting',
  'gemini-summary': 'Gemini summary',
};
const TITLES = {
  fleet: 'Complete Fleet Analysis',
  delay: 'Delivery Delay Analysis',
  route: 'Route Optimization Review',
  maintenance: 'Maintenance Review',
  daily: 'Daily Fleet Report',
};
export const title = (run) => TITLES[run?.input?.template] || 'Fleet analysis';
export const label = (id) => LABELS[id] || id;
export const writeRoles = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];
export const approverRoles = ['OWNER', 'ADMIN', 'MANAGER'];
export const date = (value) => (value ? new Date(value).toLocaleString() : '—');
