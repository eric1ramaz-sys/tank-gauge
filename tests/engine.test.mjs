import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const GasEngine = require('../engine.js');

test('1. convertMeterUnits converts m3, ft3, and litres accurately', () => {
  const m3Res = GasEngine.convertMeterUnits(10, 'm3');
  assert.equal(m3Res.m3, 10);
  assert.equal(m3Res.litres, 36.4);
  assert.equal(m3Res.kwh, 257.7);

  const ft3Res = GasEngine.convertMeterUnits(100, 'ft3');
  assert.equal(ft3Res.m3, 2.83);
  assert.equal(ft3Res.litres, 10.3);

  const litRes = GasEngine.convertMeterUnits(36.4, 'litres');
  assert.equal(litRes.litres, 36.4);
  assert.equal(litRes.m3, 10);
});

test('2. calculateGasBill handles full-month December piped m3 reading with 5% UK VAT included', () => {
  const res = GasEngine.calculateGasBill({
    prev: 1400,
    pres: 1460,
    daysInMonth: 31,
    readingDays: 31,
    meterUnit: 'm3',
    priceMode: 'per_litre',
    unitPricePence: 62.0,
    standingPencePerDay: 23.0,
    monthIndex: 11
  });

  assert.equal(res.isValid, true);
  assert.equal(res.isLower, false);
  assert.equal(res.isPartialPeriod, false);
  assert.equal(res.meterUnitsUsed, 60);
  assert.equal(res.m3, 60);
  assert.equal(res.litres, 218.4);
  assert.equal(res.gasCostIncVat, 135.41);
  assert.equal(res.standingCostIncVat, 7.13);
  assert.equal(res.totalIncVat, 142.54);
  assert.equal(res.projectedMonthTotal, 142.54);
  assert.equal(res.includedVat, 6.79);
  assert.equal(res.usageBand.level, 'low');
});

test('3. calculateGasBill forecasts full month from a 7-day reading & uses seasonal annual weighting', () => {
  const res = GasEngine.calculateGasBill({
    prev: 1000,
    pres: 1020,
    daysInMonth: 31,
    readingDays: 7,
    meterUnit: 'm3',
    priceMode: 'per_litre',
    unitPricePence: 62.0,
    standingPencePerDay: 23.0,
    monthIndex: 11 // Dec weight 0.16
  });

  assert.equal(res.isValid, true);
  assert.equal(res.isPartialPeriod, true);
  assert.equal(res.effectiveDays, 7);
  assert.equal(res.monthDays, 31);
  assert.equal(res.gasCostIncVat, 45.14);
  assert.equal(res.standingCostIncVat, 1.61);
  assert.equal(res.totalIncVat, 46.75);
  assert.equal(res.projectedMonthTotal, 207.04);
  assert.equal(res.usageBand.level, 'typical');
  // Seasonal Dec weight (0.16) keeps annual guide realistic (~£1,333), not 12x winter (£2,484)
  assert.ok(res.estimatedAnnualTotal >= 1200 && res.estimatedAnnualTotal <= 1500);
});

test('4. calculateGasBill supports direct per_m3 pricing and flags lower readings safely', () => {
  const direct = GasEngine.calculateGasBill({
    prev: 500,
    pres: 540,
    daysInMonth: 30,
    readingDays: 30,
    meterUnit: 'm3',
    priceMode: 'per_m3',
    unitPricePence: 225.0,
    standingPencePerDay: 0,
    monthIndex: 10
  });
  assert.equal(direct.gasCostIncVat, 90);
  assert.equal(direct.standingCostIncVat, 0);
  assert.equal(direct.totalIncVat, 90);

  const invalid = GasEngine.calculateGasBill({
    prev: 1500,
    pres: 1450,
    daysInMonth: 30,
    readingDays: 30
  });
  assert.equal(invalid.isValid, false);
  assert.equal(invalid.isLower, true);
  assert.equal(invalid.totalIncVat, 0);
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
