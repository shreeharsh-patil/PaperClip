// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { calculatorSpecs } from './MathBatchTool';
import {
  civilDate, compoundGrowth, convertBase, dateDifference, discount, fraction, listInput, loanPayment, minorUnits,
  simplifyRatio, splitBill, weightedAverage, workingDays,
} from './math-core';
import manifest from './tools.json';

describe('local calculators', () => {
  it('amortizes a fixed-rate loan and handles an interest-free term', () => {
    expect(loanPayment(100000, 12, 12).payment).toBeCloseTo(8884.8788678, 6);
    expect(loanPayment(1200, 0, 12)).toEqual({ payment: 100, total: 1200, interest: 0 });
  });
  it('compounds annually and monthly and rejects incomplete periods', () => {
    expect(compoundGrowth(1000, 10, 2, 1).total).toBeCloseTo(1210, 8);
    expect(compoundGrowth(1000, 12, 1, 12).total).toBeCloseTo(1126.82503, 5);
    expect(() => compoundGrowth(1000, 5, 0.5, 1)).toThrow(/exact number/);
  });
  it('rounds a discount to the nearest hundredth before subtracting', () => {
    expect(discount(12000n, 2500n)).toEqual({ total: 9000n, saving: 3000n });
    expect(discount(1n, 5000n)).toEqual({ total: 0n, saving: 1n });
    expect(() => minorUnits('1.001', 'Price', 100)).toThrow(/two decimal/);
  });
  it('calculates a restaurant tip and reconciles the remaining minor units', () => {
    expect(splitBill(4800n, 2000n, 3n)).toEqual({ tip: 960n, total: 5760n, share: 1920n, extraShares: 0n });
    expect(splitBill(1000n, 0n, 3n)).toEqual({ tip: 0n, total: 1000n, share: 333n, extraShares: 1n });
  });
  it('reduces integer ratios including zero, but never 0:0', () => {
    expect(simplifyRatio(84n, 36n)).toEqual({ a: 7n, b: 3n, divisor: 12n });
    expect(simplifyRatio(0n, 9n)).toEqual({ a: 0n, b: 1n, divisor: 9n });
    expect(() => simplifyRatio(0n, 0n)).toThrow(/greater than zero/);
  });
  it('keeps all four fraction operations exact and validates denominators', () => {
    expect(fraction(2n, 3n, 3n, 4n, '+')).toEqual({ numerator: 17n, denominator: 12n });
    expect(fraction(2n, 3n, 3n, 4n, '-')).toEqual({ numerator: -1n, denominator: 12n });
    expect(fraction(2n, -3n, 3n, 4n, '*')).toEqual({ numerator: -1n, denominator: 2n });
    expect(fraction(2n, 3n, 3n, 4n, '/')).toEqual({ numerator: 8n, denominator: 9n });
    expect(() => fraction(1n, 2n, 0n, 1n, '/')).toThrow(/zero/);
  });
  it('converts large and signed numbers without Number precision loss', () => {
    expect(convertBase('-101101', 2, 16)).toBe('-2D');
    const large = '9007199254740992312345678';
    expect(convertBase(convertBase(large, 10, 36), 36, 10)).toBe(large);
    expect(() => convertBase('2', 2, 10)).toThrow(/valid in base/);
  });
  it('calculates signed civil-day differences through leap day', () => {
    expect(dateDifference('2024-02-28', '2024-03-01')).toBe(2);
    expect(dateDifference('2024-03-01', '2024-02-28')).toBe(-2);
    expect(dateDifference('2024-03-01', '2024-03-01')).toBe(0);
    expect(() => civilDate('2023-02-29')).toThrow(/valid calendar date/);
  });
  it('counts weekdays across weekends with a clear endpoint convention', () => {
    expect(workingDays('2026-01-09', '2026-01-12', true)).toEqual({ weekdays: 2, weekend: 2, days: 4 });
    expect(workingDays('2026-01-09', '2026-01-12', false)).toEqual({ weekdays: 1, weekend: 2, days: 3 });
    expect(workingDays('1969-12-27', '1970-01-02', true).weekdays).toBe(5);
  });
  it('uses the individual weights and rejects incomplete or all-zero weights', () => {
    expect(weightedAverage(listInput('70, 80 95', 'Value', 0), listInput('2, 3, 5', 'Weight', 0))).toEqual({ average: 85.5, totalWeight: 10 });
    expect(() => weightedAverage([1, 2], [1])).toThrow(/one weight/);
    expect(() => weightedAverage([1, 2], [0, 0])).toThrow(/larger than zero/);
  });
  it('registers every route and computes a populated output from each example', () => {
    expect(Object.keys(calculatorSpecs).sort()).toEqual(manifest.map(row => row.id).sort());
    for (const spec of Object.values(calculatorSpecs)) {
      const output = spec.evaluate(Object.fromEntries(spec.fields.map(row => [row.key, row.value])));
      expect(output.length).toBeGreaterThan(0);
      expect(output.every(([label, value]) => label.length && value.length)).toBe(true);
    }
  });
});
