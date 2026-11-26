/**
 * US-14 T3: the two tap questions on /contacto, their validation, the 6+
 * alert, and the neutral (no-waiter) copy.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';

const mocks = vi.hoisted(() => {
  process.env.OWNER_NOTIFICATION_EMAIL = 'founders@example.com';
  process.env.SESSION_SECRET = 'session-secret-for-tests';
  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/test';
  return { sendMail: vi.fn(async () => ({ success: true })) };
});

vi.mock('@/db', () => ({ db: {} }));
vi.mock('@/lib/mailer', () => ({ sendMail: mocks.sendMail }));
vi.mock('next/script', () => ({ default: () => null }));
vi.mock('@/components/GooglePlaceSearch', () => ({ default: () => null }));
vi.mock('@/lib/analytics-client', () => ({ track: vi.fn(), getSessionId: () => null }));

import { signupSchema } from '@/lib/validations';
import ContactoForm from '@/app/contacto/ContactoForm';

const validSignup = {
  businessName: 'Tacos del Centro',
  contactName: 'Ana López',
  email: 'ana@example.com',
  phone: '+52 55 1234 5678',
  city: 'Ciudad de México',
  password: 'correct-horse',
};

describe('signupSchema onboarding answers', () => {
  it('accepts every allowed locationsBand and teamMode value', () => {
    for (const locationsBand of ['1', '2-5', '6+']) {
      for (const teamMode of ['solo', 'team']) {
        const r = signupSchema.safeParse({ ...validSignup, locationsBand, teamMode });
        expect(r.success).toBe(true);
        if (r.success) {
          expect(r.data.locationsBand).toBe(locationsBand);
          expect(r.data.teamMode).toBe(teamMode);
        }
      }
    }
  });

  it('rejects values outside the allowed sets', () => {
    expect(signupSchema.safeParse({ ...validSignup, locationsBand: '10' }).success).toBe(false);
    expect(signupSchema.safeParse({ ...validSignup, locationsBand: '' }).success).toBe(false);
    expect(signupSchema.safeParse({ ...validSignup, teamMode: 'both' }).success).toBe(false);
    expect(signupSchema.safeParse({ ...validSignup, teamMode: 'SOLO' }).success).toBe(false);
  });

  it('treats missing fields (legacy clients) as absent', () => {
    const r = signupSchema.safeParse(validSignup);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.locationsBand ?? null).toBeNull();
      expect(r.data.teamMode ?? null).toBeNull();
    }
  });
});

describe('sendLargeGroupSignupAlert', () => {
  it('emails the founders with the required subject and details', async () => {
    const { sendLargeGroupSignupAlert } = await vi.importActual<typeof import('@/lib/email')>(
      '@/lib/email',
    );
    mocks.sendMail.mockClear();
    await sendLargeGroupSignupAlert({
      restaurantName: 'Grupo <Brasa>',
      contactName: 'Ana López',
      email: 'ana@example.com',
      phone: '+52 55 1234 5678',
      city: 'Monterrey',
      slug: 'grupo-brasa',
    });
    expect(mocks.sendMail).toHaveBeenCalledTimes(1);
    const arg = mocks.sendMail.mock.calls[0] as unknown as [
      { to: string; subject: string; html: string },
    ];
    const mail = arg[0];
    expect(mail.to).toBe('founders@example.com');
    expect(mail.subject).toBe('Nuevo registro: grupo de 6+ sucursales');
    for (const piece of ['Grupo &lt;Brasa&gt;', 'Monterrey', 'Ana López', '+52 55 1234 5678', 'ana@example.com', '/commercial-leads']) {
      expect(mail.html).toContain(piece);
    }
  });

  it('swallows a mailer failure', async () => {
    const { sendLargeGroupSignupAlert } = await vi.importActual<typeof import('@/lib/email')>(
      '@/lib/email',
    );
    mocks.sendMail.mockRejectedValueOnce(new Error('boom'));
    await expect(
      sendLargeGroupSignupAlert({
        restaurantName: 'X', contactName: 'Y', email: 'a@b.co', phone: '5555555', city: 'Z', slug: 'x',
      }),
    ).resolves.toBeUndefined();
  });
});

describe('/contacto form', () => {
  const html = renderToStaticMarkup(<ContactoForm />);
  const source = readFileSync(
    path.resolve(__dirname, '../app/contacto/ContactoForm.tsx'),
    'utf8',
  );

  it('renders both tap questions as required radio options', () => {
    for (const text of [
      '¿Cuántas sucursales tienes?', '2 a 5', '6 o más',
      '¿Quién atiende a tus clientes?', 'Solo yo', 'Tengo meseros',
    ]) {
      expect(html).toContain(text);
    }
    for (const value of ['1', '2-5', '6+', 'solo', 'team']) {
      expect(html).toContain(`value="${value}"`);
    }
    expect(html.match(/type="radio"[^>]*required|required=""[^>]*type="radio"/g)?.length).toBe(5);
  });

  it('no longer assumes waiters in the header or steps', () => {
    expect(source).not.toContain('QR de tus meseros');
    expect(source).not.toContain('Escanea el QR del mesero');
    expect(html).toContain('Cancela cuando quieras.');
    expect(html).toContain('Tu cliente escanea tu QR');
  });

  it('keeps the above-the-fold copy within 30 words', () => {
    const h1 = html.match(/<h1[^>]*>(.*?)<\/h1>/)![1];
    const sub = html.match(/<\/h1><p[^>]*>(.*?)<\/p>/)![1];
    const words = `${h1} ${sub}`.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean);
    expect(words.length).toBeLessThanOrEqual(30);
  });
});
