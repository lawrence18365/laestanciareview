import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import QuotePreview from '@/components/quotes/QuotePreview';
import {
  BARRA_DESTILADOS_TIERS,
  computeBarraDestilados,
  computePricing,
  computeTierPricing,
  emptyConfig,
  migrateConfig,
} from '@/lib/quote-data';

describe('barra de destilados', () => {
  it('calcula barra y bartender con tarifa nacional', () => {
    const config = emptyConfig('individual');
    config.evento.personas = 120;
    config.barraDestilados = {
      activo: true,
      tier: 'nacional',
      horas: 4,
      tarifas: { nacional: 150, premium: 250 },
      tarifaBartender: 900,
    };

    expect(computeBarraDestilados(config)).toMatchObject({
      personas: 120,
      tarifaPPHora: 150,
      barTotal: 72000,
      bartenders: 3,
      bartenderTotal: 2700,
      total: 74700,
    });
  });

  it.each([
    [1, 50],
    [2, 51],
    [3, 120],
  ])('asigna %s bartender(s) para %s personas', (bartenders, personas) => {
    const config = emptyConfig();
    config.evento.personas = personas;
    config.barraDestilados = { ...config.barraDestilados!, activo: true };
    expect(computeBarraDestilados(config).bartenders).toBe(bartenders);
  });

  it('mantiene cero y no altera precios cuando está inactiva', () => {
    const config = emptyConfig('individual');
    config.evento.personas = 80;
    config.indiv.precioPP = 900;
    const before = computePricing(config);
    expect(computeBarraDestilados(config).total).toBe(0);
    expect(computePricing({ ...config, barraDestilados: { ...config.barraDestilados!, activo: false, tarifas: { nacional: 999, premium: 999 }, tarifaBartender: 999 } })).toEqual(before);
  });

  it('deja todos los importes en cero si está inactiva, incluso con tarifas guardadas', () => {
    const config = emptyConfig();
    config.evento.personas = 120;
    config.barraDestilados = { activo: false, tier: 'premium', horas: 5, tarifas: { nacional: 150, premium: 250 }, tarifaBartender: 900 };
    expect(computeBarraDestilados(config)).toMatchObject({ tarifaPPHora: 0, tarifaBartender: 0, barTotal: 0, bartenderTotal: 0, total: 0 });
  });

  it('usa cero personas sin crear bartenders ni importes', () => {
    const config = emptyConfig();
    config.evento.personas = 0;
    config.barraDestilados = { ...config.barraDestilados!, activo: true, tarifas: { nacional: 100, premium: 200 }, tarifaBartender: 900 };
    expect(computeBarraDestilados(config)).toMatchObject({ personas: 0, bartenders: 0, barTotal: 0, bartenderTotal: 0, total: 0 });
  });

  it('recalcula personas y horas, y conserva tarifas por nivel', () => {
    const config = emptyConfig('individual');
    config.evento.personas = 10;
    config.barraDestilados = { activo: true, tier: 'premium', horas: 3, tarifas: { nacional: 100, premium: 200 }, tarifaBartender: 0 };
    expect(computeBarraDestilados(config).barTotal).toBe(6000);
    config.evento.personas = 20;
    config.barraDestilados.horas = 5;
    expect(computeBarraDestilados(config).barTotal).toBe(20000);
    config.barraDestilados.tier = 'nacional';
    expect(computeBarraDestilados(config).tarifaPPHora).toBe(100);
    expect(config.barraDestilados.tarifas.premium).toBe(200);
  });

  it('migra configuraciones antiguas sin borrar precios existentes', () => {
    const config = emptyConfig('carta');
    delete config.barraDestilados;
    config.carta.markup = 55;
    const before = computePricing(config);
    const migrated = migrateConfig(config);
    expect(migrated.barraDestilados).toEqual({ activo: false, tier: 'nacional', horas: 4, tarifas: { nacional: 0, premium: 0 }, tarifaBartender: 0 });
    expect(migrated.carta.markup).toBe(55);
    expect(computePricing(migrated)).toEqual(before);
  });

  it('mantiene los totales originales con campo ausente o barra desactivada en cada modo', () => {
    for (const modo of ['individual', 'opciones', 'asado', 'carta'] as const) {
      const missing = emptyConfig(modo);
      delete missing.barraDestilados;
      const disabled = emptyConfig(modo);
      disabled.barraDestilados = { activo: false, tier: 'premium', horas: 5, tarifas: { nacional: 111, premium: 222 }, tarifaBartender: 333 };
      const original = computePricing(missing);
      expect(computePricing(disabled)).toEqual(original);
      expect(original.subtotalVenta).toBe(modo === 'carta' ? 0 : 15000);
    }
  });

  it('apila barra, barra libre sin alcohol, servicio e IVA en todos los flujos', () => {
    for (const modo of ['individual', 'opciones', 'asado', 'carta'] as const) {
      const config = emptyConfig(modo);
      config.evento.personas = 10;
      config.barraDestilados = { activo: true, tier: 'nacional', horas: 4, tarifas: { nacional: 100, premium: 200 }, tarifaBartender: 500 };
      if (modo === 'individual') {
        config.indiv.precioPP = 100;
        config.indiv.bebidas = 'barra-libre-sin-alcohol';
        config.indiv.incluyeIVA = false;
        config.indiv.incluyeServicio = true;
      } else if (modo === 'opciones') {
        config.opciones.tiers[0].precio = 100;
        config.opciones.bebidas = 'barra-libre-sin-alcohol';
        config.opciones.incluyeIVA = false;
        config.opciones.incluyeServicio = true;
      } else {
        config[modo].bebidas = 'barra-libre-sin-alcohol';
        config[modo].incluyeIVA = false;
        config[modo].incluyeServicio = true;
      }
      const result = computePricing(config);
      const subtotal = modo === 'individual' || modo === 'opciones' ? 7500 : 6500;
      const costo = modo === 'opciones' ? 3020 : 2600;
      expect(result.subtotalVenta).toBe(subtotal);
      expect(result.costoTotal).toBe(costo);
      expect(result.servicioAmt).toBe(subtotal * 0.15);
      expect(result.ivaAmt).toBeCloseTo(subtotal * 1.15 * 0.16, 8);
      expect(result.precioTotalFinal).toBeCloseTo(subtotal * 1.15 * 1.16, 8);
    }
  });

  it('incluye la barra por persona en cada opción y conserva extras', () => {
    const config = emptyConfig('opciones');
    config.evento.personas = 20;
    config.opciones.tiers[0].precio = 500;
    config.opciones.tiers[1].precio = 600;
    config.extraSections = [{ id: 'x', nombre: 'Brindis', descripcion: '', precioPP: 50 }];
    config.barraDestilados = { activo: true, tier: 'premium', horas: 3, tarifas: { nacional: 100, premium: 200 }, tarifaBartender: 500 };
    expect(BARRA_DESTILADOS_TIERS.premium.nombre).toBe('Barra Premium');
    expect(computeTierPricing(config).map((tier) => tier.pricePP)).toEqual([1475, 1575]);
  });

  it('renderiza la barra en preview y embebe su costo una sola vez en opciones', () => {
    const config = emptyConfig('opciones');
    config.evento.personas = 51;
    config.opciones.tiers[0].precio = 500;
    config.opciones.tiers[0].platos = 'Filete';
    config.barraDestilados = { activo: true, tier: 'premium', horas: 3, tarifas: { nacional: 100, premium: 200 }, tarifaBartender: 500 };
    const html = renderToStaticMarkup(createElement(QuotePreview, { config, folio: 'Q-TEST', logoSrc: '' }));
    expect(html).toContain('Barra Premium');
    expect(html).toContain('3 horas · 51 invitados');
    expect(html).toContain('2 bartenders · $1,000');
    expect(html).toContain('Opción A');
    expect(html).toContain('$1,120');
    expect(html).toContain('$1,420');
    expect(html.match(/\$1,120/g)?.length).toBe(1);
    expect(html.match(/\$1,420/g)?.length).toBe(1);
    expect(html).toContain('Tequila, ron, whisky y mezcal premium');
    expect(html).toContain('Paloma, cuba, mojito, margarita');
    expect(html).toContain('Mezcladores, hielo y garnish');
  });
});
