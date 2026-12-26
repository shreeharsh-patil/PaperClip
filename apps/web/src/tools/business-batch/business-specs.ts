import { f, money, number, pct, pick, plainNumber, positive, type Spec } from '../ub-suite/calc-specs'
import { amountToChequeWords, calcBreakEven, calcCommission, calcGstVat, calcMargin, calcMarkup, calcRoas, calcRoi, calcSalary, integerToIndianWords, integerToWords } from './business-core'

const orDash = (n: number, show: (n: number) => string) => Number.isFinite(n) ? show(n) : '—'
const CURRENCIES: Record<string, [string, string, string]> = {
  usd: ['US dollars', 'Dollars', 'Cents'], eur: ['Euros', 'Euros', 'Cents'], gbp: ['Pounds sterling', 'Pounds', 'Pence'],
  inr: ['Indian rupees (lakh, crore)', 'Rupees', 'Paise'],
}

export const businessSpecs: Record<string, Spec> = {
  'profit-margin-calculator': {
    fields: [f('cost', 'Cost', '1000'), f('revenue', 'Revenue or selling price', '1600')],
    compute: v => {
      const r = calcMargin(number(v, 'cost', 'the cost', 0), positive(v, 'revenue', 'revenue'))
      return { rows: [['Profit margin', pct(r.marginPct)], ['Gross profit', money(r.profit)], ['Markup', orDash(r.markupPct, pct)]] }
    },
  },
  'markup-calculator': {
    fields: [f('cost', 'Item cost', '1000'), f('markup', 'Markup (%)', '25', 'signed')],
    compute: v => {
      const r = calcMarkup(number(v, 'cost', 'the cost', 0), number(v, 'markup', 'markup', -100, 1e6))
      return { rows: [['Selling price', money(r.price)], ['Gross profit', money(r.profit)], ['Gross margin', r.price > 0 ? pct(r.marginPct) : '—']] }
    },
  },
  'break-even-calculator': {
    fields: [f('fixed', 'Fixed costs', '1000'), f('price', 'Price per unit', '50'), f('variable', 'Variable cost per unit', '20')],
    compute: v => {
      const r = calcBreakEven(number(v, 'fixed', 'fixed costs', 0), number(v, 'price', 'the price per unit', 0), number(v, 'variable', 'the variable cost', 0))
      return { rows: [['Break-even units', plainNumber(r.units)], ['Break-even revenue', money(r.revenue)], ['Contribution per unit', money(r.contribution)], ['Contribution margin', pct(r.contributionRatio)]] }
    },
  },
  'roi-calculator': {
    fields: [f('initial', 'Initial investment', '1000'), f('final', 'Final value', '1450'), f('years', 'Duration (years)', '2')],
    compute: v => {
      const r = calcRoi(positive(v, 'initial', 'the initial investment'), number(v, 'final', 'the final value', 0), positive(v, 'years', 'the duration', 1000))
      return { rows: [['Total ROI', pct(r.roiPct)], ['Net return', money(r.net)], ['Annualised return (CAGR)', orDash(r.cagrPct, pct)]] }
    },
  },
  'roas-calculator': {
    note: 'Clicks and impressions can be 0 if you do not have them.',
    fields: [f('spend', 'Ad spend', '1000'), f('revenue', 'Attributed revenue', '4200'), f('clicks', 'Clicks', '850'), f('impressions', 'Impressions', '42000')],
    compute: v => {
      const r = calcRoas(positive(v, 'spend', 'ad spend'), number(v, 'revenue', 'revenue', 0), number(v, 'clicks', 'clicks', 0), number(v, 'impressions', 'impressions', 0))
      return { rows: [['ROAS', `${money(r.roas)}×`], ['Revenue minus ad spend', money(r.profit)], ['CPC', orDash(r.cpc, money)], ['CPM', orDash(r.cpm, money)], ['CTR', orDash(r.ctr, pct)]] }
    },
  },
  'salary-converter': {
    note: 'Gross pay before tax. Bi-weekly pay is the annual figure over 26 periods; daily pay assumes five days a week.',
    fields: [f('amount', 'Pay amount', '45'), pick('basis', 'Pay basis', 'hourly', [['hourly', 'Hourly'], ['monthly', 'Monthly'], ['annual', 'Annual']]), f('hours', 'Hours per week', '40'), f('weeks', 'Weeks per year', '52')],
    compute: v => {
      const r = calcSalary(number(v, 'amount', 'the pay amount', 0), v.basis as 'hourly', positive(v, 'hours', 'hours per week', 168), positive(v, 'weeks', 'weeks per year', 53))
      return { rows: [['Annual', money(r.annual)], ['Monthly', money(r.monthly)], ['Bi-weekly', money(r.biweekly)], ['Weekly', money(r.weekly)], ['Daily', money(r.daily)], ['Hourly', money(r.hourly)]] }
    },
  },
  'commission-calculator': {
    fields: [f('base', 'Base salary', '1000'), f('sales', 'Total sales', '50000'), f('rate', 'Commission rate (%)', '5')],
    compute: v => {
      const r = calcCommission(number(v, 'base', 'the base salary', 0), number(v, 'sales', 'total sales', 0), number(v, 'rate', 'the commission rate', 0, 100))
      return { rows: [['Commission earned', money(r.commission)], ['Total compensation', money(r.totalComp)]] }
    },
  },
  'gst-vat-calculator': {
    fields: [f('amount', 'Amount', '1000'), f('rate', 'Tax rate (%)', '18'), pick('mode', 'Calculation', 'add', [['add', 'Add tax (amount excludes it)'], ['remove', 'Extract tax (amount includes it)']])],
    compute: v => {
      const r = calcGstVat(number(v, 'amount', 'the amount', 0, 1e12), number(v, 'rate', 'the tax rate', 0, 1000), v.mode as 'add')
      return { rows: [['Net amount', money(r.net)], ['Tax amount', money(r.tax)], ['Gross total', money(r.gross)]] }
    },
  },
  'amount-in-words': {
    fields: [f('amount', 'Amount', '12450.75'), pick('currency', 'Currency', 'usd', Object.entries(CURRENCIES).map(([k, [label]]) => [k, label] as const))],
    compute: v => {
      const [, major, minor] = CURRENCIES[v.currency]
      return { rows: [['Cheque words', amountToChequeWords(number(v, 'amount', 'the amount', 0), major, minor, v.currency === 'inr' ? integerToIndianWords : integerToWords)]] }
    },
  },
}
