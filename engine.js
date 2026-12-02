/**
 * Hallforest Gas — Core Engine (Pure Logic)
 * Built for bulk LPG tank round % dials, refill date spans, monthly forecasts, and Park Home saving tips.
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

  const DAY_MS = 86400000;

  const CONSTANTS = Object.freeze({
    KWH_PER_LITRE_LPG: 7.08,
    UK_VAT_RATE: 0.05,
    DEFAULT_TANK_CAPACITY_LITRES: 2000,
    STANDARD_TANKS: Object.freeze([1200, 1410, 2000, 2200, 2400, 4000]),
    DEFAULT_PPL_INC_VAT: 62.0,
    DEFAULT_STANDING_PENCE_PER_DAY: 23.0,
    DEFAULT_REORDER_PCT: 30,
    DEFAULT_ANNUAL_BASELINE_GBP: 1450,
    // Typical Scottish heating demand curve (Jan=0 .. Dec=11, sums to 1.00)
    SCOTLAND_MONTHLY_WEIGHTS: Object.freeze([
      0.15, 0.13, 0.11, 0.07, 0.04, 0.025,
      0.02, 0.025, 0.045, 0.09, 0.135, 0.16
    ]),
    MONTH_NAMES: Object.freeze([
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ]),
    SHORT_MONTH_NAMES: Object.freeze([
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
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

  function parseIsoDateUtcMs(dateStr) {
    const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const y = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10);
    const d = parseInt(m[3], 10);
    const ms = Date.UTC(y, mo - 1, d);
    const check = new Date(ms);
    if (
      check.getUTCFullYear() !== y ||
      check.getUTCMonth() !== mo - 1 ||
      check.getUTCDate() !== d
    ) {
      return null;
    }
    return ms;
  }

  function daysBetweenDates(startDateStr, endDateStr) {
    const startMs = parseIsoDateUtcMs(startDateStr);
    const endMs = parseIsoDateUtcMs(endDateStr);
    if (startMs === null || endMs === null || endMs <= startMs) return null;
    return Math.round((endMs - startMs) / DAY_MS);
  }

  function addDaysToIso(dateStr, daysToAdd) {
    const ms = parseIsoDateUtcMs(dateStr);
    if (ms === null || !Number.isFinite(Number(daysToAdd))) return null;
    const target = new Date(ms + Math.round(Number(daysToAdd)) * DAY_MS);
    return target.toISOString().slice(0, 10);
  }

  function formatShortDate(dateStr) {
    const ms = parseIsoDateUtcMs(dateStr);
    if (ms === null) return String(dateStr || '');
    const d = new Date(ms);
    return `${d.getUTCDate()} ${CONSTANTS.SHORT_MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }

  function computeSpanSeasonalWeight(startDateStr, endDateStr) {
    const startMs = parseIsoDateUtcMs(startDateStr);
    const endMs = parseIsoDateUtcMs(endDateStr);
    if (startMs === null || endMs === null || endMs <= startMs) return 1 / 12;

    const totalDays = Math.round((endMs - startMs) / DAY_MS);
    const walkedDays = Math.min(totalDays, 365);
    let weightSum = 0;

    for (let i = 0; i < walkedDays; i++) {
      const dt = new Date(startMs + i * DAY_MS);
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth();
      const daysInThisMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      weightSum += (CONSTANTS.SCOTLAND_MONTHLY_WEIGHTS[m] || (1 / 12)) / daysInThisMonth;
    }

    if (totalDays > 365) {
      weightSum = weightSum * (totalDays / 365);
    }
    return Math.max(0.005, Math.round(weightSum * 10000) / 10000);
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

  function percentToDialAngle(pct) {
    const p = clamp(Number(pct) || 0, 0, 100);
    return round1(-135 + (p / 100) * 270);
  }

  function calculateTankBill(params) {
    const p = params || {};
    const prevPct = p.prevPct;
    const presPct = p.presPct;
    const tankCapacityLitres = Math.max(
      100,
      Number(p.tankCapacityLitres) || CONSTANTS.DEFAULT_TANK_CAPACITY_LITRES
    );
    const unitPricePence = p.unitPricePence !== undefined && Number.isFinite(Number(p.unitPricePence))
      ? Math.max(0, Number(p.unitPricePence))
      : CONSTANTS.DEFAULT_PPL_INC_VAT;
    const standingPencePerDay = p.standingPencePerDay !== undefined && Number.isFinite(Number(p.standingPencePerDay))
      ? Math.max(0, Number(p.standingPencePerDay))
      : CONSTANTS.DEFAULT_STANDING_PENCE_PER_DAY;
    const reorderPct = p.reorderPct !== undefined && Number.isFinite(Number(p.reorderPct))
      ? clamp(Number(p.reorderPct), 5, 50)
      : CONSTANTS.DEFAULT_REORDER_PCT;
    const monthDays = clamp(parseInt(p.daysInMonth, 10) || 30, 28, 31);
    const monthIndex = Number.isInteger(p.monthIndex) && p.monthIndex >= 0 && p.monthIndex <= 11
      ? p.monthIndex
      : 11;

    const hasDateInputs = Boolean(p.startDate || p.endDate);
    let isDateRange = false;
    let invalidDateRange = false;
    let effectiveDays = Math.max(1, parseInt(p.readingDays, 10) || monthDays);

    if (hasDateInputs) {
      const dateDays = daysBetweenDates(p.startDate, p.endDate);
      if (dateDays === null || dateDays < 1) {
        invalidDateRange = true;
      } else {
        isDateRange = true;
        effectiveDays = dateDays;
      }
    }

    const hasPrev = prevPct !== null && prevPct !== '' && Number.isFinite(Number(prevPct));
    const hasPres = presPct !== null && presPct !== '' && Number.isFinite(Number(presPct));
    const prevNum = hasPrev ? Number(prevPct) : null;
    const presNum = hasPres ? Number(presPct) : null;

    const hasBoth = hasPrev && hasPres;
    const outOfRange = (hasPrev && (prevNum < 0 || prevNum > 100)) ||
      (hasPres && (presNum < 0 || presNum > 100));
    const isRefill = hasBoth && !outOfRange && presNum > prevNum;
    const isLowTank = hasPres && !outOfRange && presNum >= 0 && presNum <= reorderPct;
    const isValid = hasBoth && !outOfRange && !isRefill && !invalidDateRange;

    if (!isValid) {
      return {
        isValid: false,
        outOfRange,
        isRefill,
        isLowTank,
        isDateRange,
        invalidDateRange,
        effectiveDays,
        monthDays,
        tankCapacityLitres,
        reorderPct,
        pctUsed: 0,
        litresUsed: 0,
        kwhUsed: 0,
        litresRemaining: hasPres && !outOfRange ? Math.round((presNum / 100) * tankCapacityLitres) : null,
        gasCostIncVat: 0,
        standingCostIncVat: 0,
        totalIncVat: 0,
        includedVat: 0,
        dailyCost: 0,
        dailyLitres: 0,
        daysUntilReorder: null,
        reorderDateIso: null,
        isPartialPeriod: effectiveDays !== monthDays,
        projectedMonthTotal: 0,
        projectedMonthLitres: 0,
        estimatedAnnualTotal: CONSTANTS.DEFAULT_ANNUAL_BASELINE_GBP,
        usageBand: null
      };
    }

    const pctUsed = round1(prevNum - presNum);
    const litresUsed = round1((pctUsed / 100) * tankCapacityLitres);
    const kwhUsed = round1(litresUsed * CONSTANTS.KWH_PER_LITRE_LPG);
    const litresRemaining = Math.round((presNum / 100) * tankCapacityLitres);

    const gasCostIncVat = round2(litresUsed * (unitPricePence / 100));
    const standingCostIncVat = round2(effectiveDays * (standingPencePerDay / 100));
    const totalIncVat = round2(gasCostIncVat + standingCostIncVat);
    const includedVat = round2(totalIncVat - totalIncVat / (1 + CONSTANTS.UK_VAT_RATE));

    const dailyCost = round2(totalIncVat / effectiveDays);
    const dailyGasCost = gasCostIncVat / effectiveDays;
    const dailyLitres = round1(litresUsed / effectiveDays);
    const dailyPct = pctUsed / effectiveDays;

    let daysUntilReorder = null;
    if (presNum <= reorderPct) {
      daysUntilReorder = 0;
    } else if (dailyPct > 0) {
      daysUntilReorder = Math.max(0, Math.round((presNum - reorderPct) / dailyPct));
    }

    const anchorIso = p.endDate || p.anchorDate || null;
    const reorderDateIso = (daysUntilReorder !== null && daysUntilReorder > 0 && anchorIso)
      ? addDaysToIso(anchorIso, daysUntilReorder)
      : null;

    const isPartialPeriod = effectiveDays !== monthDays;
    const projectedMonthGasCost = round2(dailyGasCost * monthDays);
    const projectedMonthStanding = round2(monthDays * (standingPencePerDay / 100));
    const projectedMonthTotal = isPartialPeriod
      ? round2(projectedMonthGasCost + projectedMonthStanding)
      : totalIncVat;
    const projectedMonthLitres = round1((litresUsed / effectiveDays) * monthDays);

    const annualStanding = round2(365 * (standingPencePerDay / 100));
    let annualGasCost = 0;
    let expectedComparisonCost = 0;
    let actualComparisonCost = 0;

    if (isDateRange) {
      const spanWeight = computeSpanSeasonalWeight(p.startDate, p.endDate);
      annualGasCost = gasCostIncVat > 0 ? round2(gasCostIncVat / spanWeight) : 0;
      expectedComparisonCost = round2((CONSTANTS.DEFAULT_ANNUAL_BASELINE_GBP - 84) * spanWeight + (effectiveDays * 0.23));
      actualComparisonCost = totalIncVat;
    } else {
      const weight = CONSTANTS.SCOTLAND_MONTHLY_WEIGHTS[monthIndex] || (1 / 12);
      annualGasCost = projectedMonthGasCost > 0 ? round2(projectedMonthGasCost / weight) : 0;
      expectedComparisonCost = round2((CONSTANTS.DEFAULT_ANNUAL_BASELINE_GBP - 84) * weight + (monthDays * 0.23));
      actualComparisonCost = projectedMonthTotal;
    }

    const estimatedAnnualTotal = annualGasCost === 0
      ? Math.round(annualStanding)
      : Math.round(clamp(annualGasCost + annualStanding, annualStanding, 12000));

    const ratio = expectedComparisonCost > 0 ? actualComparisonCost / expectedComparisonCost : 1;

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
        summary: 'Right around normal Aberdeenshire park home usage for this period.'
      };
    } else {
      usageBand = {
        level: 'high',
        badge: '🟠 Higher than typical',
        summary: 'Higher than average for this period — the quick tips below can help cut costs.'
      };
    }

    return {
      isValid: true,
      outOfRange: false,
      isRefill: false,
      isLowTank,
      isDateRange,
      invalidDateRange: false,
      effectiveDays,
      monthDays,
      tankCapacityLitres,
      reorderPct,
      pctUsed,
      litresUsed,
      kwhUsed,
      litresRemaining,
      gasCostIncVat,
      standingCostIncVat,
      totalIncVat,
      includedVat,
      dailyCost,
      dailyLitres,
      daysUntilReorder,
      reorderDateIso,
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
    daysBetweenDates,
    addDaysToIso,
    formatShortDate,
    computeSpanSeasonalWeight,
    getDaysInMonth,
    getPreviousMonthKey,
    formatMonthName,
    percentToDialAngle,
    calculateTankBill,
    getParkHomeTips
  };
});
