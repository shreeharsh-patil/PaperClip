const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const INTEGER = /^[+-]?\d+$/;

export function numberInput(raw: string, label: string, min: number, max: number) {
  const value = raw.trim();
  const num = Number(value);
  if (value.length > 30 || !DECIMAL.test(value) || !Number.isFinite(num) || num < min || num > max) {
    throw new Error(`${label} must be a number between ${min} and ${max}.`);
  }
  return num;
}

export function intInput(raw: string, label: string, min: number, max: number) {
  if (!INTEGER.test(raw.trim())) throw new Error(`${label} must be a whole number.`);
  return numberInput(raw, label, min, max);
}

export function minorUnits(raw: string, label: string, max: number) {
  const input = raw.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(input) || input.length > 16) {
    throw new Error(`${label} needs up to two decimal places and cannot be negative.`);
  }
  const [whole, fraction = ''] = input.split('.');
  const units = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (units > BigInt(max) * 100n) throw new Error(`${label} must be at most ${max}.`);
  return units;
}

export function fixedUnits(units: bigint) {
  return `${units / 100n}.${(units % 100n).toString().padStart(2, '0')}`;
}

export function loanPayment(principal: number, annualRate: number, months: number) {
  const rate = annualRate / 1200;
  const payment = rate === 0 ? principal / months : principal * rate / -Math.expm1(-months * Math.log1p(rate));
  const total = payment * months;
  return { payment, total, interest: Math.max(0, total - principal) };
}

export function compoundGrowth(principal: number, annualRate: number, years: number, frequency: number) {
  const periods = years * frequency;
  const rounded = Math.round(periods);
  if (Math.abs(periods - rounded) > 1e-8) throw new Error('Duration must contain an exact number of compounding periods.');
  const interest = principal * Math.expm1(rounded * Math.log1p(annualRate / (100 * frequency)));
  const total = principal + interest;
  return { total, interest };
}

function percentOf(amount: bigint, basisPoints: bigint) {
  return (amount * basisPoints + 5000n) / 10000n;
}

export function discount(amount: bigint, percentage: bigint) {
  const saving = percentOf(amount, percentage);
  return { total: amount - saving, saving };
}

export function splitBill(amount: bigint, percentage: bigint, people: bigint) {
  const tip = percentOf(amount, percentage);
  const total = amount + tip;
  return { tip, total, share: total / people, extraShares: total % people };
}

function abs(value: bigint) { return value < 0n ? -value : value; }

export function gcd(a: bigint, b: bigint) {
  a = abs(a); b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

export function bigIntInput(raw: string, label: string) {
  const value = raw.trim();
  if (value.replace(/^[+-]/, '').length > 80 || !INTEGER.test(value)) {
    throw new Error(`${label} must be a signed integer of at most 80 digits.`);
  }
  return BigInt(value);
}

export function simplifyRatio(a: bigint, b: bigint) {
  if (a < 0n || b < 0n || (a === 0n && b === 0n)) throw new Error('Enter two non-negative terms, at least one greater than zero.');
  const divisor = gcd(a, b);
  return { a: a / divisor, b: b / divisor, divisor };
}

export type FractionOp = '+' | '-' | '*' | '/';
export function fraction(a: bigint, b: bigint, c: bigint, d: bigint, op: FractionOp) {
  if (b === 0n || d === 0n) throw new Error('A fraction denominator cannot be zero.');
  let top: bigint, bottom: bigint;
  switch (op) {
    case '+': top = a * d + c * b; bottom = b * d; break;
    case '-': top = a * d - c * b; bottom = b * d; break;
    case '*': top = a * c; bottom = b * d; break;
    case '/':
      if (c === 0n) throw new Error('Cannot divide by zero.');
      top = a * d; bottom = b * c; break;
    default: throw new Error('Choose a supported arithmetic operation.');
  }
  if (bottom < 0n) { top = -top; bottom = -bottom; }
  const divisor = gcd(top, bottom);
  return { numerator: top / divisor, denominator: bottom / divisor };
}

export function convertBase(raw: string, from: number, to: number) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 2 || from > 36 || to < 2 || to > 36) {
    throw new Error('Numeral bases must be whole numbers from 2 to 36.');
  }
  const number = raw.trim();
  if (!/^[+-]?[0-9a-z]+$/i.test(number) || number.length > 257) {
    throw new Error('Enter at most 256 digits (0–9 or A–Z), with an optional sign and no spaces or prefix.');
  }
  const negative = number[0] === '-';
  const digits = number.replace(/^[+-]/, '').toLowerCase();
  if (digits.length > 256) throw new Error('Enter at most 256 digits.');
  let value = 0n;
  for (const char of digits) {
    const digit = '0123456789abcdefghijklmnopqrstuvwxyz'.indexOf(char);
    if (digit >= from) throw new Error(`A digit is not valid in base ${from}.`);
    value = value * BigInt(from) + BigInt(digit);
  }
  return (negative ? -value : value).toString(to).toUpperCase();
}

const DAY_MS = 86_400_000;
export function civilDate(raw: string) {
  if (!/^(?:[1-9]\d{3}|0[1-9]\d{2}|00[1-9]\d|000[1-9])-\d{2}-\d{2}$/.test(raw)) {
    throw new Error('Choose a valid calendar date from years 0001 to 9999.');
  }
  const date = new Date(`${raw}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== raw) throw new Error('Choose a valid calendar date.');
  return date.getTime() / DAY_MS;
}

export function dateDifference(start: string, end: string) {
  return civilDate(end) - civilDate(start);
}

export function workingDays(start: string, end: string, includeEnd: boolean) {
  const first = civilDate(start);
  const last = civilDate(end);
  if (last < first) throw new Error('End date must be on or after the start date.');
  const days = last - first + Number(includeEnd);
  let weekdays = Math.floor(days / 7) * 5;
  for (let offset = 0; offset < days % 7; offset++) {
    const normalized = ((first + offset + 3) % 7 + 7) % 7; // Mon=0; 1970-01-01 was Thu.
    if (normalized < 5) weekdays++;
  }
  return { days, weekdays, weekend: days - weekdays };
}

export function weightedAverage(values: readonly number[], weights: readonly number[]) {
  if (!values.length || values.length !== weights.length || values.length > 100) {
    throw new Error('Enter 1–100 values with exactly one weight per value.');
  }
  let numerator = 0, total = 0;
  values.forEach((value, index) => {
    const weight = weights[index]!;
    if (!Number.isFinite(value) || !Number.isFinite(weight) || weight < 0) throw new Error('Values must be finite and weights non-negative.');
    numerator += value * weight;
    total += weight;
  });
  if (total === 0) throw new Error('At least one weight must be larger than zero.');
  return { average: numerator / total, totalWeight: total };
}

export function listInput(raw: string, label: string, minimum: number) {
  if (raw.length > 3100) throw new Error('Use at most 100 short numeric values.');
  const values = raw.trim().split(/(?:\s*,\s*|\s+)/);
  if (values.length > 100) throw new Error('Use at most 100 numbers.');
  return values.map((value, index) => numberInput(value, `${label} ${index + 1}`, minimum, 1e12));
}
