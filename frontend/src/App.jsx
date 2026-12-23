import FleetNotificationRuntime from './components/layout/FleetNotificationRuntime.jsx';

import { canOpenPage } from './constants/navigation.js';
import { useFleetMindAuth } from './hooks/useFleetMindAuth.js';
import { Routes, Route, Link, Navigate } from 'react-router-dom';

// Authentication
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import ForgotPassword from './pages/auth/ForgotPassword';
import { AuthGuard } from './pages/auth/AuthPage';

// Layout and reusable components
import MainLayout from './components/layout/MainLayout';
import { lazy } from 'react';
import GlassCard from './components/ui/GlassCard';

// Dashboard
const Dashboard = lazy(() => import('./pages/LiveDashboard.jsx'));

// Vehicle management
const LiveMaintenance = lazy(() => import('./pages/LiveMaintenance.jsx'));
const Vehicles = lazy(() => import('./pages/Vehicles'));
const VehicleDetails = lazy(() => import('./pages/VehicleDetails'));

// Driver management
const Drivers = lazy(() => import('./pages/Drivers'));
const DriverDetails = lazy(() => import('./pages/DriverDetails'));

// Shipment management
const Shipments = lazy(() => import('./pages/Shipments'));
const ShipmentDetails = lazy(() => import('./pages/ShipmentDetails'));

// Tracking and route management
const LiveTracking = lazy(() => import('./pages/LiveTracking'));
const RoutePlanning = lazy(() => import('./pages/RoutePlanning'));

// Artificial intelligence
const AICommandCenter = lazy(() => import('./pages/ai/AICommandCenter'));
const AgentWorkflows = lazy(() => import('./pages/ai/AgentWorkflows'));
const Predictions = lazy(() => import('./pages/ai/Predictions'));
const Approvals = lazy(() => import('./pages/ai/Approvals'));

// Analytics
const Analytics = lazy(() => import('./pages/analytics/LiveAnalytics.jsx'));
const FleetPerformance = lazy(() => import('./pages/analytics/LiveFleetPerformance.jsx'));
const FuelAnalytics = lazy(() => import('./pages/analytics/LiveFuelAnalytics.jsx'));
const CostReports = lazy(() => import('./pages/analytics/LiveCostReports.jsx'));

// System management
const Notifications = lazy(() => import('./pages/LiveNotifications.jsx'));
const AuditLogs = lazy(() => import('./pages/LiveAuditLogs.jsx'));
const Settings = lazy(() => import('./pages/LiveSettings.jsx'));

const appRoutes = [
  { path: '/vehicles', Component: Vehicles },
  { path: '/maintenance', Component: LiveMaintenance },
  { path: '/vehicles/:id', Component: VehicleDetails },

  { path: '/drivers', Component: Drivers },
  { path: '/drivers/:id', Component: DriverDetails },

  { path: '/shipments', Component: Shipments },
  { path: '/shipments/:id', Component: ShipmentDetails },

  { path: '/tracking', Component: LiveTracking },
  { path: '/routes', Component: RoutePlanning },

  { path: '/ai', Component: AICommandCenter },
  { path: '/ai/workflows', Component: AgentWorkflows },
  { path: '/ai/predictions', Component: Predictions },
  { path: '/ai/approvals', Component: Approvals },

  { path: '/analytics', Component: Analytics },
  { path: '/analytics/fleet', Component: FleetPerformance },
  { path: '/analytics/fuel', Component: FuelAnalytics },
  { path: '/analytics/costs', Component: CostReports },

  { path: '/notifications', Component: Notifications },
  { path: '/audit-logs', Component: AuditLogs },
  { path: '/settings', Component: Settings },
];

function AuthorizedPage({ path, Component }) {
  const { session } = useFleetMindAuth();
  if (!session) return <Navigate to="/login" replace />;
  if (canOpenPage(session.role, path)) return <Component />;
  if (path === '/' && session.role === 'DRIVER') return <Navigate to="/settings" replace />;
  return (
    <GlassCard className="placeholder" role="alert">
      <h1>Access denied</h1>
      <p>Your organization role does not allow this page.</p>
      <Link to="/settings">Account settings</Link>
    </GlassCard>
  );
}

function NotFound() {
  return (
    <GlassCard className="placeholder">
      <h1>404 - Page Not Found</h1>
      <p>The page you are looking for does not exist.</p>
      <Link to="/">Back to dashboard →</Link>
    </GlassCard>
  );
}

export default function App() {
  return (
    <FleetNotificationRuntime>
      <Routes>
        {/* Public authentication routes */}
        <Route path="/login" element={<Login />} />

        <Route path="/register" element={<Register />} />

        <Route path="/forgot-password" element={<ForgotPassword />} />

        {/* Protected application routes */}
        <Route element={<AuthGuard />}>
          <Route element={<MainLayout />}>
            <Route index element={<AuthorizedPage path="/" Component={Dashboard} />} />

            {appRoutes.map(({ path, Component }) => (
              <Route
                key={path}
                path={path}
                element={<AuthorizedPage path={path} Component={Component} />}
              />
            ))}

            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>
      </Routes>
    </FleetNotificationRuntime>
  );
}
