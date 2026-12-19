import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api, useLoad } from './lib/api.js';
import { setCurrency } from './lib/format.js';
import { Bell, CalendarClock, Car, ChartLine, CreditCard, ExternalLink, FileChartColumn, FileText, Funnel, Handshake, LayoutDashboard, LogOut, Menu, Moon, Receipt, ScrollText, Settings as SettingsIcon, Sun, UserRound, Users, UsersRound, Wallet } from 'lucide-react';
import { Emblem, Empty } from './components/ui.jsx';
import { Login, Signup, Forgot, Reset, AcceptInvite } from './pages/auth.jsx';
import { Dashboard, Analytics } from './pages/dashboard.jsx';
import { Vehicles, VehicleDetail } from './pages/vehicles.jsx';
import { Customers, CustomerDetail, Leads, TestDrives } from './pages/crm.jsx';
import { Deals, Invoices, InvoiceDetail, Payments } from './pages/sales.jsx';
import { Expenses, Reports } from './pages/money.jsx';
import { Notifications, Audit, Team, Settings, Billing, Profile } from './pages/admin.jsx';
import { Showroom, ShowroomCar, Paid } from './pages/public.jsx';

const Session = createContext(null);
export const useSession = () => useContext(Session);
const ALL = ['owner', 'manager', 'sales', 'accountant'];
const SALES = ['owner', 'manager', 'sales'];
const MONEY = ['owner', 'manager', 'accountant'];

// path, label, page, who can open it, icon, sidebar group
const PAGES = [
  ['/', 'Dashboard', Dashboard, ALL, LayoutDashboard, 'Overview'],
  ['/vehicles', 'Vehicles', Vehicles, ALL, Car, 'Sales'],
  ['/customers', 'Customers', Customers, ALL, Users, 'Sales'],
  ['/leads', 'Leads', Leads, SALES, Funnel, 'Sales'],
  ['/test-drives', 'Test drives', TestDrives, SALES, CalendarClock, 'Sales'],
  ['/deals', 'Deals', Deals, ALL, Handshake, 'Sales'],
  ['/invoices', 'Invoices', Invoices, MONEY, FileText, 'Finance'],
  ['/payments', 'Payments', Payments, MONEY, CreditCard, 'Finance'],
  ['/expenses', 'Expenses', Expenses, MONEY, Receipt, 'Finance'],
  ['/analytics', 'Analytics', Analytics, MONEY, ChartLine, 'Insight'],
  ['/reports', 'Reports', Reports, MONEY, FileChartColumn, 'Insight'],
  ['/notifications', 'Notifications', Notifications, ALL, Bell, 'Workspace'],
  ['/audit', 'Audit log', Audit, ['owner'], ScrollText, 'Workspace'],
  ['/team', 'Team', Team, ['owner'], UsersRound, 'Workspace'],
  ['/settings', 'Settings', Settings, ['owner'], SettingsIcon, 'Workspace'],
  ['/billing', 'Billing', Billing, ['owner'], Wallet, 'Workspace'],
  ['/profile', 'My profile', Profile, ALL, UserRound, 'Workspace'],
];
const initials = (name) => name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

function Shell({ session, signOut }) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const location = useLocation();
  const notes = useLoad('/notifications');
  const unread = notes.data?.filter((n) => !n.read).length || 0;
  useEffect(() => { setOpen(false); notes.reload(); }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const role = session.user.role;
  const allowed = PAGES.filter((p) => p[3].includes(role));
  const groups = [...new Set(allowed.map((p) => p[5]))];
  const current = [...allowed].reverse().find((p) => (p[0] === '/' ? location.pathname === '/' : location.pathname.startsWith(p[0])));
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* storage blocked */ }
    setTheme(next);
  };
  return (
    <div className="shell">
      {open && <button className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} />}
      <aside className={`side ${open ? 'open' : ''}`} aria-label="Sidebar">
        <Link to="/" className="brand"><Emblem /><span><b>AUREL</b><small>MOTORS</small></span></Link>
        <nav className="nav" aria-label="Main">
          {groups.map((g) => (
            <div key={g}>
              <div className="nav-group">{g}</div>
              {allowed.filter((p) => p[5] === g).map(([path, label, , , Icon]) => (
                <NavLink key={path} to={path} end={path === '/'}><Icon size={18} />{label}{path === '/notifications' && unread > 0 && <span className="badge">{unread}</span>}</NavLink>
              ))}
            </div>
          ))}
          <div className="nav-group">Public</div>
          <a href={`/showroom/${session.dealership.slug}`} target="_blank" rel="noreferrer"><ExternalLink size={18} />Showroom page</a>
        </nav>
        <div className="side-foot">
          <Link to="/profile" className="avatar" aria-label="My profile">{initials(session.user.name)}</Link>
          <div className="who"><b>{session.user.name}</b><span className="muted small">{role} · {session.dealership.name}</span></div>
          <button className="icon-btn" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}><Menu size={18} /></button>
          <div className="crumb"><span>{session.dealership.name}</span><span aria-hidden="true">/</span><b>{current?.[1] || 'Page'}</b></div>
          <div className="grow" />
          <button className="icon-btn" onClick={toggle} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
          <Link className="btn icon-btn" to="/notifications" aria-label={`Notifications${unread ? `, ${unread} new` : ''}`}><Bell size={17} />{unread > 0 && <span className="badge" style={{ position: 'absolute', top: -6, right: -6 }}>{unread}</span>}</Link>
        </header>
        <main>
          <div className="page" key={location.pathname}>
            <Routes>
              {allowed.map(([path, , Page]) => <Route key={path} path={path} element={<Page />} />)}
              {['/login', '/signup', '/invite/:token'].map((path) => <Route key={path} path={path} element={<Navigate to="/" replace />} />)}
              <Route path="/vehicles/:id" element={<VehicleDetail />} />
              <Route path="/customers/:id" element={<CustomerDetail />} />
              {role !== 'sales' && <Route path="/invoices/:id" element={<InvoiceDetail />} />}
              <Route path="*" element={<Empty>That page does not exist or your role cannot open it. <Link to="/">Go to the dashboard</Link></Empty>} />
            </Routes>
          </div>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(undefined);
  const [error, setError] = useState('');
  const { pathname } = useLocation();
  const isPublic = pathname.startsWith('/showroom/') || pathname === '/paid';

  const refresh = useCallback(async () => {
    try {
      const s = await api('/auth/me');
      setCurrency(s.dealership.currency);
      setSession(s);
      setError('');
    } catch (e) {
      if (e.status === 401) setSession(null);
      else setError(e.message);
    }
  }, []);
  useEffect(() => { if (!isPublic) refresh(); }, [refresh, isPublic]);

  if (isPublic) {
    return <Routes><Route path="/showroom/:slug" element={<Showroom />} /><Route path="/showroom/:slug/:id" element={<ShowroomCar />} /><Route path="/paid" element={<Paid />} /></Routes>;
  }
  if (error) return <div className="state" role="alert"><p className="error">{error}</p><button onClick={refresh}>Try again</button></div>;
  if (session === undefined) return <div className="state" role="status">Loading…</div>;

  const signOut = async () => { await api('/auth/logout', { method: 'POST' }); setSession(null); };
  return (
    <Session.Provider value={{ ...session, refresh }}>
      {session ? <Shell session={session} signOut={signOut} /> : (
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot" element={<Forgot />} />
          <Route path="/reset/:token" element={<Reset />} />
          <Route path="/invite/:token" element={<AcceptInvite />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      )}
    </Session.Provider>
  );
}
