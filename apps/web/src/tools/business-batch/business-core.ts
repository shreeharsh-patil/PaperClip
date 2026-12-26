// Pure local business, finance, and cheque-word calculations

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const SCALES = ['', 'Thousand', 'Million', 'Billion', 'Trillion']

function chunkToWords(n: number): string {
  const parts: string[] = []
  const h = Math.floor(n / 100)
  const rem = n % 100
  if (h > 0) parts.push(`${ONES[h]} Hundred`)
  if (rem >= 20) {
    const t = Math.floor(rem / 10)
    const o = rem % 10
    parts.push(o > 0 ? `${TENS[t]}-${ONES[o]}` : TENS[t])
  } else if (rem > 0) {
    parts.push(ONES[rem])
  }
  return parts.join(' ')
}

export function integerToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n > 999_999_999_999_999) {
    throw new Error('Enter a non-negative amount up to 999 trillion.')
  }
  const whole = Math.floor(n)
  if (whole === 0) return 'Zero'
  const groups: string[] = []
  let remaining = whole
  let scale = 0
  while (remaining > 0) {
    const chunk = remaining % 1000
    if (chunk > 0) {
      const words = chunkToWords(chunk)
      groups.unshift(SCALES[scale] ? `${words} ${SCALES[scale]}` : words)
    }
    remaining = Math.floor(remaining / 1000)
    scale++
  }
  return groups.join(' ')
}

/** Lakh/crore grouping used on Indian cheques. */
export function integerToIndianWords(n: number): string {
  const whole = Math.floor(n)
  if (whole < 1000) return integerToWords(whole)
  const parts: string[] = []
  const crore = Math.floor(whole / 1e7), lakh = Math.floor(whole / 1e5) % 100, thousand = Math.floor(whole / 1000) % 100, rest = whole % 1000
  if (crore) parts.push(`${integerToIndianWords(crore)} Crore`)
  if (lakh) parts.push(`${integerToWords(lakh)} Lakh`)
  if (thousand) parts.push(`${integerToWords(thousand)} Thousand`)
  if (rest) parts.push(integerToWords(rest))
  return parts.join(' ')
}

/** Rounds half away from zero to two places, without the 1.005 → 1.00 binary error. */
export function roundMoney(n: number): number {
  return Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toPrecision(15))) / 100
}

const SINGULAR: Record<string, string> = { Dollars: 'Dollar', Cents: 'Cent', Pounds: 'Pound', Pence: 'Penny', Euros: 'Euro', Rupees: 'Rupee', Paise: 'Paisa' }
export function amountToChequeWords(amount: number, major = 'Dollars', minor = 'Cents', words: (n: number) => string = integerToWords): string {
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Enter a valid non-negative amount.')
  // Above this a double can no longer hold exact cents.
  if (amount >= 1e13) throw new Error('Enter an amount below 10 trillion.')
  const rounded = Math.round(roundMoney(amount) * 100)
  const whole = Math.floor(rounded / 100)
  const cents = rounded % 100
  const name = (n: number, unit: string) => n === 1 ? SINGULAR[unit] ?? unit : unit
  const wholeWords = `${words(whole)} ${name(whole, major)}`
  if (cents === 0) return `${wholeWords} Only`
  return `${wholeWords} and ${words(cents)} ${name(cents, minor)}`
}

export function calcMargin(cost: number, revenue: number) {
  if (revenue <= 0) throw new Error('Revenue must be greater than zero.')
  if (cost < 0) throw new Error('Cost cannot be negative.')
  const profit = revenue - cost
  const marginPct = (profit / revenue) * 100
  const markupPct = cost > 0 ? (profit / cost) * 100 : Infinity
  return { profit, marginPct, markupPct }
}

export function calcMarkup(cost: number, markupPct: number) {
  if (cost < 0) throw new Error('Cost cannot be negative.')
  if (markupPct < -100) throw new Error('Markup cannot be below −100%.')
  const profit = cost * (markupPct / 100)
  const price = cost + profit
  const marginPct = price > 0 ? (profit / price) * 100 : 0
  return { price, profit, marginPct }
}

export function calcBreakEven(fixedCosts: number, unitPrice: number, variableCost: number) {
  const contribution = unitPrice - variableCost
  if (contribution <= 0) throw new Error('Unit price must be greater than variable cost per unit.')
  if (fixedCosts < 0 || variableCost < 0) throw new Error('Costs cannot be negative.')
  // Rounding first keeps 1 / (0.3 - 0.1) at 5 units instead of 6.
  const units = Math.ceil(Number((fixedCosts / contribution).toPrecision(12)))
  const revenue = units * unitPrice
  const contributionRatio = (contribution / unitPrice) * 100
  return { units, revenue, contribution, contributionRatio }
}

export function calcRoi(initial: number, finalVal: number, years: number) {
  if (initial <= 0) throw new Error('Initial investment must be greater than zero.')
  if (finalVal < 0) throw new Error('Final value cannot be negative.')
  const net = finalVal - initial
  const roiPct = (net / initial) * 100
  const cagrPct = years > 0 ? (Math.pow(finalVal / initial, 1 / years) - 1) * 100 : NaN
  return { net, roiPct, cagrPct }
}

export function calcRoas(spend: number, revenue: number, clicks: number, impressions: number) {
  if (spend <= 0) throw new Error('Ad spend must be greater than zero.')
  if (revenue < 0 || clicks < 0 || impressions < 0) throw new Error('Revenue, clicks and impressions cannot be negative.')
  if (impressions > 0 && clicks > impressions) throw new Error('Clicks cannot exceed impressions.')
  // NaN marks a metric that is undefined for this input; the UI shows a dash, not a misleading 0.
  const roas = revenue / spend
  const cpc = clicks > 0 ? spend / clicks : NaN
  const cpm = impressions > 0 ? (spend / impressions) * 1000 : NaN
  const ctr = impressions > 0 ? (clicks / impressions) * 100 : NaN
  return { roas, cpc, cpm, ctr, profit: revenue - spend }
}

export function calcSalary(amount: number, basis: 'hourly' | 'monthly' | 'annual', hoursPerWeek: number, weeksPerYear: number) {
  if (amount < 0) throw new Error('Pay cannot be negative.')
  if (hoursPerWeek <= 0 || weeksPerYear <= 0) throw new Error('Hours and weeks must be positive.')
  const totalHours = hoursPerWeek * weeksPerYear
  const annual = basis === 'annual' ? amount : basis === 'monthly' ? amount * 12 : amount * totalHours
  return {
    annual,
    monthly: annual / 12,
    biweekly: annual / 26,
    weekly: annual / weeksPerYear,
    daily: annual / (weeksPerYear * 5),
    hourly: annual / totalHours,
  }
}

export function calcCommission(baseSalary: number, sales: number, ratePct: number) {
  if (baseSalary < 0 || sales < 0 || ratePct < 0) throw new Error('Salary, sales and rate cannot be negative.')
  const commission = sales * (ratePct / 100)
  return { commission, totalComp: baseSalary + commission }
}

export function calcGstVat(amount: number, ratePct: number, mode: 'add' | 'remove') {
  if (ratePct < 0) throw new Error('Tax rate cannot be negative.')
  // Only one figure is rounded and the other is derived, so net + tax always equals gross.
  const given = roundMoney(amount)
  if (mode === 'add') {
    const tax = roundMoney(given * (ratePct / 100))
    return { net: given, tax, gross: roundMoney(given + tax) }
  }
  const net = roundMoney(given / (1 + ratePct / 100))
  return { net, tax: roundMoney(given - net), gross: given }
}

export interface LineItem {
  id: number
  description: string
  qty: number
  rate: number
}

export const lineAmount = (item: Pick<LineItem, 'qty' | 'rate'>) => roundMoney(Math.max(0, item.qty) * Math.max(0, item.rate))

/** Every figure is rounded to cents before it is added, so the printed column sums to the printed total. */
export function calcDocumentTotals(items: LineItem[], taxPct: number, discountPct: number) {
  const subtotal = roundMoney(items.reduce((sum, item) => sum + lineAmount(item), 0))
  const discount = roundMoney(subtotal * (Math.min(100, Math.max(0, discountPct)) / 100))
  const taxable = roundMoney(subtotal - discount)
  const tax = roundMoney(taxable * (Math.max(0, taxPct) / 100))
  return { subtotal, discount, tax, total: roundMoney(taxable + tax) }
}
