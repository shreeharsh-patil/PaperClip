export const MAX_GRADE_ROWS = 60;
const UNIT = 1000n;
const MAX_CREDIT = 1000n * UNIT;

export type GradeRow = { points: string; credits: string };
export type GradeScale = '4' | '10';

function decimals(value: string): bigint | undefined {
  const match = /^(\d{1,4})(?:\.(\d{1,3}))?$/.exec(value.trim());
  return match ? BigInt(match[1]) * UNIT + BigInt((match[2] ?? '').padEnd(3, '0')) : undefined;
}

function print(value: bigint, places: number) {
  const divisor = 10n ** BigInt(places);
  return (value / divisor) + '.' + (value % divisor).toString().padStart(places, '0');
}

export function calculateGradeAverage(rows: readonly GradeRow[], scale: GradeScale) {
  if (scale !== '4' && scale !== '10') throw new Error('Choose a 4-point or 10-point scale.');
  if (rows.length > MAX_GRADE_ROWS) throw new Error('Enter up to ' + MAX_GRADE_ROWS + ' rows.');
  const limit = BigInt(scale) * UNIT;
  let credits = 0n;
  let qualityPoints = 0n;
  let includedRows = 0;
  for (const [index, row] of rows.entries()) {
    if (!row.points.trim() && !row.credits.trim()) continue;
    const points = decimals(row.points);
    const weight = decimals(row.credits);
    if (points === undefined || points > limit) {
      throw new Error('Row ' + (index + 1) + ': enter grade points from 0 to ' + scale + ' (up to 3 decimals).');
    }
    if (weight === undefined || weight === 0n || weight > MAX_CREDIT) {
      throw new Error('Row ' + (index + 1) + ': enter positive credits up to 1,000 (up to 3 decimals).');
    }
    credits += weight;
    qualityPoints += points * weight;
    includedRows++;
  }
  if (credits === 0n) throw new Error('Enter grade points and credits in at least one row.');
  const divisor = credits * 10n;
  const roundedHundredths = (2n * qualityPoints + divisor) / (2n * divisor);
  return {
    average: print(roundedHundredths, 2),
    credits: print(credits, 3).replace(/0+$/, '').replace(/\.$/, ''),
    includedRows,
  };
}
