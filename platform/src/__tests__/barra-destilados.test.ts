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

const rates = {
  nacional: { corta: 395, larga: 595 },
  premium: { corta: 0, larga: 0 },
};

function previewMarkup(config: QuoteConfig) {
  return renderToStaticMarkup(
    createElement(QuotePreview, { config, folio: 'Q-TEST', logoSrc: undefined }),
  );
}

describe('barra de destilados', () => {
  it('cobra una tarifa por persona y calcula bartenders', () => {
    const config = emptyConfig('individual');
    config.evento.personas = 120;
    config.barraDestilados = {
      activo: true,
      tier: 'nacional',
      bracket: 'corta',
      tarifas: rates,
      tarifaBartender: 900,
    };

    expect(computeBarraDestilados(config)).toMatchObject({
      tarifaPP: 395,
      barTotal: 47400,
      bartenders: 3,
      bartenderTotal: 2700,
      total: 50100,
    });
    config.barraDestilados.bracket = 'larga';
    expect(computeBarraDestilados(config).barTotal).toBe(71400);
    expect(computeBarraDestilados(config).bartenders).toBe(3);
    expect(computeBarraDestilados(config)).not.toHaveProperty('horas');

    const bartenderCounts = [1, 50, 51, 120].map((personas) => {
      config.evento.personas = personas;
      return computeBarraDestilados(config).bartenders;
    });
    expect(bartenderCounts).toEqual([1, 1, 2, 3]);
  });

  it('leaves all bar amounts at zero while inactive, even with saved rates', () => {
    const config = emptyConfig();
    config.evento.personas = 120;
    config.barraDestilados = {
      activo: false,
      tier: 'nacional',
      bracket: 'larga',
      tarifas: rates,
      tarifaBartender: 2000,
    };
    expect(computeBarraDestilados(config)).toMatchObject({
      tarifaPP: 0,
      barTotal: 0,
      bartenders: 3,
      tarifaBartender: 0,
      bartenderTotal: 0,
      total: 0,
    });
  });

  it('applies the $300 minimum to positive rates and preserves zero as pending', () => {
    const config = emptyConfig();
    config.evento.personas = 2;
    config.barraDestilados = {
      activo: true,
      tier: 'premium',
      bracket: 'corta',
      tarifas: {
        nacional: { corta: 250, larga: 0 },
        premium: { corta: 0, larga: 0 },
      },
      tarifaBartender: 0,
    };
    expect(computeBarraDestilados(config).tarifaPP).toBe(0);
    config.barraDestilados.tier = 'nacional';
    expect(computeBarraDestilados(config)).toMatchObject({
      tarifaPP: BARRA_TARIFA_MINIMA,
      barTotal: 600,
    });
    expect(emptyConfig().barraDestilados?.tarifas.premium).toEqual({ corta: 0, larga: 0 });
  });

  it('migrates legacy bar shapes to a fresh disabled state and preserves valid nested rates', () => {
    const config = emptyConfig();
    config.barraDestilados!.tarifas.nacional.larga = 777;
    expect(config.barraDestilados!.tarifas.nacional.corta).toBe(395);

    const legacyWithHours = {
      ...config,
      barraDestilados: {
        activo: true,
        tier: 'nacional',
        horas: 4,
        tarifas: rates,
        tarifaBartender: 900,
      },
    } as unknown as QuoteConfig;
    expect(migrateConfig(legacyWithHours).barraDestilados).toEqual(EMPTY_BARRA_DESTILADOS);

    const legacyNationalPrice = {
      ...config,
      barraDestilados: {
        activo: true,
        tier: 'nacional',
        tarifas: { nacional: 150, premium: { corta: 1, larga: 2 } },
        tarifaBartender: 900,
      },
    } as unknown as QuoteConfig;
    expect(migrateConfig(legacyNationalPrice).barraDestilados).toEqual(EMPTY_BARRA_DESTILADOS);

    const legacyPremiumPrice = {
      ...config,
      barraDestilados: {
        activo: true,
        tier: 'premium',
        tarifas: { nacional: { corta: 1, larga: 2 }, premium: 250 },
        tarifaBartender: 900,
      },
    } as unknown as QuoteConfig;
    expect(migrateConfig(legacyPremiumPrice).barraDestilados).toEqual(EMPTY_BARRA_DESTILADOS);

    const missing = { ...config, barraDestilados: undefined };
    expect(migrateConfig(missing).barraDestilados).toEqual(EMPTY_BARRA_DESTILADOS);
    expect(migrateConfig({ ...config, barraDestilados: 'bad-json' as never }).barraDestilados)
      .toEqual(EMPTY_BARRA_DESTILADOS);
    expect(migrateConfig({ ...config, barraDestilados: { ...config.barraDestilados, tarifas: 123 } as never }).barraDestilados)
      .toEqual(EMPTY_BARRA_DESTILADOS);

    const edited = emptyConfig();
    edited.barraDestilados!.tarifas.nacional.corta = 450;
    edited.barraDestilados!.tarifas.premium.larga = 900;
    const roundTripped = migrateConfig(JSON.parse(JSON.stringify(edited)) as QuoteConfig);
    expect(roundTripped.barraDestilados?.tarifas).toEqual({
      nacional: { corta: 450, larga: 595 },
      premium: { corta: 0, larga: 900 },
    });

    const first = migrateConfig(missing);
    const second = migrateConfig(missing);
    first.barraDestilados!.tarifas.nacional.corta = 1;
    expect(second.barraDestilados!.tarifas.nacional.corta).toBe(395);
    expect(emptyConfig().barraDestilados!.tarifas.nacional.corta).toBe(395);
    expect(computePricing(migrateConfig(legacyWithHours))).toEqual(computePricing(missing));
  });

  it('does not change pricing in any mode when bar is absent or inactive', () => {
    for (const modo of ['individual', 'opciones', 'asado', 'carta'] as const) {
      const config = emptyConfig(modo);
      config.evento.personas = 40;
      config.extraSections = [{ id: 'extra', nombre: 'Brindis', descripcion: '', precioPP: 125 }];
      config.opciones.tiers[0].precio = 900;
      config.opciones.incluyeIVA = false;
      config.opciones.incluyeServicio = true;
      config.indiv.precioPP = 1100;
      config.indiv.incluyeIVA = false;
      config.indiv.incluyeServicio = true;
      const noBar = { ...config, barraDestilados: undefined };
      const off = {
        ...config,
        barraDestilados: {
          activo: false,
          tier: 'premium' as const,
          bracket: 'larga' as const,
          tarifas: { nacional: { corta: 777, larga: 888 }, premium: { corta: 999, larga: 1000 } },
          tarifaBartender: 2500,
        },
      };
      const withoutBarPricing = computePricing(noBar);
      expect(computePricing(off)).toEqual(withoutBarPricing);
      expect(computePricing(noBar).precioFinalPPSinBartenders).toBe(withoutBarPricing.precioFinalPP);
      expect(computeTierPricing(off)).toEqual(computeTierPricing(noBar));
      for (const tier of computeTierPricing(noBar)) {
        expect(tier.pricePPSinBartenders).toBe(tier.pricePP);
      }
    }
  });

  it('returns zero bartenders and charges for zero guests', () => {
    const config = emptyConfig();
    config.evento.personas = 0;
    config.barraDestilados = {
      activo: true,
      tier: 'nacional',
      bracket: 'corta',
      tarifas: rates,
      tarifaBartender: 2000,
    };
    expect(computeBarraDestilados(config)).toMatchObject({
      personas: 0,
      bartenders: 0,
      barTotal: 0,
      bartenderTotal: 0,
      total: 0,
    });
  });

  it('stacks bar, nonalcoholic drinks, service, and tax', () => {
    const config = emptyConfig('individual');
    config.evento.personas = 10;
    config.indiv.precioPP = 100;
    config.indiv.bebidas = 'barra-libre-sin-alcohol';
    config.indiv.incluyeServicio = true;
    config.indiv.incluyeIVA = false;
    config.barraDestilados = {
      activo: true,
      tier: 'nacional',
      bracket: 'corta',
      tarifas: { ...rates, nacional: { corta: 300, larga: 595 } },
      tarifaBartender: 500,
    };
    const result = computePricing(config);
    expect(result.subtotalVenta).toBe(6500);
    expect(result.servicioAmt).toBe(975);
    expect(result.ivaAmt).toBeCloseTo(7475 * 0.16);
    expect(result.precioTotalFinal).toBeCloseTo(7475 * 1.16);
    expect(result.precioFinalPPSinBartenders).toBeCloseTo((6000 * 1.15 * 1.16) / 10);
  });

  it('preserves stacked pricing and costs in all four modes', () => {
    for (const modo of ['individual', 'opciones', 'asado', 'carta'] as const) {
      const config = emptyConfig(modo);
      config.evento.personas = 10;
      config.barraDestilados = {
        activo: true,
        tier: 'nacional',
        bracket: 'corta',
        tarifas: { ...rates, nacional: { corta: 300, larga: 595 } },
        tarifaBartender: 500,
      };
      if (modo === 'individual') {
        config.indiv.precioPP = 100;
        config.indiv.bebidas = 'barra-libre-sin-alcohol';
        config.indiv.incluyeServicio = true;
        config.indiv.incluyeIVA = false;
      } else if (modo === 'opciones') {
        config.opciones.tiers[0].precio = 100;
        config.opciones.bebidas = 'barra-libre-sin-alcohol';
        config.opciones.incluyeServicio = true;
        config.opciones.incluyeIVA = false;
      } else {
        config[modo].bebidas = 'barra-libre-sin-alcohol';
        config[modo].incluyeServicio = true;
        config[modo].incluyeIVA = false;
      }

      const result = computePricing(config);
      expect(result.subtotalVenta).toBe(modo === 'individual' || modo === 'opciones' ? 6500 : 5500);
      expect(result.costoTotal).toBe(modo === 'opciones' ? 2620 : 2200);
      expect(result.servicioAmt).toBe(result.subtotalVenta * 0.15);
      expect(result.ivaAmt).toBeCloseTo(result.subtotalVenta * 1.15 * 0.16);
    }
  });

  it.each([
    ['opciones', false, true],
    ['opciones', true, false],
    ['opciones', true, true],
    ['opciones', false, false],
    ['individual', false, true],
    ['individual', true, false],
    ['individual', true, true],
    ['individual', false, false],
  ] as const)(
    'renders %s client prices without bartender costs (service %s, IVA included %s)',
    (modo, incluyeServicio, incluyeIVA) => {
      const config = emptyConfig(modo);
      config.evento.personas = 120;
      config.barraDestilados = {
        activo: true,
        tier: 'nacional',
        bracket: 'corta',
        tarifas: rates,
        tarifaBartender: 2000,
      };
      if (modo === 'opciones') {
        config.opciones.tiers[0].precio = 500;
        config.opciones.tiers[0].platos = 'Filete';
        config.opciones.tiers[1].precio = 650;
        config.opciones.tiers[1].platos = 'Salmón';
        config.opciones.bebidas = 'a-la-carta';
        config.opciones.incluyeServicio = incluyeServicio;
        config.opciones.incluyeIVA = incluyeIVA;
      } else {
        config.indiv.precioPP = 500;
        config.indiv.bebidas = 'a-la-carta';
        config.indiv.incluyeServicio = incluyeServicio;
        config.indiv.incluyeIVA = incluyeIVA;
      }

      const multiplier = (incluyeServicio ? 1.15 : 1) * (incluyeIVA ? 1 : 1.16);
      const result = computePricing(config);
      const markup = previewMarkup(config);
      const clientBase = 500 + 395;
      const clientPP = clientBase * multiplier;
      const grandTotal = (clientBase * 120 + 6000) * multiplier;

      expect(result.precioFinalPP).toBe(result.precioTotalFinal / 120);
      if (modo === 'individual') {
        expect(result.precioFinalPP).toBeCloseTo(grandTotal / 120);
        expect(result.precioFinalPPSinBartenders).toBeCloseTo(clientPP);
        expect(markup).toContain(fmtMXN(clientPP));
        expect(markup).toContain(fmtMXN(grandTotal));
      }
      expect(markup.match(/\$6,000/g)?.length).toBe(1);
      expect(markup).toContain('3 bartenders · $6,000');
      expect(markup).toContain('2–3 horas · 120 invitados');

      if (modo === 'opciones') {
        const tiers = computeTierPricing(config);
        const expectedPP = [895 * multiplier, 1045 * multiplier];
        const expectedTotals = expectedPP.map((pricePP) => pricePP * 120 + 6000 * multiplier);
        expect(markup).toContain('$895');
        expect(markup).toContain('$1,045');
        expect(tiers[0].pricePPSinBartenders).toBeCloseTo(expectedPP[0]);
        expect(tiers[1].pricePPSinBartenders).toBeCloseTo(expectedPP[1]);
        expect(tiers[0].total).toBeCloseTo(expectedTotals[0]);
        expect(tiers[1].total).toBeCloseTo(expectedTotals[1]);
        expect(markup).toContain(fmtMXN(tiers[0].pricePPSinBartenders));
        expect(markup).toContain(fmtMXN(tiers[1].pricePPSinBartenders));
        expect(markup).toContain(fmtMXN(tiers[0].total));
        expect(markup).toContain(fmtMXN(tiers[1].total));
      }

      const noBartender = {
        ...config,
        barraDestilados: { ...config.barraDestilados!, tarifaBartender: 0 },
      };
      expect(previewMarkup(noBartender)).not.toContain('bartenders ·');
    },
  );
});
