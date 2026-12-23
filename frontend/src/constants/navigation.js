import {
  LayoutDashboard,
  Truck,
  Users,
  Package,
  MapPin,
  Route,
  Bot,
  Workflow,
  ChartNoAxesCombined,
  Fuel,
  Wallet,
  Bell,
  Settings,
  ShieldCheck,
  BrainCircuit,
  ClipboardCheck,
  Wrench,
} from 'lucide-react';
export const navigation = [
  ['Dashboard', '/', LayoutDashboard],
  ['Vehicles', '/vehicles', Truck],
  ['Maintenance', '/maintenance', Wrench],
  ['Drivers', '/drivers', Users],
  ['Shipments', '/shipments', Package],
  ['Live Tracking', '/tracking', MapPin],
  ['Route Planning', '/routes', Route],
  ['AI Command Center', '/ai', Bot],
  ['Agent Workflows', '/ai/workflows', Workflow],
  ['Predictions', '/ai/predictions', BrainCircuit],
  ['Approvals', '/ai/approvals', ClipboardCheck],
  ['Fleet Performance', '/analytics/fleet', ChartNoAxesCombined],
  ['Analytics', '/analytics', ChartNoAxesCombined],
  ['Fuel Analytics', '/analytics/fuel', Fuel],
  ['Cost Reports', '/analytics/costs', Wallet],
  ['Notifications', '/notifications', Bell],
  ['Audit Logs', '/audit-logs', ShieldCheck],
  ['Settings', '/settings', Settings],
];

// Match the API's read permissions. Mutations are checked separately by the API.
const fleetRoles = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
const auditRoles = ['OWNER', 'ADMIN', 'MANAGER'];
export function canOpenPage(role, path) {
  if (path === '/settings') return role === 'DRIVER' || fleetRoles.includes(role);
  if (path === '/audit-logs') return auditRoles.includes(role);
  return fleetRoles.includes(role);
}

export function navigationFor(role) {
  return navigation.filter(([, path]) => canOpenPage(role, path));
}
