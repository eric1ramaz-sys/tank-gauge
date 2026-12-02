/**
 * Hallforest Gas — Core Engine (Pure Logic)
 * Built for piped LPG gas meters, monthly forecasts, and Scotland park-home saving tips.
 * Works identically in browsers (window.GasEngine) and Node.js tests (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GasEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CONSTANTS = Object.freeze({
    LITRES_PER_M3_VAPOUR: 3.64,
    KWH_PER_LITRE_LPG: 7.08,
    M3_PER_FT3: 0.0283168,
    UK_VAT_RATE: 0.05,
    DEFAULT_PPL_INC_VAT: 62.0,
    DEFAULT_STANDING_PENCE_PER_DAY: 23.0,
    DEFAULT_ANNUAL_BASELINE_GBP: 1450,
    // Typical Scottish heating demand curve (Jan=0 .. Dec=11, sums to 1.00)
    SCOTLAND_MONTHLY_WEIGHTS: Object.freeze([
      0.15, 0.13, 0.11, 0.07, 0.04, 0.025,
      0.02, 0.025, 0.045, 0.09, 0.135, 0.16
    ]),
    MONTH_NAMES: Object.freeze([
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ])
  });

  function round2(num) {
    return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
  }

  function round1(num) {
    return Math.round((Number(num) + Number.EPSILON) * 10) / 10;
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function getDaysInMonth(ym) {
    const parts = String(ym || '').split('-');
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    if (!year || !month) return 30;
    return new Date(year, month, 0).getDate();
  }

  function getPreviousMonthKey(ym) {
    const parts = String(ym || '').split('-');
    let year = parseInt(parts[0], 10);
    let month = parseInt(parts[1], 10) - 1;
    if (!year || isNaN(month)) return '';
    if (month < 1) {
      month = 12;
      year -= 1;
    }
    return `${year}-${String(month).padStart(2, '0')}`;
  }

  function formatMonthName(ym) {
    const parts = String(ym || '').split('-');
    const year = parseInt(parts[0], 10);
    const monthIdx = parseInt(parts[1], 10) - 1;
    if (monthIdx < 0 || monthIdx > 11 || isNaN(year)) return String(ym || '');
    return `${CONSTANTS.MONTH_NAMES[monthIdx]} ${year}`;
  }

  function convertMeterUnits(unitsUsed, meterUnit) {
    const u = Math.max(0, Number(unitsUsed) || 0);
    let m3 = u;
    let litres = u * CONSTANTS.LITRES_PER_M3_VAPOUR;

    if (meterUnit === 'ft3') {
      m3 = u * CONSTANTS.M3_PER_FT3;
      litres = m3 * CONSTANTS.LITRES_PER_M3_VAPOUR;
    } else if (meterUnit === 'litres') {
      litres = u;
      m3 = u / CONSTANTS.LITRES_PER_M3_VAPOUR;
    }

    const kwh = litres * CONSTANTS.KWH_PER_LITRE_LPG;
    return {
      m3: round2(m3),
      litres: round1(litres),
      kwh: round1(kwh)
    };
  }

  function calculateGasBill(params) {
    const p = params || {};
    const prev = p.prev;
    const pres = p.pres;
    const meterUnit = p.meterUnit || 'm3';
    const priceMode = p.priceMode === 'per_m3' ? 'per_m3' : 'per_litre';
    const unitPricePence = p.unitPricePence !== undefined && Number.isFinite(Number(p.unitPricePence))
      ? Math.max(0, Number(p.unitPricePence))
      : CONSTANTS.DEFAULT_PPL_INC_VAT;
    const standingPencePerDay = p.standingPencePerDay !== undefined && Number.isFinite(Number(p.standingPencePerDay))
      ? Math.max(0, Number(p.standingPencePerDay))
      : CONSTANTS.DEFAULT_STANDING_PENCE_PER_DAY;
    const monthDays = clamp(parseInt(p.daysInMonth, 10) || 30, 28, 31);
    const effectiveDays = Math.max(1, parseInt(p.readingDays, 10) || monthDays);
    const monthIndex = Number.isInteger(p.monthIndex) && p.monthIndex >= 0 && p.monthIndex <= 11
      ? p.monthIndex
      : 11;

    const hasBoth = prev !== null && prev !== '' && pres !== null && pres !== '' &&
      Number.isFinite(Number(prev)) && Number.isFinite(Number(pres));
    const prevNum = hasBoth ? Number(prev) : null;
    const presNum = hasBoth ? Number(pres) : null;
    const isLower = hasBoth && presNum < prevNum;
    const isValid = hasBoth && prevNum >= 0 && presNum >= prevNum;

    if (!isValid) {
      return {
        isValid: false,
        isLower,
        effectiveDays,
        monthDays,
        meterUnitsUsed: 0,
        m3: 0,
        litres: 0,
        kwh: 0,
        gasCostIncVat: 0,
        standingCostIncVat: 0,
        totalIncVat: 0,
        includedVat: 0,
        dailyCost: 0,
        dailyLitres: 0,
        dailyKwh: 0,
        isPartialPeriod: effectiveDays !== monthDays,
        projectedMonthTotal: 0,
        projectedMonthLitres: 0,
        estimatedAnnualTotal: CONSTANTS.DEFAULT_ANNUAL_BASELINE_GBP,
        usageBand: null
      };
    }

    const meterUnitsUsed = round2(presNum - prevNum);
    const converted = convertMeterUnits(meterUnitsUsed, meterUnit);

    const gasCostIncVat = priceMode === 'per_m3'
      ? round2(converted.m3 * (unitPricePence / 100))
      : round2(converted.litres * (unitPricePence / 100));

    const standingCostIncVat = round2(effectiveDays * (standingPencePerDay / 100));
    const totalIncVat = round2(gasCostIncVat + standingCostIncVat);
    const includedVat = round2(totalIncVat - totalIncVat / (1 + CONSTANTS.UK_VAT_RATE));

    const dailyCost = round2(totalIncVat / effectiveDays);
    const dailyGasCost = gasCostIncVat / effectiveDays;
    const dailyLitres = round1(converted.litres / effectiveDays);
    const dailyKwh = round1(converted.kwh / effectiveDays);

    const isPartialPeriod = effectiveDays !== monthDays;
    const projectedMonthGasCost = round2(dailyGasCost * monthDays);
    const projectedMonthStanding = round2(monthDays * (standingPencePerDay / 100));
    const projectedMonthTotal = isPartialPeriod
      ? round2(projectedMonthGasCost + projectedMonthStanding)
      : totalIncVat;
    const projectedMonthLitres = round1((converted.litres / effectiveDays) * monthDays);

    const weight = CONSTANTS.SCOTLAND_MONTHLY_WEIGHTS[monthIndex] || (1 / 12);
    const annualStanding = round2(365 * (standingPencePerDay / 100));
    const annualGasCost = projectedMonthGasCost > 0 ? round2(projectedMonthGasCost / weight) : 0;
    const estimatedAnnualTotal = projectedMonthGasCost === 0
      ? Math.round(annualStanding)
      : Math.round(clamp(annualGasCost + annualStanding, annualStanding, 12000));

    const expectedMonth = round2((CONSTANTS.DEFAULT_ANNUAL_BASELINE_GBP - 84) * weight + (monthDays * 0.23));
    const ratio = expectedMonth > 0 ? projectedMonthTotal / expectedMonth : 1;

    let usageBand;
    if (ratio <= 0.85) {
      usageBand = {
        level: 'low',
        badge: '🟢 Lower than typical',
        summary: 'Your gas use looks very efficient for this time of year.'
      };
    } else if (ratio <= 1.18) {
      usageBand = {
        level: 'typical',
        badge: '🟡 Typical for this season',
        summary: 'Right around normal Aberdeenshire park home usage for this month.'
      };
    } else {
      usageBand = {
        level: 'high',
        badge: '🟠 Higher than typical',
        summary: 'Higher than average for this month — the quick tips below can help cut costs.'
      };
    }

    return {
      isValid: true,
      isLower: false,
      effectiveDays,
      monthDays,
      meterUnitsUsed,
      m3: converted.m3,
      litres: converted.litres,
      kwh: converted.kwh,
      gasCostIncVat,
      standingCostIncVat,
      totalIncVat,
      includedVat,
      dailyCost,
      dailyLitres,
      dailyKwh,
      isPartialPeriod,
      projectedMonthTotal,
      projectedMonthLitres,
      estimatedAnnualTotal,
      usageBand
    };
  }

  function getParkHomeTips(estimatedAnnualSpend, completedMap) {
    const doneMap = completedMap && typeof completedMap === 'object' ? completedMap : {};
    const base = Number(estimatedAnnualSpend) >= 200
      ? Number(estimatedAnnualSpend)
      : CONSTANTS.DEFAULT_ANNUAL_BASELINE_GBP;

    const definitions = [
      {
        id: 'lower_boiler_temp',
        tier: 'quick_win',
        title: 'Turn boiler radiator dial down to 55–60°C',
        costLabel: 'Free (£0)',
        pct: 0.08,
        summary: 'Most boilers are left too hot at 75°C. Lowering the radiator temperature dial lets modern boilers save gas while keeping rooms just as cosy.'
      },
      {
        id: 'thermostat_1c',
        tier: 'quick_win',
        title: 'Lower room thermostat by just 1°C',
        costLabel: 'Free (£0)',
        pct: 0.09,
        summary: 'Turning the main dial down by 1°C (for example from 21°C to 20°C) usually saves nearly 10% on heating bills without feeling cold.'
      },
      {
        id: 'heat_used_rooms',
        tier: 'quick_win',
        title: 'Turn down radiators in empty rooms & close curtains at dusk',
        costLabel: 'Free (£0)',
        pct: 0.07,
        summary: 'Keep spare room radiator valves low and shut curtains as soon as daylight fades to trap warmth inside.'
      },
      {
        id: 'seal_park_draughts',
        tier: 'low_cost',
        title: 'Block door, window & floor-edge draughts',
        costLabel: '£25–£120',
        pct: 0.085,
        summary: 'Park homes sit above open air, so simple brush strips on doors and thermal-lined curtains stop cold Aberdeenshire winds immediately.'
      },
      {
        id: 'bleed_radiators',
        tier: 'low_cost',
        title: 'Bleed any radiators that feel cool at the top',
        costLabel: '~£2–£15',
        pct: 0.04,
        summary: 'Trapped air stops radiators warming up properly, making the boiler run longer than it needs to.'
      },
      {
        id: 'home_energy_scotland',
        tier: 'grants',
        title: 'Free Home Energy Scotland Park Home Check & Insulation Grants',
        costLabel: 'Free advice — 0808 808 2282',
        pct: 0.15,
        summary: 'Scottish residents can get free impartial advice and check eligibility for park-home underfloor or wall insulation grants.',
        phone: '0808 808 2282',
        url: 'https://www.homeenergyscotland.org/'
      }
    ];

    const items = definitions.map(d => ({
      ...d,
      savingAnnual: Math.round(base * d.pct),
      done: Boolean(doneMap[d.id])
    }));

    const quickWins = items.filter(t => t.tier === 'quick_win');
    const lowCost = items.filter(t => t.tier === 'low_cost');
    const grants = items.filter(t => t.tier === 'grants');

    const totalPotential = items.reduce((s, t) => s + t.savingAnnual, 0);
    const savedSoFar = items.filter(t => t.done).reduce((s, t) => s + t.savingAnnual, 0);
    const remainingPotential = Math.max(0, totalPotential - savedSoFar);

    return {
      baseAnnualSpend: Math.round(base),
      totalPotential,
      savedSoFar,
      remainingPotential,
      quickWins,
      lowCost,
      grants
    };
  }

  return {
    CONSTANTS,
    round2,
    round1,
    clamp,
    getDaysInMonth,
    getPreviousMonthKey,
    formatMonthName,
    convertMeterUnits,
    calculateGasBill,
    getParkHomeTips
  };
});
