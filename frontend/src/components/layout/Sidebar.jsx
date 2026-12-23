import { useNotificationRuntime } from '../../hooks/useNotificationRuntime.js';
import { useFleetMindAuth } from '../../hooks/useFleetMindAuth.js';
import { navigationFor, canOpenPage } from '../../constants/navigation.js';
import { NavLink } from 'react-router-dom';
import { Truck, Bot, X } from 'lucide-react';
export default function Sidebar({ open, onClose }) {
  const { session } = useFleetMindAuth();
  const { unread } = useNotificationRuntime();
  return (
    <aside className={`glass sidebar ${open ? 'open' : ''}`}>
      <div className="brand">
        <span className="brand-icon">
          <Truck />
        </span>
        <div>
          <strong>FleetMind AI</strong>
          <small>Intelligent Logistics Platform</small>
        </div>
        <button className="mobile-close icon-button" onClick={onClose} aria-label="Close menu">
          <X />
        </button>
      </div>
      <nav>
        {navigationFor(session?.role).map(([label, path, Icon]) => (
          <NavLink key={path} to={path} end onClick={onClose}>
            <Icon size={18} />
            <span>{label}</span>
            {path === '/notifications' && unread > 0 && <small className="count">{unread}</small>}
          </NavLink>
        ))}
      </nav>
      {canOpenPage(session?.role, '/ai') && (
        <div className="assistant-card">
          <Bot size={30} />
          <strong>AI Fleet Assistant</strong>
          <small>Your intelligent logistics copilot</small>
          <NavLink to="/ai" onClick={onClose}>
            Explore AI →
          </NavLink>
        </div>
      )}
    </aside>
  );
}
