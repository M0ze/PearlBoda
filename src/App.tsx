import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Bike,
  Compass,
  Download,
  History,
  LifeBuoy,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { api, getSession, setSession } from './lib/api';
import type { City, Session } from './lib/types';
import { Landing } from './components/Landing';
import { RiderFinder } from './components/RiderFinder';
import { CustomerDashboard } from './components/CustomerDashboard';
import { RiderDashboard } from './components/RiderDashboard';
import { RideTracker } from './components/RideTracker';
import { SupportPage } from './components/SupportPage';
import './App.css';

const ownerEmail = 'mugaggamozes@gmail.com';
const ownerPhone = '+256764625700';
const whatsappNumber = ownerPhone.replace(/\D/g, '');

const FALLBACK_CITIES: City[] = [
  { name: 'Kampala', lat: 0.3476, lng: 32.5825 },
  { name: 'Hoima', lat: 1.4356, lng: 31.3524 },
  { name: 'Fort Portal', lat: 0.654, lng: 30.2749 },
];

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function NavigationBar({
  dark,
  onToggleTheme,
  installEvent,
  onInstall,
  session,
  onSignOut,
}: {
  dark: boolean;
  onToggleTheme: () => void;
  installEvent: InstallPromptEvent | null;
  onInstall: () => void;
  session: Session | null;
  onSignOut: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  return (
    <header className="site-nav is-scrolled">
      <Link to="/" className="brand" aria-label="PearlBoda Home">
        <span className="brand-mark"><Bike size={19} /></span>
        <span>Pearl<span className="brand-accent">Boda</span></span>
      </Link>

      <nav className={`nav-links ${menuOpen ? 'open' : ''}`} id="primary-navigation" aria-label="Main navigation">
        <Link to="/book" style={{ color: location.pathname === '/book' ? '#fff' : undefined }}>
          Find a Boda
        </Link>
        <Link to="/customer" style={{ color: location.pathname === '/customer' ? '#fff' : undefined }}>
          Passenger Dashboard
        </Link>
        <Link to="/rider" style={{ color: location.pathname === '/rider' ? '#fff' : undefined }}>
          Rider Portal
        </Link>
        <Link to="/support" style={{ color: location.pathname === '/support' ? '#fff' : undefined }}>
          Safety & Support
        </Link>
      </nav>

      <div className="nav-actions">
        {session ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Link
              to={session.role === 'driver' ? '/rider' : '/customer'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 12px',
                borderRadius: '999px',
                background: session.role === 'driver' ? 'rgba(250,204,21,0.12)' : 'rgba(236,72,153,0.12)',
                border: session.role === 'driver' ? '1px solid rgba(250,204,21,0.3)' : '1px solid rgba(236,72,153,0.3)',
                color: session.role === 'driver' ? '#facc15' : '#f472b6',
                fontSize: '0.78rem',
                fontWeight: 700,
              }}
            >
              <User size={13} /> {session.name.split(' ')[0]}
            </Link>
          </div>
        ) : (
          <Link to="/customer" className="button button-ghost button-small desktop-cta" style={{ minHeight: '36px', padding: '0 0.8rem', fontSize: '0.75rem' }}>
            Sign In
          </Link>
        )}

        {installEvent && (
          <button type="button" className="icon-button" aria-label="Install App" onClick={onInstall}>
            <Download size={18} />
          </button>
        )}

        <button
          type="button"
          className="icon-button"
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={onToggleTheme}
        >
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <Link to="/book" className="button button-primary button-small desktop-cta" style={{ minHeight: '36px', padding: '0 0.9rem', fontSize: '0.75rem' }}>
          Book a Ride <ArrowRight size={14} />
        </Link>

        <button
          type="button"
          className={`menu-button ${menuOpen ? 'active' : ''}`}
          aria-label="Toggle menu"
          aria-expanded={menuOpen}
          aria-controls="primary-navigation"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
    </header>
  );
}

function AppContent() {
  const [cities, setCities] = useState<City[]>(FALLBACK_CITIES);
  const [currentCity, setCurrentCity] = useState('Kampala');
  const [session, setSessionState] = useState<Session | null>(() => getSession());
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('pearlboda-theme') !== 'light';
    } catch {
      return true;
    }
  });
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('pearlboda-theme', dark ? 'dark' : 'light');
    } catch {
      /* ignore */
    }
  }, [dark]);

  useEffect(() => {
    api.cities().then(setCities).catch(() => setCities(FALLBACK_CITIES));
  }, []);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  };

  const handleSignOut = () => {
    setSession(null);
    setSessionState(null);
  };

  return (
    <div className={dark ? 'app' : 'app light-mode'}>
      <NavigationBar
        dark={dark}
        onToggleTheme={() => setDark(!dark)}
        installEvent={installEvent}
        onInstall={handleInstall}
        session={session}
        onSignOut={handleSignOut}
      />

      <main id="main">
        <Routes>
          <Route
            path="/"
            element={
              <Landing
                cities={cities}
                city={currentCity}
                onCityChange={setCurrentCity}
                onCreated={(created) => {
                  window.location.href = `/ride/${created.trackingToken}`;
                }}
                whatsappNumber={whatsappNumber}
              />
            }
          />

          <Route
            path="/book"
            element={
              <RiderFinder
                cities={cities}
                currentCity={currentCity}
                onCityChange={setCurrentCity}
                whatsappNumber={whatsappNumber}
              />
            }
          />

          <Route
            path="/customer"
            element={
              <CustomerDashboard
                cities={cities}
                whatsappNumber={whatsappNumber}
              />
            }
          />

          <Route
            path="/rider"
            element={
              <RiderDashboard
                cities={cities}
                whatsappNumber={whatsappNumber}
              />
            }
          />

          <Route
            path="/ride/:token"
            element={
              <RideTracker
                whatsappNumber={whatsappNumber}
                cities={cities}
                onBookAnother={() => {
                  window.location.href = '/book';
                }}
              />
            }
          />

          <Route
            path="/support"
            element={<SupportPage whatsappNumber={whatsappNumber} />}
          />
        </Routes>
      </main>

      <footer className="footer section-shell" style={{ marginTop: '4rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          <Link to="/" className="brand">
            <span className="brand-mark"><Bike size={18} /></span>
            <span>Pearl<span className="brand-accent">Boda</span></span>
          </Link>
          <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
            Empowering boda boda stages in Kampala, Hoima, and Fort Portal.
          </span>
        </div>

        <div style={{ display: 'flex', gap: '1.2rem', flexWrap: 'wrap', fontSize: '0.78rem' }}>
          <Link to="/book">Find Boda</Link>
          <Link to="/customer">Passenger Dashboard</Link>
          <Link to="/rider">Rider Portal</Link>
          <Link to="/support">Safety & Support</Link>
        </div>

        <span className="footer-contact">
          <a href={`mailto:${ownerEmail}`}>{ownerEmail}</a>
          <a href={`tel:${ownerPhone}`}>{ownerPhone}</a>
          <a href="https://github.com/M0ze/PearlBoda" target="_blank" rel="noreferrer">GitHub</a>
        </span>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}
