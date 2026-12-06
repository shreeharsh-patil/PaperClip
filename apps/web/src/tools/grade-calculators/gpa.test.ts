import { describe, expect, it } from 'vitest';
import { calculateGradeAverage, MAX_GRADE_ROWS } from './gpa';
const row = (points: string, credits: string) => ({ points, credits });

describe('calculateGradeAverage', () => {
  it('weights courses by credits, not by row count, and ignores wholly blank rows', () => {
    expect(calculateGradeAverage([row('10', '4'), row('7', '2'), row('', '')], '10'))
      .toEqual({ average: '9.00', credits: '6', includedRows: 2 });
  });
  it('weights semester averages and keeps partial credits', () => {
    expect(calculateGradeAverage([row('3.6', '20'), row('3.2', '10.5')], '4'))
      .toEqual({ average: '3.46', credits: '30.5', includedRows: 2 });
  });
  it('rounds exact ties upward and includes failing zero grades', () => {
    expect(calculateGradeAverage([row('2.675', '3')], '4').average).toBe('2.68');
    expect(calculateGradeAverage([row('0', '3'), row('4', '3')], '4').average).toBe('2.00');
  });
  it('rejects over-scale points, invalid decimals, non-positive credits, and incomplete rows', () => {
    expect(() => calculateGradeAverage([row('4.001', '1')], '4')).toThrow('grade points');
    expect(() => calculateGradeAverage([row('1e0', '1')], '10')).toThrow('grade points');
    expect(() => calculateGradeAverage([row('5', '0')], '10')).toThrow('positive credits');
    expect(() => calculateGradeAverage([row('5', '')], '10')).toThrow('positive credits');
    expect(() => calculateGradeAverage([row('', '1')], '10')).toThrow('grade points');
    expect(() => calculateGradeAverage([row('1', '0.0001')], '10')).toThrow('positive credits');
  });
  it('requires a grade and bounds the number of rows', () => {
    expect(() => calculateGradeAverage([row(' ', '')], '10')).toThrow('at least one row');
    expect(() => calculateGradeAverage(Array.from({ length: MAX_GRADE_ROWS + 1 }, () => row('1', '1')), '4')).toThrow('up to');
  });
});
