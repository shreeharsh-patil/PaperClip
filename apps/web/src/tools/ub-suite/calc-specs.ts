// Declarative calculators: each tool has its own named inputs, validation and formula.
import { calcGstVat, calcSalary, integerToWords, roundMoney } from '../business-batch/business-core'
import { gcd, intInput, loanPayment, minorUnits, fixedUnits, splitBill } from '../math-batch/math-core'
import { allZones, breakdown, clockText, durationSeconds, isoWeek, localZone, offsetAt, offsetText, parseWall, relative, resolveWall, wallAt, wallText } from './time-core'

export type Values = Record<string, string>
export type Field = {
  key: string; label: string; value: string | (() => string)
  kind?: 'number' | 'signed' | 'text' | 'date' | 'datetime-local' | 'list'
  choices?: readonly (readonly [string, string])[] | (() => readonly (readonly [string, string])[])
  when?: (v: Values) => boolean
}
export type Output = { rows: [string, string][]; note?: string; long?: [string, string] }
export type Spec = { fields: Field[]; note?: string; live?: boolean; compute: (v: Values, now: number) => Output }

export const f = (key: string, label: string, value: Field['value'], kind: Field['kind'] = 'number'): Field => ({ key, label, value, kind })
export const pick = (key: string, label: string, value: Field['value'], choices: Field['choices']): Field => ({ key, label, value, choices })

export function number(v: Values, key: string, label: string, min = -1e15, max = 1e15): number {
  const raw = (v[key] ?? '').trim()
  if (!raw) throw new Error(`Enter ${label}.`)
  const plain = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(raw) ? raw.replace(/,/g, '') : raw
  const n = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(plain) ? Number(plain) : NaN
  if (!Number.isFinite(n)) throw new Error(`${cap(label)} must be a number.`)
  if (n < min || n > max) throw new Error(min >= 0 && n < 0 ? `${cap(label)} cannot be negative.` : `${cap(label)} must be between ${plainNumber(min)} and ${plainNumber(max)}.`)
  return n
}
export function positive(v: Values, key: string, label: string, max = 1e15) {
  const n = number(v, key, label, 0, max)
  if (n === 0) throw new Error(`${cap(label)} must be greater than zero.`)
  return n
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const months = (v: Values, key: string, label: string) => {
  const n = positive(v, key, label, 100) * 12
  if (Math.abs(n - Math.round(n)) > 1e-6) throw new Error(`${cap(label)} must come to a whole number of months.`)
  return Math.round(n)
}

export function plainNumber(n: number, digits = 12): string {
  if (n === 0) return '0'
  const abs = Math.abs(n)
  const rounded = Number(n.toPrecision(digits))
  if (abs >= 1e15 || abs < 1e-6) return rounded.toExponential()
  return rounded.toLocaleString('en-US', { maximumSignificantDigits: digits })
}
export function money(n: number): string {
  if (Math.abs(n) >= 1e13) return n.toExponential(6)
  return (roundMoney(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
export const pct = (n: number) => `${money(n)}%`
const whole = (n: bigint | number) => n.toLocaleString('en-US')

/* ---------- number theory ---------- */
function mulmod(b: bigint, e: bigint, m: bigint) { let r = 1n; b %= m; while (e) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n } return r }
/** Deterministic Miller–Rabin: these bases are proven sufficient below 3.3 × 10^24. */
export function isPrime(n: bigint): boolean {
  if (n < 2n) return false
  const bases = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]
  for (const p of bases) if (n % p === 0n) return n === p
  let d = n - 1n, s = 0
  while (!(d & 1n)) { d >>= 1n; s++ }
  return bases.every(a => {
    let x = mulmod(a, d, n)
    if (x === 1n || x === n - 1n) return true
    for (let i = 1; i < s; i++) { x = x * x % n; if (x === n - 1n) return true }
    return false
  })
}
/** Trial division; exact for any n below 10^12, otherwise null when a large factor is left composite. */
export function factorize(n: number): [number, number][] {
  const result: [number, number][] = []
  for (let p = 2; p * p <= n; p += p === 2 ? 1 : 2) {
    let power = 0
    while (n % p === 0) { n /= p; power++ }
    if (power) result.push([p, power])
  }
  if (n > 1) result.push([n, 1])
  return result
}
export function factorial(n: number): bigint { let r = 1n; for (let i = 2n; i <= BigInt(n); i++) r *= i; return r }

export function numberToWords(raw: string): string {
  const text = raw.trim().replace(/,(?=\d{3}(?:\D|$))/g, '')
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text)
  if (!m || !(m[2] || m[3])) throw new Error('Enter a number using digits, such as 1234.5.')
  const integer = (m[2] || '0').replace(/^0+(?=\d)/, '')
  if (integer.length > 15) throw new Error('Whole numbers up to 999 trillion are supported.')
  if ((m[3] ?? '').length > 30) throw new Error('Use at most 30 decimal places.')
  const digits = m[3] ? ` point ${[...m[3]].map(d => integerToWords(Number(d))).join(' ')}` : ''
  const words = `${integerToWords(Number(integer))}${digits}`.toLowerCase()
  return cap(m[1] === '-' && /[1-9]/.test(text) ? `minus ${words}` : words)
}

export function averages(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b), n = sorted.length
  const sum = values.reduce((a, b) => a + b, 0), mean = sum / n
  const counts = new Map<number, number>()
  for (const x of sorted) counts.set(x, (counts.get(x) ?? 0) + 1)
  const top = Math.max(...counts.values())
  const modes = top > 1 && counts.size > 1 || n === 1 || counts.size === 1 ? [...counts].filter(([, c]) => c === top).map(([x]) => x) : []
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2
  const squares = values.reduce((a, x) => a + (x - mean) ** 2, 0)
  return { n, sum, mean, median, modes: modes.length === counts.size && counts.size > 1 ? [] : modes, min: sorted[0], max: sorted[n - 1], sd: Math.sqrt(squares / n), sampleSd: n > 1 ? Math.sqrt(squares / (n - 1)) : null }
}

export function quadratic(a: number, b: number, c: number): Output {
  if (a === 0) {
    if (b === 0) return { rows: [['Solution', c === 0 ? 'Every x is a solution' : 'No solution']], note: 'With a = 0 and b = 0 this is not an equation in x.' }
    return { rows: [['x', plainNumber(-c / b)]], note: 'With a = 0 the equation is linear, so it has one root.' }
  }
  const disc = b * b - 4 * a * c
  const vertex: [string, string] = ['Vertex', `(${plainNumber(-b / (2 * a))}, ${plainNumber(c - b * b / (4 * a))})`]
  if (disc < 0) {
    const re = plainNumber(-b / (2 * a)), im = plainNumber(Math.sqrt(-disc) / Math.abs(2 * a))
    return { rows: [['Root 1', `${re} + ${im}i`], ['Root 2', `${re} − ${im}i`], ['Discriminant', plainNumber(disc)], vertex], note: 'The discriminant is negative, so both roots are complex.' }
  }
  // Avoid subtracting nearly equal numbers: get one root safely, the other from the product c/a.
  const q = -(b + (b < 0 ? -1 : 1) * Math.sqrt(disc)) / 2
  const roots = disc === 0 ? [-b / (2 * a)] : [q / a, c / q].sort((x, y) => y - x)
  return { rows: [...roots.map((r, i): [string, string] => [roots.length > 1 ? `Root ${i + 1}` : 'Double root', plainNumber(r)]), ['Discriminant', plainNumber(disc)], vertex] }
}

/** Monthly deposit at the end of each month that reaches the goal. */
export function requiredSaving(goal: number, current: number, annualRate: number, n: number) {
  const r = annualRate / 1200, growth = Math.pow(1 + r, n), gap = goal - current * growth
  return gap <= 0 ? 0 : r === 0 ? gap / n : gap * r / (growth - 1)
}
/** Deposits at the start of each month (annuity due), the convention SIP calculators use. */
export function sipValue(monthly: number, annualRate: number, n: number) {
  const r = annualRate / 1200
  return r === 0 ? monthly * n : monthly * Math.expm1(n * Math.log1p(r)) / r * (1 + r)
}
export function dailyCalories(sex: string, kg: number, cm: number, age: number, activity: number) {
  const bmr = 10 * kg + 6.25 * cm - 5 * age + (sex === 'female' ? -161 : 5) // Mifflin–St Jeor
  return { bmr, tdee: bmr * activity }
}

function converter(units: Record<string, [string, number]>, start: string, value = '1', decimals = 10): Spec {
  return {
    fields: [f('value', 'Value', value), pick('unit', 'From unit', start, Object.entries(units).map(([k, [label]]) => [k, label]))],
    compute: v => {
      const base = number(v, 'value', 'a value', 0) * units[v.unit][1]
      return { rows: Object.entries(units).filter(([k]) => k !== v.unit).map(([, [label, factor]]) => [label, plainNumber(base / factor, decimals)]) }
    },
  }
}

const zones = () => allZones().map(z => [z, z.replace(/_/g, ' ')] as const)
const nowWall = () => wallText(wallAt(Date.now(), localZone())).slice(0, 16)
const dateText = (wall: number) => new Date(wall).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const dstNote = (kind: string, zone: string) => kind === 'gap' ? `Clocks in ${zone} skip this time when daylight saving starts, so the time was moved forward past the gap.`
  : kind === 'overlap' ? `This time happens twice in ${zone} because clocks go back. The first occurrence is shown.` : undefined

const loanRows = (principal: number, rate: number, n: number): [string, string][] => {
  const r = loanPayment(principal, rate, n)
  return [['Monthly payment', money(r.payment)], ['Total paid', money(r.total)], ['Total interest', money(r.interest)], ['Payments', String(n)]]
}
const FUEL = {
  l100: ['L/100 km', 'km', 'L', (d: number, e: number) => d * e / 100], kml: ['km per litre', 'km', 'L', (d: number, e: number) => d / e],
  mpgus: ['Miles per US gallon', 'mi', 'US gal', (d: number, e: number) => d / e], mpguk: ['Miles per UK gallon', 'mi', 'L', (d: number, e: number) => d / e * 4.54609],
} as const

export const calcSpecs: Record<string, Spec> = {
  /* ---------- finance ---------- */
  'loan-calculator': {
    note: 'Fixed rate, equal monthly payments, no fees.',
    fields: [f('principal', 'Loan amount', '10000'), f('rate', 'Annual interest rate (%)', '8'), f('years', 'Term (years)', '5')],
    compute: v => ({ rows: loanRows(positive(v, 'principal', 'the loan amount'), number(v, 'rate', 'the interest rate', 0, 200), months(v, 'years', 'the term')) }),
  },
  'mortgage-calculator': {
    note: 'Property tax, insurance and fees are added to the monthly figure but do not reduce the loan.',
    fields: [f('price', 'Home price', '350000'), f('down', 'Down payment', '70000'), f('rate', 'Annual interest rate (%)', '6.5'), f('years', 'Term (years)', '30'),
      f('tax', 'Property tax per year', '0'), f('insurance', 'Home insurance per year', '0'), f('fees', 'HOA / service fees per month', '0')],
    compute: v => {
      const price = positive(v, 'price', 'the home price'), down = number(v, 'down', 'the down payment', 0)
      if (down >= price) throw new Error('The down payment must be less than the home price.')
      const r = loanPayment(price - down, number(v, 'rate', 'the interest rate', 0, 200), months(v, 'years', 'the term'))
      const extras = (number(v, 'tax', 'property tax', 0) + number(v, 'insurance', 'home insurance', 0)) / 12 + number(v, 'fees', 'monthly fees', 0)
      return { rows: [['Total monthly cost', money(r.payment + extras)], ['Principal and interest', money(r.payment)], ['Loan amount', money(price - down)], ['Down payment', pct(down / price * 100)], ['Total interest', money(r.interest)], ['Total loan repayments', money(r.total)]] }
    },
  },
  'sip-calculator': {
    note: 'Assumes a constant return and a deposit at the start of every month. Real investments vary.',
    fields: [f('monthly', 'Monthly investment', '5000'), f('rate', 'Expected annual return (%)', '12'), f('years', 'Duration (years)', '10')],
    compute: v => {
      const p = positive(v, 'monthly', 'the monthly investment'), n = months(v, 'years', 'the duration'), fv = sipValue(p, number(v, 'rate', 'the expected return', 0, 200), n)
      return { rows: [['Future value', money(fv)], ['Total invested', money(p * n)], ['Estimated returns', money(fv - p * n)]] }
    },
  },
  'savings-goal': {
    note: 'Works out the deposit needed at the end of each month, with interest compounded monthly.',
    fields: [f('goal', 'Savings goal', '20000'), f('current', 'Already saved', '2000'), f('rate', 'Annual interest rate (%)', '4'), f('years', 'Time to reach it (years)', '3')],
    compute: v => {
      const goal = positive(v, 'goal', 'the savings goal'), current = number(v, 'current', 'the amount already saved', 0), rate = number(v, 'rate', 'the interest rate', 0, 200), n = months(v, 'years', 'the time')
      const pay = requiredSaving(goal, current, rate, n)
      if (pay === 0) return { rows: [['Save each month', money(0)]], note: 'What you already have reaches the goal without further deposits.' }
      return { rows: [['Save each month', money(pay)], ['Total deposits', money(pay * n)], ['Interest earned', money(goal - current - pay * n)], ['Months', String(n)]] }
    },
  },
  'simple-interest': {
    fields: [f('principal', 'Principal', '1000'), f('rate', 'Annual interest rate (%)', '5'), f('years', 'Time (years)', '3')],
    compute: v => {
      const p = number(v, 'principal', 'the principal', 0), i = p * number(v, 'rate', 'the interest rate', 0, 1000) * number(v, 'years', 'the time', 0, 1000) / 100
      return { rows: [['Interest', money(i)], ['Total amount', money(p + i)]] }
    },
  },
  'cagr-calculator': {
    fields: [f('start', 'Starting value', '1000'), f('end', 'Ending value', '1500'), f('years', 'Years', '3')],
    compute: v => {
      const a = positive(v, 'start', 'the starting value'), b = number(v, 'end', 'the ending value', 0), y = positive(v, 'years', 'the number of years', 1000)
      const growth = (Math.pow(b / a, 1 / y) - 1) * 100
      if (!Number.isFinite(growth)) throw new Error('This growth rate is too large to calculate. Use a longer period.')
      return { rows: [['CAGR per year', pct(growth)], ['Total growth', pct((b - a) / a * 100)], ['Gain or loss', money(b - a)]] }
    },
  },
  'inflation-calculator': {
    fields: [f('amount', 'Amount today', '1000'), f('rate', 'Average inflation per year (%)', '3', 'signed'), f('years', 'Years', '10')],
    note: 'Uses the constant rate you enter. No historical price data is involved.',
    compute: v => {
      const a = number(v, 'amount', 'the amount', 0), factor = Math.pow(1 + number(v, 'rate', 'inflation', -50, 1000) / 100, number(v, 'years', 'the number of years', 0, 200))
      return { rows: [['Cost of the same goods later', money(a * factor)], ['What the amount will be worth in today’s money', money(a / factor)], ['Total price change', pct((factor - 1) * 100)]] }
    },
  },
  'rule-of-72': {
    fields: [f('rate', 'Annual return (%)', '8')],
    compute: v => {
      const r = positive(v, 'rate', 'the annual return', 1000), exact = Math.LN2 / Math.log1p(r / 100)
      return { rows: [['Rule of 72 estimate', `${money(72 / r)} years`], ['Exact time to double', `${money(exact)} years`], ['Time to quadruple (exact)', `${money(exact * 2)} years`]], note: r > 20 ? 'The rule of 72 gets less accurate at high rates. Prefer the exact figure.' : undefined }
    },
  },
  'salary-calculator': {
    note: 'Gross pay before tax. Weekly and daily figures use the weeks you work, at five days per week.',
    fields: [f('amount', 'Pay', '25'), pick('basis', 'Pay is per', 'hourly', [['hourly', 'Hour'], ['monthly', 'Month'], ['annual', 'Year']]), f('hours', 'Hours per week', '40'), f('weeks', 'Paid weeks per year', '52')],
    compute: v => {
      const s = calcSalary(number(v, 'amount', 'your pay', 0), v.basis as 'hourly', positive(v, 'hours', 'hours per week', 168), positive(v, 'weeks', 'weeks per year', 53))
      return { rows: [['Annual', money(s.annual)], ['Monthly', money(s.monthly)], ['Weekly', money(s.weekly)], ['Daily', money(s.daily)], ['Hourly', money(s.hourly)]] }
    },
  },
  'freelance-rate-calculator': {
    note: 'The rate that covers your target income, tax and expenses from the hours you can actually bill.',
    fields: [f('income', 'Take-home income you want per year', '60000'), f('tax', 'Tax set aside (%)', '25'), f('expenses', 'Business expenses per year', '6000'), f('hours', 'Billable hours per week', '25'), f('weeks', 'Working weeks per year', '46')],
    compute: v => {
      const gross = number(v, 'income', 'your target income', 0) / (1 - number(v, 'tax', 'tax', 0, 95) / 100), need = gross + number(v, 'expenses', 'expenses', 0)
      const hours = positive(v, 'hours', 'billable hours', 168), weeks = positive(v, 'weeks', 'working weeks', 53), hourly = need / (hours * weeks)
      return { rows: [['Minimum hourly rate', money(hourly)], ['Day rate (5-day week)', money(hourly * hours / 5)], ['Revenue needed per year', money(need)], ['Billable hours per year', plainNumber(hours * weeks)]] }
    },
  },
  'vat-calculator': {
    fields: [f('amount', 'Amount', '100'), f('rate', 'Tax rate (%)', '20'), pick('mode', 'The amount', 'add', [['add', 'Excludes tax (add it)'], ['remove', 'Includes tax (extract it)']])],
    compute: v => {
      const r = calcGstVat(number(v, 'amount', 'the amount', 0, 1e12), number(v, 'rate', 'the tax rate', 0, 1000), v.mode as 'add')
      return { rows: [['Net (before tax)', money(r.net)], ['Tax', money(r.tax)], ['Gross (with tax)', money(r.gross)]] }
    },
  },
  'split-bill': {
    note: 'Shares are allocated to the cent, so they always add up to the total.',
    fields: [f('bill', 'Bill total', '86.50'), f('tip', 'Tip (%)', '15'), f('people', 'People', '4')],
    compute: v => {
      const people = BigInt(intInput(v.people, 'People', 1, 10000)), r = splitBill(minorUnits(v.bill, 'Bill total', 1e12), minorUnits(v.tip, 'Tip', 100), people)
      return { rows: [['Total with tip', fixedUnits(r.total)], ['Tip', fixedUnits(r.tip)],
        ...(r.extraShares === 0n ? [['Each person pays', fixedUnits(r.share)]] : [[`${r.extraShares} ${r.extraShares === 1n ? 'person pays' : 'people pay'}`, fixedUnits(r.share + 1n)], [`${people - r.extraShares} ${people - r.extraShares === 1n ? 'person pays' : 'people pay'}`, fixedUnits(r.share)]]) as [string, string][]] }
    },
  },
  'unit-price': {
    note: 'Use the same unit for both quantities, for example grams for both.',
    fields: [f('priceA', 'Item A price', '3.50'), f('sizeA', 'Item A quantity', '500'), f('priceB', 'Item B price', '6.20'), f('sizeB', 'Item B quantity', '1000')],
    compute: v => {
      const a = number(v, 'priceA', 'item A’s price', 0) / positive(v, 'sizeA', 'item A’s quantity'), b = number(v, 'priceB', 'item B’s price', 0) / positive(v, 'sizeB', 'item B’s quantity')
      const same = Math.abs(a - b) <= 1e-12 * Math.max(a, b)
      return { rows: [['Better value', same ? 'Same unit price' : a < b ? 'Item A' : 'Item B'], ['Item A per unit', plainNumber(a, 6)], ['Item B per unit', plainNumber(b, 6)], ...(same ? [] : [['You save per unit', pct(Math.abs(a - b) / Math.max(a, b) * 100)] as [string, string]])] }
    },
  },
  'electricity-cost-calculator': {
    fields: [f('watts', 'Power (watts)', '1500'), f('hours', 'Hours used per day', '3'), f('days', 'Days used per month', '30'), f('price', 'Price per kWh', '0.15')],
    compute: v => {
      const kwh = number(v, 'watts', 'the power', 0) / 1000 * number(v, 'hours', 'hours per day', 0, 24), days = number(v, 'days', 'days per month', 0, 31), price = number(v, 'price', 'the price per kWh', 0)
      return { rows: [['Cost per month', money(kwh * days * price)], ['Cost per day used', money(kwh * price)], ['Cost per year', money(kwh * days * price * 12)], ['Energy per month', `${plainNumber(kwh * days, 6)} kWh`]] }
    },
  },
  'fuel-cost-calculator': {
    fields: [f('distance', 'Distance (km, or miles for mpg)', '250'), pick('unit', 'Fuel economy unit', 'l100', Object.entries(FUEL).map(([k, x]) => [k, x[0]] as const)), f('economy', 'Fuel economy', '6.5'), f('price', 'Fuel price (per litre, or per gallon for US mpg)', '1.60'), f('people', 'People sharing', '1')],
    compute: v => {
      const [, distUnit, volUnit, fuelFor] = FUEL[v.unit as keyof typeof FUEL], d = number(v, 'distance', 'the distance', 0)
      const fuel = fuelFor(d, positive(v, 'economy', 'fuel economy')), cost = fuel * number(v, 'price', 'the fuel price', 0), people = intInput(v.people, 'People sharing', 1, 1000)
      return { rows: [['Trip cost', money(cost)], ['Fuel needed', `${plainNumber(fuel, 5)} ${volUnit}`], [`Cost per ${distUnit}`, d ? plainNumber(cost / d, 4) : '—'], ...(people > 1 ? [['Per person', money(cost / people)] as [string, string]] : [])] }
    },
  },
  /* ---------- marketing ---------- */
  'conversion-rate': {
    fields: [f('visitors', 'Visitors', '5000'), f('conversions', 'Conversions', '125')],
    compute: v => {
      const visitors = positive(v, 'visitors', 'the number of visitors'), c = number(v, 'conversions', 'the number of conversions', 0)
      return { rows: [['Conversion rate', pct(c / visitors * 100)], ['Visitors per conversion', c ? plainNumber(visitors / c, 6) : '—']], note: c > visitors ? 'There are more conversions than visitors. Check that both cover the same period.' : undefined }
    },
  },
  'cpc-calculator': {
    fields: [f('spend', 'Ad spend', '500'), f('clicks', 'Clicks', '1250')],
    compute: v => ({ rows: [['Cost per click (CPC)', money(number(v, 'spend', 'the ad spend', 0) / positive(v, 'clicks', 'the number of clicks'))]] }),
  },
  'cpm-calculator': {
    fields: [f('spend', 'Ad spend', '500'), f('impressions', 'Impressions', '100000')],
    compute: v => ({ rows: [['Cost per 1,000 impressions (CPM)', money(number(v, 'spend', 'the ad spend', 0) / positive(v, 'impressions', 'the number of impressions') * 1000)]] }),
  },
  'ctr-calculator': {
    fields: [f('impressions', 'Impressions', '100000'), f('clicks', 'Clicks', '1250')],
    compute: v => {
      const i = positive(v, 'impressions', 'the number of impressions'), c = number(v, 'clicks', 'the number of clicks', 0)
      if (c > i) throw new Error('Clicks cannot exceed impressions.')
      return { rows: [['Click-through rate (CTR)', pct(c / i * 100)]] }
    },
  },
  'revenue-calculator': {
    fields: [f('price', 'Price per unit', '49'), f('units', 'Units sold', '200'), f('discount', 'Average discount (%)', '0'), f('refunds', 'Refunds', '0')],
    compute: v => {
      const gross = number(v, 'price', 'the price', 0) * number(v, 'units', 'units sold', 0), off = gross * number(v, 'discount', 'the discount', 0, 100) / 100, refunds = number(v, 'refunds', 'refunds', 0)
      return { rows: [['Net revenue', money(gross - off - refunds)], ['Gross revenue', money(gross)], ['Discounts and refunds', money(off + refunds)]] }
    },
  },
  /* ---------- maths ---------- */
  'average-calculator': {
    fields: [f('values', 'Numbers, separated by spaces, commas or new lines', '12, 15, 15, 18, 22', 'list')],
    compute: v => {
      const list = (v.values ?? '').trim().split(/[\s,;]+/).filter(Boolean)
      if (!list.length) throw new Error('Enter at least one number.')
      if (list.length > 10000) throw new Error('Use at most 10,000 numbers.')
      const r = averages(list.map((x, i) => number({ x }, 'x', `value ${i + 1} (“${x.slice(0, 20)}”)`)))
      return { rows: [['Mean', plainNumber(r.mean)], ['Median', plainNumber(r.median)], ['Mode', r.modes.length ? r.modes.slice(0, 10).map(x => plainNumber(x)).join(', ') : 'None'], ['Count', whole(r.n)], ['Sum', plainNumber(r.sum)], ['Smallest', plainNumber(r.min)], ['Largest', plainNumber(r.max)], ['Standard deviation (population)', plainNumber(r.sd)], ['Standard deviation (sample)', r.sampleSd === null ? '—' : plainNumber(r.sampleSd)]] }
    },
  },
  'percentage-change': {
    fields: [f('from', 'Original value', '80', 'signed'), f('to', 'New value', '100', 'signed')],
    compute: v => {
      const a = number(v, 'from', 'the original value'), b = number(v, 'to', 'the new value')
      if (a === 0) throw new Error('Percentage change from zero is undefined.')
      const change = (b - a) / Math.abs(a) * 100
      return { rows: [[change > 0 ? 'Increase' : change < 0 ? 'Decrease' : 'Change', `${plainNumber(Math.abs(change), 8)}%`], ['Difference', plainNumber(b - a)], ['New value as % of original', `${plainNumber(b / a * 100, 8)}%`]] }
    },
  },
  'proportion-calculator': {
    note: 'Solves A : B = C : D. Leave exactly one box empty.',
    fields: [f('a', 'A', '3', 'signed'), f('b', 'B', '4', 'signed'), f('c', 'C', '9', 'signed'), f('d', 'D', '', 'signed')],
    compute: v => {
      const keys = ['a', 'b', 'c', 'd'], empty = keys.filter(k => !v[k]?.trim())
      if (empty.length !== 1) throw new Error('Leave exactly one of the four boxes empty to solve for it.')
      const [a, b, c, d] = keys.map(k => k === empty[0] ? NaN : number(v, k, k.toUpperCase()))
      const [top, bottom] = { a: [b * c, d], b: [a * d, c], c: [a * d, b], d: [b * c, a] }[empty[0]] as [number, number]
      if ([a, b, c, d].includes(0) && (b === 0 || d === 0 || bottom === 0)) throw new Error('This proportion divides by zero.')
      const x = top / bottom
      const full = [a, b, c, d].map(n => plainNumber(Number.isNaN(n) ? x : n))
      return { rows: [[empty[0].toUpperCase(), plainNumber(x)], ['Proportion', `${full[0]} : ${full[1]} = ${full[2]} : ${full[3]}`]] }
    },
  },
  'prime-checker': {
    fields: [f('n', 'Whole number', '97')],
    compute: v => {
      if (!/^\d{1,18}$/.test(v.n.trim().replace(/,/g, ''))) throw new Error('Enter a whole number of up to 18 digits.')
      const n = BigInt(v.n.trim().replace(/,/g, '')), prime = isPrime(n)
      const rows: [string, string][] = [['Result', prime ? 'Prime' : n < 2n ? 'Neither prime nor composite' : 'Not prime (composite)']]
      if (!prime && n > 1n && n <= 1_000_000_000_000n) rows.push(['Prime factors', factorize(Number(n)).map(([p, e]) => e > 1 ? `${whole(p)}^${e}` : whole(p)).join(' × ')])
      let next = n + 1n; while (!isPrime(next)) next++
      let prev = n - 1n; while (prev > 1n && !isPrime(prev)) prev--
      rows.push(['Previous prime', prev > 1n ? whole(prev) : 'None'], ['Next prime', whole(next)])
      return { rows, note: !prime && n > 1_000_000_000_000n ? 'Factors are listed for numbers up to one trillion.' : undefined }
    },
  },
  'factorial-calculator': {
    fields: [f('n', 'Whole number (0–2,000)', '20')],
    compute: v => {
      const n = intInput(v.n, 'The number', 0, 2000), exact = factorial(n).toString()
      const zeros = /0*$/.exec(exact)![0].length
      return { rows: [[`${n}!`, exact.length <= 24 ? whole(BigInt(exact)) : `${exact[0]}.${exact.slice(1, 9)}… × 10^${exact.length - 1}`], ['Digits', whole(exact.length)], ['Trailing zeros', whole(zeros)]], long: exact.length > 24 ? ['Exact value', exact] : undefined }
    },
  },
  'gcd-lcm': {
    fields: [f('values', 'Whole numbers, separated by spaces or commas', '12, 18, 30', 'list')],
    compute: v => {
      const list = (v.values ?? '').trim().split(/[\s,;]+/).filter(Boolean)
      if (list.length < 2 || list.length > 50) throw new Error('Enter between 2 and 50 whole numbers.')
      const n = list.map(x => { if (!/^[+-]?\d{1,30}$/.test(x)) throw new Error(`“${x.slice(0, 20)}” is not a whole number of up to 30 digits.`); const b = BigInt(x); return b < 0n ? -b : b })
      const g = n.reduce((a, b) => gcd(a, b)), l = n.reduce((a, b) => a && b ? a / gcd(a, b) * b : 0n)
      return { rows: [['Greatest common divisor (GCD)', whole(g)], ['Least common multiple (LCM)', whole(l)]], note: g === 0n ? 'The GCD of only zeros is defined as 0.' : undefined }
    },
  },
  'quadratic-solver': {
    note: 'Solves ax² + bx + c = 0.',
    fields: [f('a', 'a', '1', 'signed'), f('b', 'b', '-3', 'signed'), f('c', 'c', '2', 'signed')],
    compute: v => quadratic(number(v, 'a', 'a'), number(v, 'b', 'b'), number(v, 'c', 'c')),
  },
  'logarithm-calculator': {
    fields: [f('x', 'Number (x)', '1000'), f('base', 'Custom base', '5')],
    compute: v => {
      const x = positive(v, 'x', 'x', 1e300), base = positive(v, 'base', 'the base', 1e300)
      if (base === 1) throw new Error('The base cannot be 1.')
      return { rows: [['Log base 10', plainNumber(Math.log10(x))], ['Natural log (ln)', plainNumber(Math.log(x))], ['Log base 2', plainNumber(Math.log2(x))], [`Log base ${plainNumber(base)}`, plainNumber(Math.log(x) / Math.log(base))]] }
    },
  },
  'exponent-calculator': {
    fields: [f('a', 'Base (a)', '2', 'signed'), f('b', 'Exponent or root degree (b)', '10', 'signed')],
    compute: v => {
      const a = number(v, 'a', 'the base'), b = number(v, 'b', 'the exponent'), power = a === 0 && b < 0 ? NaN : Math.pow(a, b)
      const odd = Number.isInteger(b) && b % 2 !== 0
      let root = b === 0 || a === 0 && b < 0 ? NaN : a < 0 && odd ? -Math.pow(-a, 1 / b) : Math.pow(a, 1 / b)
      if (Number.isFinite(root) && Math.pow(Math.round(root), b) === a) root = Math.round(root)
      const show = (x: number, fail: string) => Number.isNaN(x) ? fail : Number.isFinite(x) ? plainNumber(x) : 'Too large to display'
      return { rows: [['a to the power b', show(power, a === 0 ? 'Undefined (division by zero)' : 'Not a real number')], ['b-th root of a', show(root, b === 0 || a === 0 ? 'Undefined' : 'Not a real number')]] }
    },
  },
  'modulo-calculator': {
    note: 'Programming languages disagree on negative numbers, so both conventions are shown.',
    fields: [f('a', 'Dividend (a)', '17', 'signed'), f('b', 'Divisor (b)', '5', 'signed')],
    compute: v => {
      const a = number(v, 'a', 'the dividend'), b = number(v, 'b', 'the divisor')
      if (b === 0) throw new Error('Cannot divide by zero.')
      // Scale decimals to integers so that 5.3 mod 0.1 is exact.
      const places = (n: number) => { const [m, e = '0'] = String(n).split('e'); return Math.max(0, (m.split('.')[1]?.length ?? 0) - Number(e)) }
      const scale = 10n ** BigInt(Math.min(40, Math.max(places(a), places(b))))
      const big = (n: number) => { const p = places(n), digits = p > 40 ? '0' : n.toFixed(p).replace('.', ''); return BigInt(digits) * scale / 10n ** BigInt(Math.min(40, p)) }
      const x = big(a), y = big(b)
      if (y === 0n) throw new Error('The divisor is too small.')
      const rem = x % y, euclid = rem < 0n ? rem + (y < 0n ? -y : y) : rem, out = (n: bigint) => plainNumber(Number(n) / Number(scale))
      return { rows: [['Modulo (never negative)', out(euclid)], ['Remainder (sign of a, as in C, Java, JavaScript)', out(rem)], ['Whole quotient', whole(x / y)]] }
    },
  },
  'number-to-words': {
    fields: [f('n', 'Number', '1234.5', 'signed')],
    compute: v => ({ rows: [['In words', numberToWords(v.n ?? '')]] }),
  },
  'resolution-calculator': {
    fields: [f('w', 'Width (pixels)', '1920'), f('h', 'Height (pixels)', '1080'), f('d', 'Screen diagonal (inches, optional)', '24')],
    compute: v => {
      const w = intInput(v.w, 'Width', 1, 1e6), h = intInput(v.h, 'Height', 1, 1e6), g = Number(gcd(BigInt(w), BigInt(h)))
      const rows: [string, string][] = [['Aspect ratio', `${w / g}:${h / g}`], ['Decimal ratio', `${(w / h).toFixed(3)}:1`], ['Total pixels', whole(w * h)], ['Megapixels', money(w * h / 1e6)]]
      if (v.d?.trim()) { const d = positive(v, 'd', 'the diagonal', 10000); rows.push(['Pixel density', `${money(Math.hypot(w, h) / d)} PPI`], ['Screen size', `${money(d * w / Math.hypot(w, h))} × ${money(d * h / Math.hypot(w, h))} in`]) }
      return { rows }
    },
  },
  'calorie-calculator': {
    note: 'Mifflin–St Jeor estimate for adults. It is not medical advice.',
    fields: [pick('system', 'Units', 'metric', [['metric', 'Metric (kg, cm)'], ['imperial', 'Imperial (lb, in)']]), pick('sex', 'Sex', 'male', [['male', 'Male'], ['female', 'Female']]), f('age', 'Age (years)', '30'),
      { ...f('kg', 'Weight (kg)', '70'), when: v => v.system === 'metric' }, { ...f('cm', 'Height (cm)', '175'), when: v => v.system === 'metric' },
      { ...f('lb', 'Weight (lb)', '154'), when: v => v.system === 'imperial' }, { ...f('inch', 'Height (inches)', '69'), when: v => v.system === 'imperial' },
      pick('activity', 'Activity', '1.55', [['1.2', 'Sedentary: little exercise'], ['1.375', 'Light: 1–3 days a week'], ['1.55', 'Moderate: 3–5 days a week'], ['1.725', 'Active: 6–7 days a week'], ['1.9', 'Very active: physical job']])],
    compute: v => {
      const metric = v.system === 'metric'
      const kg = metric ? number(v, 'kg', 'weight', 20, 500) : number(v, 'lb', 'weight', 44, 1100) * 0.45359237, cm = metric ? number(v, 'cm', 'height', 90, 260) : number(v, 'inch', 'height', 36, 102) * 2.54
      const r = dailyCalories(v.sex, kg, cm, number(v, 'age', 'age', 18, 110), Number(v.activity)), kcal = (n: number) => `${whole(Math.round(n))} kcal`
      return { rows: [['Maintenance (TDEE)', kcal(r.tdee)], ['At rest (BMR)', kcal(r.bmr)], ['Mild deficit (−250 kcal)', kcal(r.tdee - 250)], ['Mild surplus (+250 kcal)', kcal(r.tdee + 250)]] }
    },
  },
  /* ---------- converters ---------- */
  'length-converter': converter({ mm: ['Millimetres (mm)', 0.001], cm: ['Centimetres (cm)', 0.01], m: ['Metres (m)', 1], km: ['Kilometres (km)', 1000], in: ['Inches (in)', 0.0254], ft: ['Feet (ft)', 0.3048], yd: ['Yards (yd)', 0.9144], mi: ['Miles (mi)', 1609.344], nmi: ['Nautical miles (nmi)', 1852] }, 'm'),
  'weight-converter': converter({ mg: ['Milligrams (mg)', 1e-6], g: ['Grams (g)', 0.001], kg: ['Kilograms (kg)', 1], t: ['Tonnes (t)', 1000], oz: ['Ounces (oz)', 0.028349523125], lb: ['Pounds (lb)', 0.45359237], st: ['Stone (st)', 6.35029318], ton: ['US tons', 907.18474] }, 'kg'),
  'volume-converter': converter({ mL: ['Millilitres (mL)', 0.001], L: ['Litres (L)', 1], m3: ['Cubic metres (m³)', 1000], tsp: ['US teaspoons', 0.00492892159375], tbsp: ['US tablespoons', 0.01478676478125], floz: ['US fluid ounces', 0.0295735295625], cup: ['US cups', 0.2365882365], pt: ['US pints', 0.473176473], gal: ['US gallons', 3.785411784], ukpt: ['UK pints', 0.56826125], ukgal: ['UK gallons', 4.54609] }, 'L'),
  'bytes-converter': converter({ bit: ['Bits', 0.125], B: ['Bytes (B)', 1], KB: ['Kilobytes (KB, 1000)', 1e3], MB: ['Megabytes (MB)', 1e6], GB: ['Gigabytes (GB)', 1e9], TB: ['Terabytes (TB)', 1e12], KiB: ['Kibibytes (KiB, 1024)', 1024], MiB: ['Mebibytes (MiB)', 1048576], GiB: ['Gibibytes (GiB)', 1073741824], TiB: ['Tebibytes (TiB)', 1099511627776] }, 'MB', '1', 12),
  /* ---------- time ---------- */
  'time-calculator': {
    note: 'Type durations as 1:30, 1:30:15 or 1h 30m 15s. Two numbers with a colon mean hours and minutes.',
    fields: [f('a', 'First duration', '2:45', 'text'), pick('op', 'Operation', '+', [['+', 'Add'], ['-', 'Subtract']]), f('b', 'Second duration', '1:30:15', 'text')],
    compute: v => {
      const a = durationSeconds(v.a, 'The first duration'), b = durationSeconds(v.b, 'The second duration'), t = v.op === '-' ? a - b : a + b
      return { rows: [['Result (h:m:s)', clockText(t)], ['In days', `${t < 0 ? '−' : ''}${breakdown(t * 1000)}`], ['Decimal hours', plainNumber(t / 3600, 8)], ['Total minutes', plainNumber(t / 60, 8)], ['Total seconds', whole(t)]] }
    },
  },
  'timezone-converter': {
    fields: [f('time', 'Date and time', nowWall, 'datetime-local'), pick('from', 'From time zone', localZone, zones), pick('to', 'To time zone', () => localZone() === 'UTC' ? 'America/New_York' : 'UTC', zones)],
    compute: v => {
      const wall = parseWall(v.time), r = resolveWall(wall, v.from), out = wallAt(r.instant, v.to), src = wallAt(r.instant, v.from)
      const shift = Math.floor(out / 864e5) - Math.floor(src / 864e5), diff = offsetAt(r.instant, v.to) - offsetAt(r.instant, v.from)
      const line = (w: number, z: string, t: number) => `${dateText(w)}, ${wallText(w).slice(11, 16)} (UTC${offsetText(offsetAt(t, z))})`
      const rows: [string, string][] = [[v.to.replace(/_/g, ' '), line(out, v.to, r.instant)], [v.from.replace(/_/g, ' '), line(src, v.from, r.instant)], ['Difference', diff ? `${offsetText(diff)} hours${shift ? `, ${shift > 0 ? 'next' : 'previous'} day` : ''}` : 'Same time'], ['UTC', new Date(r.instant).toISOString().replace('.000Z', 'Z')]]
      if (r.later) rows.push(['Second occurrence', line(wallAt(r.later, v.to), v.to, r.later)])
      return { rows, note: dstNote(r.kind, v.from.replace(/_/g, ' ')) }
    },
  },
  'iso-8601-formatter': {
    fields: [f('time', 'Date and time', nowWall, 'datetime-local'), pick('zone', 'Time zone', localZone, zones)],
    compute: v => {
      const r = resolveWall(parseWall(v.time), v.zone), wall = wallAt(r.instant, v.zone), local = wallText(wall), w = isoWeek(wall), utc = new Date(r.instant).toISOString().replace('.000Z', 'Z')
      return { rows: [['With offset', local + offsetText(offsetAt(r.instant, v.zone))], ['UTC', utc], ['Date only', local.slice(0, 10)], ['Basic format (UTC)', utc.replace(/[-:]/g, '')], ['Week date', `${w.year}-W${String(w.week).padStart(2, '0')}-${w.weekday}`], ['Ordinal date', `${local.slice(0, 4)}-${String(w.dayOfYear).padStart(3, '0')}`], ['Unix seconds', String(r.instant / 1000)]], note: dstNote(r.kind, v.zone.replace(/_/g, ' ')) }
    },
  },
  'relative-time': {
    live: true,
    note: 'Times are in your device’s time zone. Leave the second box empty to compare with the current time.',
    fields: [f('time', 'Date and time', () => wallText(wallAt(Date.now() + 3 * 864e5, localZone())).slice(0, 16), 'datetime-local'), f('base', 'Compare with (optional)', '', 'datetime-local')],
    compute: (v, now) => {
      const t = resolveWall(parseWall(v.time), localZone()).instant, base = v.base ? resolveWall(parseWall(v.base), localZone()).instant : now, ms = t - base
      return { rows: [['Relative time', relative(ms)], ['Exact difference', `${breakdown(ms)} ${ms < 0 ? 'earlier' : 'later'}`], ['Total hours', plainNumber(Math.trunc(ms / 36e3) / 100)]] }
    },
  },
  'week-number': {
    fields: [f('date', 'Date', () => nowWall().slice(0, 10), 'date')],
    compute: v => {
      if (!v.date) throw new Error('Choose a date.')
      const w = isoWeek(parseWall(v.date))
      return { rows: [['ISO week', `Week ${w.week} of ${w.year}`], ['Runs from', `${dateText(w.monday)} – ${dateText(w.sunday)}`], ['Weeks in that year', String(w.weeksInYear)], ['Day of the year', String(w.dayOfYear)], ['US week (Sunday start, 1 January is week 1)', String(w.usWeek)]] }
    },
  },
}
