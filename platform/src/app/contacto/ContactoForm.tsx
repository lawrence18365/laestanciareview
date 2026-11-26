'use client';

import Script from 'next/script';
import { useEffect, useRef, useState } from 'react';
import GooglePlaceSearch, {
  type PlaceSelection,
} from '@/components/GooglePlaceSearch';
import { track } from '@/lib/analytics-client';
import { orderOffer } from '@/lib/order-offer';
import type { LocationsBand, TeamMode } from '@/lib/onboarding-profile';

const PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID ?? '1578821303344121';

export type Form = {
  businessName: string;
  googlePlaceId: string;
  contactName: string;
  email: string;
  phone: string;
  city: string;
  locationsBand: '' | LocationsBand;
  teamMode: '' | TeamMode;
};

const EMPTY: Form = {
  businessName: '',
  googlePlaceId: '',
  contactName: '',
  email: '',
  phone: '',
  city: '',
  locationsBand: '',
  teamMode: '',
};

/**
 * Picking a Google listing fills the business name and city when available.
 */
export function applyPlaceSelection(f: Form, place: PlaceSelection): Form {
  return {
    ...f,
    businessName: place.name || f.businessName,
    googlePlaceId: place.placeId,
    city: place.address.city || f.city,
  };
}

/** The first field on the page: the Google business search. */
export const FIRST_FIELD_ID = 'businessName';
const FIELD_FOCUSED_KEY = 'rt_signup_field_focused';

/**
 * `signup_field_focused` fires for the first field only, once per browser
 * session. The storage flag keeps a reload or a second visit from counting the
 * same visitor twice; when storage is blocked the caller's per-mount ref is the
 * only cap. Returns whether the event was emitted.
 */
export function trackFirstFieldFocus(
  targetId: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
  emit: () => void,
): boolean {
  if (targetId !== FIRST_FIELD_ID) return false;
  try {
    if (storage?.getItem(FIELD_FOCUSED_KEY)) return false;
    storage?.setItem(FIELD_FOCUSED_KEY, '1');
  } catch {
    // Storage blocked: still emit once; the component's ref caps the mount.
  }
  emit();
  return true;
}

function readMarketingPayload() {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const get = (name: string) => params.get(name)?.trim() || undefined;
  params.delete('pilot');
  params.set('offer', 'paid_checkout');
  const landingPath = `${window.location.pathname}?${params}`;

  return {
    source: get('source_page') || get('source') || 'app_contacto',
    landingPath,
    utmSource: get('utm_source'),
    utmMedium: get('utm_medium'),
    utmCampaign: get('utm_campaign'),
    utmTerm: get('utm_term'),
    utmContent: get('utm_content'),
    offer: 'paid_checkout',
    source_cluster: get('source_cluster'),
    cta_context: get('cta_context'),
    language: get('language') === 'en' ? 'en' : 'es',
    referrer: document.referrer || undefined,
    landing_url: `${window.location.origin}${landingPath}`,
  };
}

/** Google's free Business Profile signup, for owners who are not on Maps yet. */
export const GOOGLE_PROFILE_CREATE_URL = 'https://business.google.com/create';

/**
 * RateTap only works for a business on Google Maps. A submit without a Google
 * pick stops once on the Maps step; "continuar" lets a real listing the search
 * missed through (the founder alert flags it as "sin Place ID").
 */
export function needsMapsGate(form: Pick<Form, 'googlePlaceId'>, confirmedOnMaps: boolean): boolean {
  return !form.googlePlaceId && !confirmedOnMaps;
}

export default function ContactoForm({ language = 'es' }: { language?: 'es' | 'en' }) {
  const en = language === 'en';
  const offer = orderOffer[language];
  const [form, setForm] = useState<Form>(EMPTY);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mapsGate, setMapsGate] = useState(false);
  const confirmedOnMapsRef = useRef(false);
  // Funnel instrumentation: each of these fires at most once per mount, so a
  // re-render or a second focus never inflates the step counts.
  const formStartedRef = useRef(false);
  const fieldFocusedRef = useRef(false);
  const placeSelectedRef = useRef(false);
  // The city field only appears when Google did not give us one (place without
  // a locality, or a name typed by hand). Otherwise the pick fills it.
  const [cityRevealed, setCityRevealed] = useState(false);
  const shapeSelectedRef = useRef(false);

  // Step 1 of the funnel: the form page was viewed. Only booleans and the UTM
  // keys are recorded — never anything the visitor typed.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const get = (name: string) => params.get(name)?.trim() || undefined;
    const properties: Record<string, unknown> = { offer: 'paid_checkout' };
    const utmSource = get('utm_source');
    const utmMedium = get('utm_medium');
    const utmCampaign = get('utm_campaign');
    const utmContent = get('utm_content');
    if (utmSource) properties.utm_source = utmSource;
    if (utmMedium) properties.utm_medium = utmMedium;
    if (utmCampaign) properties.utm_campaign = utmCampaign;
    if (utmContent) properties.utm_content = utmContent;
    track('signup_page_view', properties);
  }, []);

  function markFormStarted() {
    if (formStartedRef.current) return;
    formStartedRef.current = true;
    track('signup_form_started');
  }

  // Capture-phase focus on the form: the first-field event for the start rate,
  // and the manual-city fallback when the visitor moves on without a pick.
  function handleFormFocus(e: React.FocusEvent<HTMLFormElement>) {
    markFormStarted();
    const el = e.target as HTMLElement;
    if (!fieldFocusedRef.current && el.id === FIRST_FIELD_ID) {
      fieldFocusedRef.current = true;
      let storage: Storage | null = null;
      try {
        storage = window.sessionStorage;
      } catch {
        storage = null;
      }
      trackFirstFieldFocus(el.id, storage, () =>
        track('signup_field_focused', { field: 'place_search' }),
      );
    }
    // Only inputs: a tap on a result button must not shift the layout.
    if (el.tagName === 'INPUT' && el.id !== FIRST_FIELD_ID && !form.city.trim()) {
      setCityRevealed(true);
    }
  }

  function update<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  // The two tap questions. The funnel event fires once, when both are answered,
  // and carries only the two enum values (never anything typed).
  function pickShape(key: 'locationsBand' | 'teamMode', value: string) {
    const next = { ...form, [key]: value } as Form;
    setForm(next);
    if (next.locationsBand && next.teamMode && !shapeSelectedRef.current) {
      shapeSelectedRef.current = true;
      track('signup_shape_selected', {
        locations_band: next.locationsBand,
        team_mode: next.teamMode,
      });
    }
  }

  // Picking the restaurant from Google is what captures its Place ID — the same
  // widget the dashboard uses (see components/GooglePlaceSearch.tsx). The city
  // from Google fills the city field when available.
  function handlePlaceSelected(place: PlaceSelection) {
    if (!placeSelectedRef.current) {
      placeSelectedRef.current = true;
      track('signup_place_selected', { has_place_id: Boolean(place.placeId) });
    }
    if (!place.address.city) setCityRevealed(true);
    if (place.placeId) setMapsGate(false);
    setForm((f) => applyPlaceSelection(f, place));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || submitted) return;
    setError('');
    if (needsMapsGate(form, confirmedOnMapsRef.current)) {
      if (!mapsGate) track('signup_maps_gate', { choice: 'shown' });
      setMapsGate(true);
      return;
    }
    if (!form.city.trim()) {
      setCityRevealed(true);
      setError(en ? 'Enter your city.' : 'Escribe tu ciudad.');
      return;
    }
    setLoading(true);
    track('signup_submit', { has_place_id: Boolean(form.googlePlaceId) });

    const submitError = en
      ? 'We could not send your request. Please try again.'
      : 'No pudimos enviar tu solicitud. Intenta de nuevo.';
    try {
      const res = await fetch('/api/leads/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: form.businessName,
          name: form.contactName,
          email: form.email,
          phone: form.phone,
          city: form.city,
          ...readMarketingPayload(),
          metadata: {
            google_place_id: form.googlePlaceId || undefined,
            locations_band: form.locationsBand,
            team_mode: form.teamMode,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        track('signup_submit_failed', { status: res.status });
        setError(submitError);
        return;
      }
      setSubmitted(true);
    } catch {
      track('signup_submit_failed', { status: null, network: true });
      setError(submitError);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {/* Meta Pixel */}
      <Script id="meta-pixel" strategy="afterInteractive">{`
        !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
        n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
        n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
        t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
        document,'script','https://connect.facebook.net/en_US/fbevents.js');
        if(location.hostname.endsWith('ratetapmx.com'))fbq('init', '${PIXEL_ID}'); fbq('track', 'PageView');
      `}</Script>

      {/* Google Places — injected by GooglePlaceSearch, which owns the key. */}

      <div style={{
        minHeight: '100vh',
        background: 'var(--bg-base, #f5f0eb)',
        padding: '1rem 1rem 2rem',
        fontFamily: 'var(--font-sans, -apple-system, BlinkMacSystemFont, sans-serif)',
      }}>
        <div lang={language} style={{ maxWidth: 640, margin: '0 auto' }}>
          {/* Header: kept short so the first form field is on screen on a phone. */}
          <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
            <img
              src="/logos/ratetap_logo_transparent_background.png"
              alt="RateTap"
              style={{ height: 36, display: 'block', margin: '0 auto 0.75rem' }}
            />
            <h1 style={{
              fontSize: '1.5rem',
              lineHeight: 1.15,
              fontWeight: 800,
              color: 'var(--text-main, #1c1917)',
              letterSpacing: '-0.02em',
              margin: '0 0 0.4rem',
            }}>
              {offer.title}
            </h1>
            <p style={{ color: 'var(--text-muted, #57534e)', fontSize: '0.95rem', margin: 0 }}>
              {offer.price}
            </p>
          </div>

          {submitted && (
            <p role="status">{en ? 'Request sent. We’ll contact you about payment.' : 'Solicitud enviada. Te contactaremos para coordinar el pago.'}</p>
          )}
          <form
            hidden={submitted}
            onSubmit={handleSubmit}
            onFocusCapture={handleFormFocus}
            onInputCapture={markFormStarted}
            style={{
              background: 'var(--panel-bg, #ffffff)',
              border: '1px solid var(--border-dark, #1c1917)',
              padding: '1.25rem 1.25rem 1.5rem',
              boxShadow: '8px 8px 0px rgba(0,0,0,0.06)',
            }}
          >
            <Field label={en ? 'Find your business on Google' : 'Busca tu negocio en Google'}>
              <GooglePlaceSearch
                value={form.businessName}
                onChange={(v) => update('businessName', v)}
                onSelect={handlePlaceSelected}
                inputId={FIRST_FIELD_ID}
                city={form.city}
                language={language}
                required
                placeholder={en ? 'Your business name' : 'Nombre de tu negocio'}
                style={inputStyle}
              />
              {form.googlePlaceId && (
                <small style={{ fontSize: '0.7rem', color: '#16a34a', marginTop: 4, display: 'block' }}>
                  {en ? '✓ Location verified on Google' : '✓ Ubicación verificada en Google'}
                </small>
              )}
            </Field>
            {cityRevealed && (
              <Field label={en ? 'City' : 'Ciudad'}>
                <input
                  required
                  autoComplete="address-level2"
                  value={form.city}
                  onChange={(e) => update('city', e.target.value)}
                  placeholder={en ? 'City' : 'Ciudad'}
                  style={inputStyle}
                />
              </Field>
            )}
            <ChoiceGroup
              legend={en ? 'How many locations do you have?' : '¿Cuántas sucursales tienes?'}
              name="locationsBand"
              value={form.locationsBand}
              options={LOCATION_OPTIONS[language]}
              onChange={(v) => pickShape('locationsBand', v)}
            />
            <ChoiceGroup
              legend={en ? 'Who serves your guests?' : '¿Quién atiende a tus clientes?'}
              name="teamMode"
              value={form.teamMode}
              options={TEAM_OPTIONS[language]}
              onChange={(v) => pickShape('teamMode', v)}
            />

            <Field label={en ? 'Your name' : 'Nombre'}>
              <input
                required
                autoComplete="name"
                value={form.contactName}
                onChange={(e) => update('contactName', e.target.value)}
                placeholder={en ? 'First and last name' : 'Nombre y apellido'}
                style={inputStyle}
              />
            </Field>
            <Field label="WhatsApp">
              <input
                required
                type="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={(e) => update('phone', e.target.value)}
                placeholder="+52 55 1234 5678"
                style={inputStyle}
              />
            </Field>
            <Field label="Email">
              <input
                required
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={(e) => update('email', e.target.value)}
                placeholder={en ? 'you@email.com' : 'tu@email.com'}
                style={inputStyle}
              />
            </Field>
            {mapsGate && (
              <div role="alert" style={{
                padding: '0.9rem',
                marginTop: '1rem',
                border: '1px solid var(--border-dark, #1c1917)',
                background: '#fef3c7',
                color: 'var(--text-main, #1c1917)',
              }}>
                <p style={{ margin: '0 0 0.25rem', fontWeight: 800 }}>{en ? 'Your business needs to be on Google Maps.' : 'Necesitas estar en Google Maps.'}</p>
                <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem' }}>{en ? 'Choose it from the list above.' : 'Elígelo de la lista de arriba.'}</p>
                <a
                  href={GOOGLE_PROFILE_CREATE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => track('signup_maps_gate', { choice: 'create_profile' })}
                  style={{ display: 'block', minHeight: 44, padding: '0.7rem', textAlign: 'center', background: 'var(--text-main, #1c1917)', color: '#fff', fontWeight: 700, textDecoration: 'none', boxSizing: 'border-box' }}
                >
                  {en ? 'Create my free Google profile' : 'Crear mi perfil gratis'}
                </a>
                <button
                  type="button"
                  onClick={(e) => {
                    track('signup_maps_gate', { choice: 'continue' });
                    confirmedOnMapsRef.current = true;
                    setMapsGate(false);
                    e.currentTarget.form?.requestSubmit();
                  }}
                  style={{ display: 'block', width: '100%', minHeight: 44, marginTop: '0.5rem', padding: '0.7rem', background: 'transparent', border: '1px solid var(--border-dark, #1c1917)', color: 'inherit', font: 'inherit', fontWeight: 600, cursor: 'pointer' }}
                >
                  {en ? 'Continue with my Google listing' : 'Ya estoy en Google, continuar'}
                </button>
              </div>
            )}

            {error && (
              <div style={{
                padding: '0.6rem 0.75rem',
                marginTop: '1rem',
                border: '1px solid #b91c1c',
                background: '#fee2e2',
                color: '#b91c1c',
                fontSize: '0.85rem',
                fontWeight: 500,
              }}>
                {error}
              </div>
            )}

            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #57534e)', lineHeight: 1.5 }}>
              {offer.refund}
            </p>
            <button
              type="submit"
              hidden={mapsGate}
              disabled={loading}
              style={{
                width: '100%',
                padding: '0.9rem',
                border: 'none',
                borderRadius: 0,
                background: 'var(--text-main, #1c1917)',
                color: 'var(--panel-bg, #ffffff)',
                fontWeight: 700,
                fontSize: '0.85rem',
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.6 : 1,
                marginTop: '1.5rem',
              }}
            >
              {loading
                ? (en ? 'Sending…' : 'Enviando…')
                : (en ? 'Send order request' : 'Solicitar pedido')}
            </button>

            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted, #57534e)', textAlign: 'center', marginTop: '1rem', lineHeight: 1.5 }}>
              {en ? 'You accept our ' : 'Aceptas la '}
              <a href="/privacy" style={{ color: '#1c1917', fontWeight: 700 }}>{en ? 'Privacy Policy' : 'Política de Privacidad'}</a>
              {en ? ', our ' : ', los '}
              <a href="/terms" style={{ color: '#1c1917', fontWeight: 700 }}>{en ? 'Terms' : 'Términos'}</a>
              {en ? ' and our ' : ' y las '}
              <a href="/cookies" style={{ color: '#1c1917', fontWeight: 700 }}>{en ? 'Cookie Policy' : 'Cookies'}</a>.
            </p>
          </form>

          <ProofBlock en={en} />
        </div>
      </div>
    </>
  );
}

/**
 * Proof + how-it-works. Cold Meta traffic reads the form first; this block sits
 * below it so the form is the first thing on screen and the evidence is one
 * scroll away.
 */
function ProofBlock({ en }: { en: boolean }) {
  return (
        <div style={{
          background: 'var(--panel-bg, #ffffff)',
          border: '1px solid var(--border-dark, #1c1917)',
          padding: '1.25rem',
          boxShadow: '8px 8px 0px rgba(0,0,0,0.06)',
          marginTop: '1.5rem',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '1rem' }}>
            <img
              src="/contacto/guest-choice-mobile.webp"
              alt={en ? 'Guests can rate and choose Google or a private note' : 'El cliente califica y elige Google o un comentario privado'}
              width={96}
              height={208}
              style={{
                width: 96,
                height: 208,
                flexShrink: 0,
                display: 'block',
                borderRadius: 12,
                border: '1px solid var(--border-dark, #1c1917)',
                objectFit: 'cover',
                objectPosition: 'top',
              }}
            />
            <div style={{ minWidth: 0 }}>
              <div style={{
                fontSize: '1.6rem',
                fontWeight: 800,
                letterSpacing: '-0.02em',
                lineHeight: 1.15,
                color: 'var(--text-main, #1c1917)',
              }}>
                {'< 1 → 3–8'}
              </div>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #57534e)', margin: '0.4rem 0 0', lineHeight: 1.4 }}>
                {en ? 'new Google reviews per restaurant per day.' : 'reseñas nuevas en Google al día, por restaurante.'}
              </p>
              <p style={{ fontSize: '0.72rem', color: 'var(--text-dim, #a8a29e)', margin: '0.5rem 0 0', lineHeight: 1.4 }}>
                {en ? 'Before and after across 11 restaurants.' : '11 restaurantes reales.'}{' '}
                <a
                  href="https://ratetapmx.com/methodology#velocity"
                  target="_blank"
                  rel="noopener"
                  style={{ color: 'var(--text-muted, #57534e)', fontWeight: 700, textDecoration: 'underline' }}
                >
                  {en ? 'How we measured it' : 'Cómo medimos'}
                </a>
              </p>
            </div>
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr',
            gap: '0.5rem',
            marginTop: '1.25rem',
          }}>
            {[
              { n: '1', label: en ? 'Your guest scans your QR' : 'Tu cliente escanea tu QR' },
              { n: '2', label: en ? 'Rates in 2 taps' : 'Califica en 2 toques' },
              { n: '3', label: en ? 'Chooses Google or a private note' : 'Elige Google o nota privada' },
            ].map((step) => (
              <div key={step.n} style={{ textAlign: 'center' }}>
                <div style={{
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  background: 'var(--text-main, #1c1917)',
                  color: 'var(--panel-bg, #ffffff)',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 0.4rem',
                }}>
                  {step.n}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted, #57534e)', lineHeight: 1.35 }}>
                  {step.label}
                </div>
              </div>
            ))}
          </div>
        </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: '1rem' }}>
      <label style={{
        display: 'block',
        fontSize: '0.65rem',
        fontWeight: 700,
        letterSpacing: '0.1em',
        textTransform: 'uppercase',
        color: 'var(--text-muted, #78716c)',
        marginBottom: '0.4rem',
      }}>
        {label}
      </label>
      {children}
    </div>
  );
}

const LOCATION_OPTIONS: Record<'es' | 'en', { value: LocationsBand; label: string }[]> = {
  es: [
    { value: '1', label: '1' },
    { value: '2-5', label: '2 a 5' },
    { value: '6+', label: '6 o más' },
  ],
  en: [
    { value: '1', label: '1' },
    { value: '2-5', label: '2 to 5' },
    { value: '6+', label: '6 or more' },
  ],
};

const TEAM_OPTIONS: Record<'es' | 'en', { value: TeamMode; label: string }[]> = {
  es: [
    { value: 'solo', label: 'Solo yo' },
    { value: 'team', label: 'Tengo meseros' },
  ],
  en: [
    { value: 'solo', label: 'Just me' },
    { value: 'team', label: 'I have servers' },
  ],
};

// Tap-only required choice: real radio inputs (native `required`, keyboard and
// screen-reader support) styled as large touch buttons.
function ChoiceGroup<V extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string;
  name: string;
  value: '' | V;
  options: { value: V; label: string }[];
  onChange: (value: V) => void;
}) {
  return (
    <fieldset style={{ border: 0, padding: 0, margin: '0 0 1rem', minWidth: 0 }}>
      <style>{'.rt-choice:focus-within{outline:2px solid #1c1917;outline-offset:2px}'}</style>
      <legend style={{
        padding: 0,
        fontSize: '0.65rem',
        fontWeight: 700,
        letterSpacing: '0.1em',
        textTransform: 'uppercase',
        color: 'var(--text-muted, #78716c)',
        marginBottom: '0.4rem',
      }}>
        {legend}
      </legend>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        {options.map((opt) => {
          const selected = value === opt.value;
          return (
            <label
              key={opt.value}
              className="rt-choice"
              style={{
                position: 'relative',
                flex: 1,
                minHeight: 48,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0.5rem',
                textAlign: 'center',
                border: '1px solid var(--border-dark, #1c1917)',
                background: selected ? 'var(--text-main, #1c1917)' : 'var(--panel-bg, #ffffff)',
                color: selected ? 'var(--panel-bg, #ffffff)' : 'var(--text-main, #1c1917)',
                fontSize: '0.9rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <input
                type="radio"
                name={name}
                value={opt.value}
                checked={selected}
                required
                onChange={() => onChange(opt.value)}
                style={{ position: 'absolute', inset: 0, opacity: 0, margin: 0, cursor: 'pointer' }}
              />
              {opt.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.65rem 0.75rem',
  border: '1px solid var(--border-dark, #1c1917)',
  borderRadius: 0,
  fontSize: '0.9rem',
  fontFamily: 'inherit',
  background: 'var(--panel-bg, #ffffff)',
  color: 'var(--text-main, #1c1917)',
  boxSizing: 'border-box',
};
