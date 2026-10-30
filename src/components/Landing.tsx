import {
  ArrowRight,
  Bike,
  ChevronDown,
  MapPin,
  Navigation,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookingForm } from './BookingForm';
import type { City, CreatedRide } from '../lib/types';

/**
 * Reveal-on-scroll: sections normally start at opacity 0 and fade in as they
 * enter the viewport on desktop. If the IntersectionObserver API is missing
 * (very old browsers or a non-browser environment) the effect is a no-op and
 * the sections simply render fully visible.
 */
function useRevealOnScroll() {
  useEffect(() => {
    const revealElements = document.querySelectorAll<HTMLElement>('[class*="reveal"]');
    if (typeof IntersectionObserver === 'undefined') {
      revealElements.forEach((el) => el.classList.add('is-visible'));
      return () => undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -24px 0px', threshold: 0.08 }
    );
    revealElements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);
}

interface LandingProps {
  cities: City[];
  city: string;
  onCityChange: (city: string) => void;
  onCreated: (created: CreatedRide) => void;
  whatsappNumber: string;
}

export function Landing({ cities, city, onCityChange, onCreated, whatsappNumber }: LandingProps) {
  const [finePointer, setFinePointer] = useState(false);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  useRevealOnScroll();

  useEffect(() => {
    const query = window.matchMedia('(pointer: fine)');
    const update = () => setFinePointer(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!finePointer) return undefined;
    const onMouse = (event: MouseEvent) => {
      setTilt({
        x: (event.clientX / window.innerWidth - 0.5) * 12,
        y: (event.clientY / window.innerHeight - 0.5) * 7,
      });
    };
    window.addEventListener('mousemove', onMouse, { passive: true });
    return () => window.removeEventListener('mousemove', onMouse);
  }, [finePointer]);

  return (
    <>
      <section className="hero section-shell">
        <div className="hero-grid">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> Uganda moves with us</div>
            <h1>Move different.<br /><span className="gradient-text">Move PearlBoda.</span></h1>
            <p className="hero-lede">
              Request a boda in Kampala, Hoima or Fort Portal. Riders keep every shilling of
              the fare — PearlBoda takes no commission.
            </p>
            <div className="hero-actions">
              <Link to="/book" className="button button-primary">Find a Boda <ArrowRight size={18} /></Link>
              <a href="#how-it-works" className="button button-ghost">See how it works <ChevronDown size={17} /></a>
            </div>
            <div className="trust-row">
              <span className="live-pill"><span className="pulse-dot" /> Pilot in 3 cities</span>
              <span className="trust-divider" />
              <span><strong>0%</strong> rider commission</span>
              <span className="trust-divider" />
              <span>MIT licensed</span>
            </div>
          </div>

          <div className="hero-visual" aria-hidden="true">
            <div className="orb orb-one" /><div className="orb orb-two" />
            <div
              className="bike-scene"
              style={{ '--tilt-x': `${tilt.x}px`, '--tilt-y': `${tilt.y}px` } as CSSProperties}
            >
              <div className="speed-line line-one" /><div className="speed-line line-two" /><div className="speed-line line-three" />
              <div className="bike-glow" />
              <div className="wheel wheel-back"><i /><i /><i /><i /></div>
              <div className="wheel wheel-front"><i /><i /><i /><i /></div>
              <div className="bike-frame" /><div className="bike-tank" /><div className="bike-seat" />
              <div className="bike-fork" /><div className="bike-handle" /><div className="bike-light" />
              <div className="rider-head" /><div className="rider-body" /><div className="rider-arm" /><div className="rider-leg leg-one" /><div className="rider-leg leg-two" />
            </div>
            <div className="visual-label"><span className="pulse-dot" /> Piloting in Kampala <span>•</span> Hoima <span>•</span> Fort Portal</div>
          </div>
        </div>
        <div className="hero-bottom"><span>01 — 03</span><div className="hero-line"><i /></div><span>Scroll to explore <ArrowRight size={14} /></span></div>
      </section>

      <section id="why-us" className="section-shell section">
        <div className="section-heading reveal">
          <div>
            <span className="eyebrow">The PearlBoda difference</span>
            <h2>More than a ride.<br /><span className="muted">It’s your shortcut to life.</span></h2>
          </div>
          <p>Built around how Uganda actually moves: quick, social, and always one turn ahead.</p>
        </div>
        <div className="feature-grid">
          {[
            {
              icon: Wallet,
              color: 'violet',
              title: 'Keep the whole fare',
              text: 'No commission, no sign-up fee. The price you agree with your passenger is the price you keep.',
            },
            {
              icon: ShieldCheck,
              color: 'cyan',
              title: 'Numbers stay private',
              text: 'A rider only sees your number after accepting. You only see theirs once they are assigned to you.',
            },
            {
              icon: Sparkles,
              color: 'pink',
              title: 'Built in the open',
              text: 'MIT-licensed source. Any stage, SACCO or city can run its own PearlBoda and keep it accountable.',
            },
          ].map(({ icon: Icon, color, title, text }, index) => (
            <article className={`feature-card reveal ${color}`} style={{ transitionDelay: `${index * 100}ms` }} key={title}>
              <div className="feature-icon"><Icon size={23} /></div>
              <span className="feature-number">0{index + 1}</span>
              <h3>{title}</h3>
              <p>{text}</p>
              <a href="#book" aria-label={`Book a ride: ${title}`}><ArrowRight size={18} /></a>
            </article>
          ))}
        </div>
      </section>

      <section id="how-it-works" className="section-shell section process-section">
        <div className="section-heading centered reveal">
          <span className="eyebrow">No overthinking</span>
          <h2>From <span className="gradient-text">“where are you?”</span><br />to “we’re here.”</h2>
        </div>
        <div className="steps-grid">
          {[
            { n: '01', icon: MapPin, title: 'Say where you are', text: 'Pick your city, add a landmark your rider will recognise, and your destination.' },
            { n: '02', icon: Navigation, title: 'A rider accepts', text: 'Your request reaches riders in that city instantly. You see their name and number.' },
            { n: '03', icon: Bike, title: 'Track and ride', text: 'Follow their live location, call if you need to, and pay them directly.' },
          ].map(({ n, icon: Icon, title, text }, index) => (
            <div className="step reveal" style={{ transitionDelay: `${index * 130}ms` }} key={n}>
              <div className="step-top"><span>{n}</span><Icon size={20} /></div>
              <h3>{title}</h3>
              <p>{text}</p>
              {index < 2 && <div className="step-connector" />}
            </div>
          ))}
        </div>
      </section>

      <section id="cities" className="section-shell section cities-section">
        <div className="cities-copy reveal">
          <span className="eyebrow">Where we roll</span>
          <h2>Pilot cities.<br /><span className="gradient-text">Growing deliberately.</span></h2>
          <p>
            We open a city when there are enough riders to answer requests. Kampala, Hoima and
            Fort Portal are live for the pilot.
          </p>
          <Link to="/book" className="text-link">Find a Boda in {city} <ArrowRight size={17} /></Link>
        </div>
        <div className="city-map reveal">
          <div className="map-grid" />
          <div className="route route-a" />
          <div className="route route-b" />
          {cities.map((item, i) => (
            <button
              type="button"
              className={`city-pin pin-${i}`}
              key={item.name}
              aria-pressed={city === item.name}
              onClick={() => onCityChange(item.name)}
            >
              <span className="pin-pulse" />
              <MapPin size={20} fill="currentColor" />
              <strong>{item.name}</strong>
            </button>
          ))}
          <div className="map-status"><span className="pulse-dot" /> {city} pilot <strong>●</strong></div>
          <p className="map-caption">Illustrative map, not live GPS</p>
        </div>
      </section>

      <section id="book" className="book-section section-shell">
        <div className="book-copy">
          <span className="eyebrow">Your next move</span>
          <h2>Ready when<br /><span className="gradient-text">you are.</span></h2>
          <p>Book in under a minute. No small print: you agree the fare with your rider and pay them directly.</p>
          <ul className="book-points">
            <li><ShieldCheck size={16} /> Riders keep 100% of the fare</li>
            <li><MapPin size={16} /> Landmark pickup — no GPS pin needed</li>
            <li><Bike size={16} /> A rider only sees your number when they accept</li>
          </ul>
        </div>
        <BookingForm
          cities={cities}
          city={city}
          onCityChange={onCityChange}
          onCreated={onCreated}
          whatsappNumber={whatsappNumber}
        />
      </section>
    </>
  );
}
