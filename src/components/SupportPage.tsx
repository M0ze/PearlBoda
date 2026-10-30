import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bike,
  HelpCircle,
  LifeBuoy,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import type { ContactInfo } from '../lib/types';

interface SupportPageProps {
  whatsappNumber: string;
}

export function SupportPage({ whatsappNumber }: SupportPageProps) {
  const [contact, setContact] = useState<ContactInfo | null>(null);

  useEffect(() => {
    api.contactInfo().then(setContact).catch(() => {});
  }, []);

  return (
    <div className="section-shell" style={{ paddingTop: '6rem', paddingBottom: '5rem' }}>
      <header style={{ textAlign: 'center', maxWidth: '640px', margin: '0 auto 3rem auto' }}>
        <div className="eyebrow" style={{ justifyContent: 'center', marginBottom: '0.4rem' }}>
          <span className="pulse-dot" /> Uganda Passenger & Rider Support
        </div>
        <h1 style={{ fontSize: 'clamp(2.2rem, 5vw, 3.4rem)', fontWeight: 800, letterSpacing: '-0.04em' }}>
          We’ve got your back on <span className="gradient-text">every stage</span>
        </h1>
        <p style={{ color: 'var(--muted)', marginTop: '0.8rem', fontSize: '1rem', lineHeight: 1.6 }}>
          Whether you need emergency help, lost an item on a boda in Hoima, need dispute resolution at a Kampala stage, or have questions in Fort Portal, we are here 24/7.
        </p>
      </header>

      {/* Emergency Alert Card */}
      <div
        style={{
          background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.15), rgba(244, 63, 94, 0.08))',
          border: '1px solid rgba(239, 68, 68, 0.4)',
          borderRadius: '20px',
          padding: '1.6rem',
          marginBottom: '2.5rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1.2rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div
            style={{
              width: '46px',
              height: '46px',
              borderRadius: '50%',
              background: 'rgba(239, 68, 68, 0.25)',
              color: '#f87171',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <AlertTriangle size={24} />
          </div>
          <div>
            <h3 style={{ fontSize: '1.15rem', fontWeight: 800, margin: 0, color: '#fee2e2' }}>
              Uganda Emergency Toll-Free Services
            </h3>
            <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: '#fca5a5' }}>
              For traffic accidents, immediate danger, or serious incidents, call Uganda Police & Emergency directly:
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.8rem' }}>
          <a href="tel:999" className="button button-danger" style={{ fontWeight: 800 }}>
            <Phone size={16} /> Call 999
          </a>
          <a href="tel:112" className="button button-ghost" style={{ borderColor: 'rgba(239,68,68,0.4)', color: '#fee2e2' }}>
            <Phone size={16} /> Call 112 (Mobile)
          </a>
        </div>
      </div>

      {/* Contact Channels Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.5rem', marginBottom: '3.5rem' }}>
        {/* WhatsApp Channel */}
        <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px', padding: '1.8rem' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: 'rgba(34, 197, 94, 0.15)', color: '#4ade80', display: 'grid', placeItems: 'center', marginBottom: '1rem' }}>
            <MessageCircle size={22} />
          </div>
          <h3 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 0.5rem 0' }}>Instant WhatsApp Support</h3>
          <p style={{ color: 'var(--muted)', fontSize: '0.85rem', lineHeight: 1.6, marginBottom: '1.2rem' }}>
            Chat with the PearlBoda dispatch and safety team for lost items, stage complaints, or fare inquiries.
          </p>
          <a
            href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent('Hi PearlBoda Support, I need assistance with a ride.')}`}
            target="_blank"
            rel="noreferrer"
            className="button button-primary button-small"
          >
            Chat on WhatsApp <ArrowRight size={15} />
          </a>
        </div>

        {/* Direct Phone Support */}
        <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px', padding: '1.8rem' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: 'rgba(124, 58, 237, 0.15)', color: '#c4b5fd', display: 'grid', placeItems: 'center', marginBottom: '1rem' }}>
            <Phone size={22} />
          </div>
          <h3 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 0.5rem 0' }}>Telephone Dispatch</h3>
          <p style={{ color: 'var(--muted)', fontSize: '0.85rem', lineHeight: 1.6, marginBottom: '1.2rem' }}>
            Speak directly with our operations team in Uganda. Available Monday to Sunday.
          </p>
          <a href="tel:+256764625700" className="button button-ghost button-small">
            <Phone size={15} /> +256 764 625 700
          </a>
        </div>

        {/* Email & Stage Office */}
        <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px', padding: '1.8rem' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: 'rgba(6, 182, 212, 0.15)', color: '#67e8f9', display: 'grid', placeItems: 'center', marginBottom: '1rem' }}>
            <Mail size={22} />
          </div>
          <h3 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 0.5rem 0' }}>Email & SACCO Stage Inquiries</h3>
          <p style={{ color: 'var(--muted)', fontSize: '0.85rem', lineHeight: 1.6, marginBottom: '1.2rem' }}>
            For SACCO stage onboarding, boda association partnerships, and press inquiries.
          </p>
          <a href="mailto:mugaggamozes@gmail.com" className="button button-ghost button-small">
            <Mail size={15} /> mugaggamozes@gmail.com
          </a>
        </div>
      </div>

      {/* Frequently Asked Questions */}
      <section style={{ maxWidth: '800px', margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <span className="eyebrow" style={{ justifyContent: 'center' }}>Knowledge Base</span>
          <h2 style={{ fontSize: '2rem', fontWeight: 800, marginTop: '0.4rem' }}>Frequently Asked Questions</h2>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {[
            {
              q: 'How does PearlBoda charge 0% commission?',
              a: 'PearlBoda was created as open infrastructure for Ugandan transportation. We do not extract 15-20% cuts from riders like foreign venture-backed apps. Passengers pay riders directly in cash or Airtel Money / MTN MoMo, and riders keep every single shilling.',
            },
            {
              q: 'Which cities are currently active?',
              a: 'We are live in Kampala (including Central, Nakasero, Kololo, Kabalagala, Wandegeya, Bugolobi), Hoima (Oil City, Boma, Main Market, Kiryatete), and Fort Portal (Tourism City, Posta, Mpanga, Tooro Palace).',
            },
            {
              q: 'How do I know my rider is verified?',
              a: 'Every registered rider has their motorbike plate number, stage name, and mobile number on record. On the booking screen and live tracker, you can verify their name, rating, and vehicle plate before getting onto the boda.',
            },
            {
              q: 'What if I forget an item on a boda?',
              a: 'All rides have an assigned rider phone number and receipt history. If you lose an item, check your Customer Dashboard or call/WhatsApp our support line with your Ride ID.',
            },
          ].map((item) => (
            <div
              key={item.q}
              style={{
                background: '#111018',
                border: '1px solid rgba(255,255,255,0.06)',
                borderRadius: '16px',
                padding: '1.4rem',
              }}
            >
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: '0 0 0.5rem 0', color: '#f8f8fa' }}>
                {item.q}
              </h3>
              <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.85rem', lineHeight: 1.6 }}>
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
