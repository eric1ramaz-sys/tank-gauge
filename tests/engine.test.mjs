import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const GasEngine = require('../engine.js');

test('1. percentToDialAngle maps 0%, 50%, 100% cleanly', () => {
  assert.equal(GasEngine.percentToDialAngle(0), -135);
  assert.equal(GasEngine.percentToDialAngle(50), 0);
  assert.equal(GasEngine.percentToDialAngle(100), 135);
  assert.equal(GasEngine.percentToDialAngle(25), -67.5);
  assert.equal(GasEngine.percentToDialAngle(120), 135);
});

test('2. calculateTankBill computes full-month December cost for 75% -> 60% on 2,000 L tank', () => {
  const res = GasEngine.calculateTankBill({
    prevPct: 75,
    presPct: 60,
    tankCapacityLitres: 2000,
    daysInMonth: 31,
    readingDays: 31,
    unitPricePence: 62.0,
    standingPencePerDay: 23.0,
    monthIndex: 11,
    reorderPct: 25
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
  assert.equal(res.daysUntilReorder, 72);
  assert.equal(res.usageBand.level, 'typical');
});

test('3. calculateTankBill forecasts full month from a 7-day reading & uses seasonal annual weighting', () => {
  const res = GasEngine.calculateTankBill({
    prevPct: 75,
    presPct: 70,
    tankCapacityLitres: 2000,
    daysInMonth: 31,
    readingDays: 7,
    unitPricePence: 62.0,
    standingPencePerDay: 23.0,
    monthIndex: 11,
    reorderPct: 25
  });

  assert.equal(res.isValid, true);
  assert.equal(res.isPartialPeriod, true);
  assert.equal(res.pctUsed, 5);
  assert.equal(res.litresUsed, 100);
  assert.equal(res.gasCostIncVat, 62);
  assert.equal(res.standingCostIncVat, 1.61);
  assert.equal(res.totalIncVat, 63.61);
  // 62 / 7 * 31 = 274.57 + 7.13 = 281.70
  assert.equal(res.projectedMonthTotal, 281.7);
  assert.equal(res.usageBand.level, 'high');
  assert.ok(res.estimatedAnnualTotal >= 1650 && res.estimatedAnnualTotal <= 1900);
});

test('4. calculateTankBill detects refill when today % > previous % and flags low tank <= reorderPct', () => {
  const refill = GasEngine.calculateTankBill({
    prevPct: 24,
    presPct: 80,
    tankCapacityLitres: 2000,
    daysInMonth: 30,
    readingDays: 30,
    reorderPct: 25
  });
  assert.equal(refill.isValid, false);
  assert.equal(refill.isRefill, true);
  assert.equal(refill.litresRemaining, 1600);
  assert.equal(refill.isLowTank, false);

  const low = GasEngine.calculateTankBill({
    prevPct: 40,
    presPct: 20,
    tankCapacityLitres: 2000,
    daysInMonth: 30,
    readingDays: 30,
    reorderPct: 25
  });
  assert.equal(low.isValid, true);
  assert.equal(low.isLowTank, true);
  assert.equal(low.daysUntilReorder, 0);
  assert.equal(low.litresRemaining, 400);

  const badRange = GasEngine.calculateTankBill({
    prevPct: 110,
    presPct: 50,
    daysInMonth: 30,
    readingDays: 30
  });
  assert.equal(badRange.isValid, false);
  assert.equal(badRange.outOfRange, true);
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
