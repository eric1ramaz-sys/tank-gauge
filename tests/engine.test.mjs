import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const GasEngine = require('../engine.js');

test('1. percentToDialAngle & default 30% reorder target work cleanly', () => {
  assert.equal(GasEngine.CONSTANTS.DEFAULT_REORDER_PCT, 30);
  assert.equal(GasEngine.percentToDialAngle(0), -135);
  assert.equal(GasEngine.percentToDialAngle(50), 0);
  assert.equal(GasEngine.percentToDialAngle(100), 135);
  assert.equal(GasEngine.percentToDialAngle(30), -54);
  assert.equal(GasEngine.percentToDialAngle(120), 135);
});

test('2. calculateTankBill computes full-month December cost for 75% -> 60% on 2,000 L tank with 30% target', () => {
  const res = GasEngine.calculateTankBill({
    prevPct: 75,
    presPct: 60,
    tankCapacityLitres: 2000,
    daysInMonth: 31,
    readingDays: 31,
    unitPricePence: 62.0,
    standingPencePerDay: 23.0,
    monthIndex: 11,
    anchorDate: '2026-12-02'
  });

  assert.equal(res.isValid, true);
  assert.equal(res.isRefill, false);
  assert.equal(res.isLowTank, false);
  assert.equal(res.pctUsed, 15);
  assert.equal(res.litresUsed, 300);
  assert.equal(res.litresRemaining, 1200);
  assert.equal(res.gasCostIncVat, 186);
  assert.equal(res.standingCostIncVat, 7.13);
  assert.equal(res.totalIncVat, 193.13);
  assert.equal(res.projectedMonthTotal, 193.13);
  assert.equal(res.includedVat, 9.2);
  // 30% left to go: (60 - 30) / (15 / 31) = 62 days
  assert.equal(res.daysUntilReorder, 62);
  assert.equal(res.reorderDateIso, '2027-02-02');
  assert.equal(res.usageBand.level, 'typical');
});

test('3. daysBetweenDates & multi-month Since Last Refill date range (Aug 23 -> Dec 2, 101 days, 1,410 L tank)', () => {
  assert.equal(GasEngine.daysBetweenDates('2026-08-23', '2026-12-02'), 101);
  assert.equal(GasEngine.daysBetweenDates('2026-12-02', '2026-08-23'), null);
  assert.equal(GasEngine.daysBetweenDates('2026-12-02', '2026-12-02'), null);
  assert.equal(GasEngine.formatShortDate('2026-08-23'), '23 Aug 2026');
  assert.equal(GasEngine.addDaysToIso('2026-12-02', 30), '2027-01-01');

  const spanW = GasEngine.computeSpanSeasonalWeight('2026-08-23', '2026-12-02');
  assert.ok(spanW > 0.25 && spanW < 0.32, `Unexpected spanWeight ${spanW}`);

  const res = GasEngine.calculateTankBill({
    prevPct: 85,
    presPct: 45,
    tankCapacityLitres: 1410,
    daysInMonth: 31,
    startDate: '2026-08-23',
    endDate: '2026-12-02',
    unitPricePence: 62.0,
    standingPencePerDay: 23.0,
    monthIndex: 11
  });

  assert.equal(res.isValid, true);
  assert.equal(res.isDateRange, true);
  assert.equal(res.invalidDateRange, false);
  assert.equal(res.effectiveDays, 101);
  assert.equal(res.pctUsed, 40);
  assert.equal(res.litresUsed, 564);
  assert.equal(res.litresRemaining, 635);
  assert.equal(res.gasCostIncVat, 349.68);
  assert.equal(res.standingCostIncVat, 23.23);
  assert.equal(res.totalIncVat, 372.91);
  assert.equal(res.isPartialPeriod, true);
  assert.ok(res.projectedMonthTotal > 110 && res.projectedMonthTotal < 120);
  // (45 - 30) / (40 / 101) = 38 days from Dec 2 -> 2027-01-09
  assert.equal(res.daysUntilReorder, 38);
  assert.equal(res.reorderDateIso, '2027-01-09');
});

test('4. calculateTankBill flags invalid date ranges, refills, and low tank <= 30%', () => {
  const badDates = GasEngine.calculateTankBill({
    prevPct: 85,
    presPct: 50,
    startDate: '2026-12-05',
    endDate: '2026-12-02'
  });
  assert.equal(badDates.isValid, false);
  assert.equal(badDates.invalidDateRange, true);

  const refill = GasEngine.calculateTankBill({
    prevPct: 24,
    presPct: 85,
    tankCapacityLitres: 2000,
    daysInMonth: 30,
    readingDays: 30
  });
  assert.equal(refill.isValid, false);
  assert.equal(refill.isRefill, true);
  assert.equal(refill.litresRemaining, 1700);
  assert.equal(refill.isLowTank, false);

  const low = GasEngine.calculateTankBill({
    prevPct: 50,
    presPct: 30,
    tankCapacityLitres: 2000,
    daysInMonth: 30,
    readingDays: 30
  });
  assert.equal(low.isValid, true);
  assert.equal(low.isLowTank, true);
  assert.equal(low.daysUntilReorder, 0);
  assert.equal(low.reorderDateIso, null);
});

test('5. getParkHomeTips calculates savings and tracks ticked tips cleanly', () => {
  const tips = GasEngine.getParkHomeTips(1500, {
    lower_boiler_temp: true,
    thermostat_1c: true
  });

  assert.equal(tips.baseAnnualSpend, 1500);
  assert.equal(tips.quickWins.length, 3);
  assert.equal(tips.lowCost.length, 2);
  assert.equal(tips.grants.length, 1);
  assert.equal(tips.savedSoFar, 120 + 135);
  assert.equal(tips.totalPotential, tips.savedSoFar + tips.remainingPotential);
  assert.equal(tips.grants[0].phone, '0808 808 2282');
});

test('6. date helpers handle month boundaries accurately', () => {
  assert.equal(GasEngine.getDaysInMonth('2026-02'), 28);
  assert.equal(GasEngine.getDaysInMonth('2026-12'), 31);
  assert.equal(GasEngine.getPreviousMonthKey('2026-01'), '2025-12');
  assert.equal(GasEngine.formatMonthName('2026-12'), 'December 2026');
});
