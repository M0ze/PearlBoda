import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Bike, Download, Menu, Moon, Sun, X } from 'lucide-react';
import { api } from './lib/api';
import type { City, CreatedRide } from './lib/types';
import { Landing } from './components/Landing';
import { RideTracker } from './components/RideTracker';
import { RiderBoard } from './components/RiderBoard';
import './App.css';

const ownerEmail = 'mugaggamozes@gmail.com';
const ownerPhone = '+256764625700';
const whatsappNumber = ownerPhone.replace(/\D/g, '');

const FALLBACK_CITIES: City[] = [
  { name: 'Kampala', lat: 0.3476, lng: 32.5825 },
  { name: 'Hoima', lat: 1.4356, lng: 31.3524 },
  { name: 'Fort Portal', lat: 0.654, lng: 30.2749 },
];

type Route =
  | { name: 'home' }
  | { name: 'rider' }
  | { name: 'ride'; token: string };

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function parseRoute(): Route {
  const raw = window.location.hash.replace(/^#/, '');
  if (raw.startsWith('/ride/')) {
    const token = decodeURIComponent(raw.slice('/ride/'.length));
    if (token) return { name: 'ride', token };
  }
  if (raw === '/rider' || raw.startsWith('/rider')) return { name: 'rider' };
  return { name: 'home' };
}

function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute());
  const [cities, setCities] = useState<City[]>(FALLBACK_CITIES);
  const [city, setCity] = useState('Kampala');
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('pearlboda-theme') !== 'light';
    } catch {
      return true;
    }
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);

  const routeKey = route.name === 'ride' ? `ride:${route.token}` : route.name;

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseRoute());
      setMenuOpen(false);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    document.title = 'PearlBoda — Move different';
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
    if (route.name !== 'home') window.scrollTo({ top: 0, behavior: 'auto' });
  }, [routeKey, route.name]);

  useEffect(() => {
    if (route.name !== 'home') return undefined;

    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const scrollable = document.documentElement.scrollHeight - window.innerHeight;
        setScrollProgress(Math.min(1, window.scrollY / Math.max(1, scrollable)));
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);

    const observer = new IntersectionObserver(
      (entries) => entries.forEach((entry) => {
        if (entry.isIntersecting) entry.target.classList.add('is-visible');
      }),
      { threshold: 0.14 },
    );
    document.querySelectorAll('.reveal').forEach((element) => observer.observe(element));

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKeyDown);
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [route.name]);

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

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  };

  const goHome = useCallback(() => {
    window.location.hash = '#/';
  }, []);

  const handleCreated = (created: CreatedRide) => {
    window.location.hash = `#/ride/${created.trackingToken}`;
  };

  return (
    <div className={dark ? 'app' : 'app light-mode'}>
      <a className="skip-link" href="#main">Skip to content</a>
      {route.name === 'home' && (
        <div className="scroll-progress" style={{ transform: `scaleX(${scrollProgress})` }} />
      )}

      <header className={`site-nav ${scrollProgress > 0.03 && route.name === 'home' ? 'is-scrolled' : ''}`}>
        <a href="#/" className="brand" aria-label="PearlBoda home">
          <span className="brand-mark"><Bike size={19} /></span>
          <span>Pearl<span className="brand-accent">Boda</span></span>
        </a>

        {route.name === 'home' && (
          <nav className={menuOpen ? 'nav-links open' : 'nav-links'} id="primary-navigation" aria-label="Main navigation">
            <a href="#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a>
            <a href="#why-us" onClick={() => setMenuOpen(false)}>Why PearlBoda</a>
            <a href="#cities" onClick={() => setMenuOpen(false)}>Cities</a>
            <a href="#/rider" onClick={() => setMenuOpen(false)}>Rider sign in</a>
          </nav>
        )}

        <div className="nav-actions">
          {installEvent && (
            <button type="button" className="icon-button" aria-label="Install PearlBoda" onClick={() => void install()}>
              <Download size={18} />
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setDark(!dark)}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          {route.name === 'home' ? (
            <a className="button button-primary button-small desktop-cta" href="#book">
              Book a ride <ArrowRight size={16} />
            </a>
          ) : (
            <a className="button button-ghost button-small" href="#/">Book a ride</a>
          )}
          {route.name === 'home' && (
            <button
              type="button"
              className={`menu-button ${menuOpen ? 'active' : ''}`}
              aria-label="Toggle menu"
              aria-expanded={menuOpen}
              aria-controls="primary-navigation"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? <X /> : <Menu />}
            </button>
          )}
        </div>
      </header>

      <main id="main">
        {route.name === 'home' && (
          <Landing
            cities={cities}
            city={city}
            onCityChange={setCity}
            onCreated={handleCreated}
            whatsappNumber={whatsappNumber}
          />
        )}
        {route.name === 'rider' && (
          <RiderBoard cities={cities} whatsappNumber={whatsappNumber} />
        )}
        {route.name === 'ride' && (
          <RideTracker token={route.token} whatsappNumber={whatsappNumber} onBookAnother={goHome} />
        )}
      </main>

      <footer className="footer section-shell">
        <a href="#/" className="brand">
          <span className="brand-mark"><Bike size={19} /></span>
          <span>Pearl<span className="brand-accent">Boda</span></span>
        </a>
        <span>Made for the way Uganda moves.</span>
        <span className="footer-contact">
          <a href={`mailto:${ownerEmail}`}>{ownerEmail}</a>
          <a href={`tel:${ownerPhone}`}>{ownerPhone}</a>
          <a href="https://github.com/M0ze/PearlBoda" target="_blank" rel="noreferrer">GitHub</a>
        </span>
        <span>© 2026 PearlBoda · MIT</span>
      </footer>
    </div>
  );
}

export default App;
