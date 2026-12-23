import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Menu, Moon, Search, Sun } from 'lucide-react';

import { useNotificationRuntime } from '../../hooks/useNotificationRuntime';
import { Logout } from '../../pages/auth/AuthPage';
import { useFleetMindAuth } from '../../hooks/useFleetMindAuth';
import { navigationFor, canOpenPage } from '../../constants/navigation';

export default function Navbar({ dark, toggleTheme, onMenu }) {
  const [search, setSearch] = useState('');
  const { session } = useFleetMindAuth();
  const profileName = session?.user.name?.trim() || session?.user.email || 'Account';
  const { unread } = useNotificationRuntime();
  const query = search.trim().toLowerCase();
  const matchingPages = query
    ? navigationFor(session?.role).filter(([name]) => name.toLowerCase().includes(query))
    : [];

  const initials = profileName
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

  return (
    <header className="glass navbar">
      <button type="button" className="icon-button menu-button" onClick={onMenu} aria-label="Open menu">
        <Menu aria-hidden="true" />
      </button>

      <div className="search">
        <Search size={18} aria-hidden="true" />
        <input
          aria-label="Search pages"
          placeholder="Search pages..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        {query && (
          <div className="search-results glass">
            {matchingPages.map(([name, path]) => (
              <Link key={path} to={path} onClick={() => setSearch('')}>
                {name}
              </Link>
            ))}

            {matchingPages.length === 0 && <small>No matching pages</small>}
          </div>
        )}
      </div>

      <div className="nav-actions">
        {canOpenPage(session?.role, '/notifications') && (
          <Link
            className="icon-button"
            to="/notifications"
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
          >
            <Bell size={20} aria-hidden="true" />
            {unread > 0 && <span className="notification-dot" aria-hidden="true" />}
          </Link>
        )}

        <button
          type="button"
          className="icon-button"
          onClick={toggleTheme}
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {dark ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
        </button>

        <Link to="/settings" className="profile" aria-label="Profile settings">
          <span className="avatar" aria-hidden="true">
            {initials}
          </span>
          <span>
            <strong>{profileName}</strong>
            <small>{session?.role}</small>
          </span>
        </Link>

        <Logout />
      </div>
    </header>
  );
}
