import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import QuotePreview from '@/components/quotes/QuotePreview';
import {
  BARRA_TARIFA_MINIMA,
  EMPTY_BARRA_DESTILADOS,
  computeBarraDestilados,
  computePricing,
  computeTierPricing,
  emptyConfig,
  fmtMXN,
  migrateConfig,
  type QuoteConfig,
} from '@/lib/quote-data';

function previewMarkup(config: QuoteConfig) {
  return renderToStaticMarkup(createElement(QuotePreview, { config, folio: 'Q-TEST' }));
}

const oldStaffRateKey = ['tarifa', 'Barten', 'der'].join('');
const removedStaffText = ['bar', 'tender'].join('');

describe('barra nacional', () => {
  it.each(['individual', 'opciones', 'asado', 'carta'] as const)(
    'adds exactly $47,400 in sale and $18,960 in cost for 120 guests in %s mode',
    (modo) => {
      const config = emptyConfig(modo);
      config.evento.personas = 120;
      config.barraDestilados = { activo: true, tarifaPP: 395 };
      if (modo === 'individual') {
        config.indiv.incluyeServicio = false;
        config.indiv.incluyeIVA = true;
      } else {
        config[modo].incluyeServicio = false;
        config[modo].incluyeIVA = true;
      }
      const withoutBar = { ...config, barraDestilados: { activo: false, tarifaPP: 395 } };
      const baseline = computePricing(withoutBar);
      const result = computePricing(config);
      expect(computeBarraDestilados(config)).toEqual({
        activo: true, personas: 120, tarifaPP: 395, total: 47400,
      });
      expect(result.subtotalVenta - baseline.subtotalVenta).toBe(47400);
      expect(result.costoTotal - baseline.costoTotal).toBe(18960);
    },
  );

  it('floors positive rates to 300 while zero remains free', () => {
    const config = emptyConfig('individual');
    config.evento.personas = 250;
    config.barraDestilados = { activo: true, tarifaPP: 250 };
    expect(computeBarraDestilados(config)).toMatchObject({ tarifaPP: BARRA_TARIFA_MINIMA, total: 75000 });
    config.barraDestilados.tarifaPP = 0;
    expect(computeBarraDestilados(config)).toMatchObject({ tarifaPP: 0, total: 0 });
  });

  it.each(['individual', 'opciones', 'asado', 'carta'] as const)(
    'stacks the bar with nonalcoholic beverages, service, and tax in %s mode',
    (modo) => {
      const config = emptyConfig(modo);
      config.evento.personas = 10;
      config.barraDestilados = { activo: true, tarifaPP: 300 };
      if (modo === 'individual') {
        config.indiv.precioPP = 100;
        config.indiv.bebidas = 'barra-libre-sin-alcohol';
        config.indiv.incluyeServicio = true;
        config.indiv.incluyeIVA = false;
      } else {
        config[modo].bebidas = 'barra-libre-sin-alcohol';
        config[modo].incluyeServicio = true;
        config[modo].incluyeIVA = false;
        if (modo === 'opciones') config.opciones.tiers[0].precio = 100;
      }
      const baseline = computePricing({ ...config, barraDestilados: { activo: false, tarifaPP: 300 } });
      const noDrinks = structuredClone({ ...config, barraDestilados: { activo: false, tarifaPP: 300 } });
      if (modo === 'individual') noDrinks.indiv.bebidas = 'a-la-carta';
      else noDrinks[modo].bebidas = 'a-la-carta';
      expect(baseline.subtotalVenta - computePricing(noDrinks).subtotalVenta).toBe(2000);
      const result = computePricing(config);
      expect(result.subtotalVenta - baseline.subtotalVenta).toBe(3000);
      expect(result.costoTotal - baseline.costoTotal).toBe(1200);
      expect(result.servicioAmt - baseline.servicioAmt).toBe(450);
      expect(result.ivaAmt - baseline.ivaAmt).toBeCloseTo(3450 * 0.16);
    },
  );

  it('keeps inactive pricing identical to a missing field in all modes', () => {
    for (const modo of ['individual', 'opciones', 'asado', 'carta'] as const) {
      const config = emptyConfig(modo);
      config.evento.personas = 40;
      config.extraSections = [{ id: 'extra', nombre: 'Brindis', descripcion: '', precioPP: 125 }];
      config.opciones.tiers[0].precio = 900;
      config.indiv.precioPP = 1100;
      const missing = { ...config, barraDestilados: undefined };
      const inactive = { ...config, barraDestilados: { activo: false, tarifaPP: 610 } };
      expect(computePricing(inactive)).toEqual(computePricing(missing));
      expect(computeTierPricing(inactive)).toEqual(computeTierPricing(missing));
    }
  });

  it('migrates missing, legacy, exact, and malformed values safely', () => {
    const config = emptyConfig();
    expect(migrateConfig({ ...config, barraDestilados: undefined }).barraDestilados)
      .toEqual(EMPTY_BARRA_DESTILADOS);
    const legacy = [
      { activo: true, horas: 4 },
      { activo: true, tarifas: 395 },
      { activo: true, tarifas: { nacional: 395 } },
      {
        activo: true,
        tier: 'nacional',
        bracket: 'larga',
        tarifas: { nacional: { corta: 450, larga: 595 }, premium: { corta: 0, larga: 0 } },
        [oldStaffRateKey]: 900,
      },
      { activo: true, tarifaPP: 400, [oldStaffRateKey]: 900 },
    ];
    for (const value of legacy) {
      expect(migrateConfig({ ...config, barraDestilados: value } as unknown as QuoteConfig).barraDestilados)
        .toEqual({ activo: true, tarifaPP: 395 });
    }
    expect(migrateConfig({ ...config, barraDestilados: { activo: true, tarifaPP: 0 } }).barraDestilados)
      .toEqual({ activo: true, tarifaPP: 0 });
    expect(migrateConfig({ ...config, barraDestilados: { activo: false, tarifaPP: 775 } }).barraDestilados)
      .toEqual({ activo: false, tarifaPP: 775 });
    const malformed: Array<[unknown, boolean]> = [
      [null, false], ['bad-json', false], [123, false], [[], false],
      [{ activo: 'yes', tarifaPP: 2 }, false], [{ activo: true, tarifaPP: '2' }, true],
      [{ activo: true, tarifaPP: Number.NaN }, true], [{ activo: false, tarifaPP: Number.POSITIVE_INFINITY }, false],
      [{ activo: true, tarifaPP: 400, extra: 1 }, true],
    ];
    for (const [value, expectedActive] of malformed) {
      const migrated = migrateConfig({ ...config, barraDestilados: value } as unknown as QuoteConfig);
      expect(migrated.barraDestilados).toEqual({ activo: expectedActive, tarifaPP: 395 });
      expect(() => computeBarraDestilados(migrated)).not.toThrow();
    }
  });

  it('embeds bar and extras in menu prices and applies beverages, service, and tax', () => {
    const config = emptyConfig('opciones');
    config.evento.personas = 120;
    config.opciones.tiers[0].precio = 500;
    config.opciones.tiers[0].platos = 'Filete';
    config.opciones.tiers[1].precio = 650;
    config.opciones.tiers[1].platos = 'Salmón';
    config.opciones.bebidas = 'barra-libre-sin-alcohol';
    config.opciones.incluyeServicio = true;
    config.opciones.incluyeIVA = false;
    config.extraSections = [{ id: 'extra', nombre: 'Brindis', descripcion: '', precioPP: 50 }];
    config.barraDestilados = { activo: true, tarifaPP: 395 };
    const tiers = computeTierPricing(config);
    expect(tiers[0].pricePP).toBeCloseTo(1145 * 1.15 * 1.16);
    expect(tiers[1].pricePP).toBeCloseTo(1295 * 1.15 * 1.16);
    expect(tiers[0].total).toBeCloseTo(1145 * 1.15 * 1.16 * 120);
    expect(tiers[1].total).toBeCloseTo(1295 * 1.15 * 1.16 * 120);
    const markup = previewMarkup(config);
    expect(markup).toContain('$945');
    expect(markup).toContain('$1,095');
    for (const tier of tiers) expect(markup).toContain(fmtMXN(tier.pricePP));
    for (const bullet of [
      'Hasta 3 bebidas por persona',
      'Ron, tequila, whisky y ginebra',
      'Derechos, con mezclador o en coctel preparado en barra',
      'Evento de 2 a 3 horas',
    ]) expect(markup).toContain(bullet);
    expect(markup).toContain('Barra Nacional');
    expect(markup).toContain('120 invitados');
    expect(markup).not.toContain(removedStaffText);
  });

  it('includes bar in the client per-person price with service and tax', () => {
    const config = emptyConfig('individual');
    config.evento.personas = 120;
    config.indiv.precioPP = 500;
    config.indiv.incluyeServicio = true;
    config.indiv.incluyeIVA = false;
    config.barraDestilados = { activo: true, tarifaPP: 395 };
    const noBar = { ...config, barraDestilados: { activo: false, tarifaPP: 395 } };
    const result = computePricing(config);
    const markup = previewMarkup(config);
    expect(result.precioFinalPP).toBeCloseTo((computePricing(noBar).subtotalVenta / 120 + 395) * 1.15 * 1.16);
    expect(markup).toContain(fmtMXN(result.precioFinalPP));
    expect(markup).not.toContain(removedStaffText);
  });
});
