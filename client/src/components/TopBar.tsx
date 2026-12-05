import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import NotificationBell from './NotificationBell';
import EduLogo from './EduLogo';

const TopBar = ({ onLogoClick }: { onLogoClick?: () => void }) => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const goHome = () => {
    if (onLogoClick) return onLogoClick();
    navigate('/');
  };

  const goToDashboard = () => {
    if (!user) return;
    if (user.role === 'ADMIN') navigate('/admin');
    else if (user.role === 'INSTRUCTOR') navigate('/instructor');
    else navigate('/student');
  };

  return (
    <div className="top-bar">
      <a className="brand" onClick={goHome} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <EduLogo size={22} />
        <span>Lumen<em>Learner</em></span>
      </a>
      <div className="top-bar-actions">
        {user && <NotificationBell />}
        <button className="theme-toggle-btn" onClick={toggleTheme} aria-label="Toggle theme" title="Toggle theme">
          {theme === 'dark' ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            </svg>
          )}
        </button>
        {user && (
          <>
            <span className="top-bar-user">Hi, {user.name.split(' ')[0]}</span>
            <button className="btn-ghost" onClick={goToDashboard}>Dashboard</button>
            <button className="btn-ghost" onClick={logout}>Log out</button>
          </>
        )}
      </div>
    </div>
  );
};

export default TopBar;
