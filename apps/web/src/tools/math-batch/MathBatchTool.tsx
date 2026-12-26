import { TextField } from '../../components/text-workspace/TextField'
import '../utility-workbench.css';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import {
  bigIntInput, compoundGrowth, convertBase, dateDifference, discount, fixedUnits, fraction, intInput, listInput,
  loanPayment, minorUnits, numberInput, simplifyRatio, splitBill, weightedAverage, workingDays,
} from './math-core';
import type { FractionOp } from './math-core';

type Field = { key: string; label: string; value: string; kind?: 'date' | 'decimal' | 'numeric' | 'list'; choices?: [string, string][] };
type Result = [string, string][];
type Spec = { fields: Field[]; note: string; evaluate: (v: Record<string, string>) => Result };
const f = (key: string, label: string, value: string, kind?: Field['kind']): Field => ({ key, label, value, kind });
const select = (key: string, label: string, value: string, choices: [string, string][]): Field => ({ key, label, value, choices });
const val = (v: Record<string, string>, key: string) => v[key] ?? '';
const num = (v: Record<string, string>, key: string, label: string, min: number, max: number) => numberInput(val(v, key), label, min, max);
const int = (v: Record<string, string>, key: string, label: string, min: number, max: number) => intInput(val(v, key), label, min, max);
const cents = (v: Record<string, string>, key: string, label: string, max: number) => minorUnits(val(v, key), label, max);
const big = (v: Record<string, string>, key: string, label: string) => bigIntInput(val(v, key), label);
const money = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const format = (x: number) => x < 1e18 ? money.format(x) : x.toExponential(5);
const start = f('start', 'Start date', '2026-01-05', 'date');
const end = f('end', 'End date', '2026-01-09', 'date');

export const calculatorSpecs: Record<string, Spec> = {
  'emi-calculator': {
    note: 'Equal monthly payments, fixed nominal annual rate, and no fees or early payments. Currency-agnostic estimate only.',
    fields: [f('principal', 'Loan principal', '12000', 'decimal'), f('rate', 'Annual rate (%)', '6', 'decimal'), f('months', 'Term (months)', '12', 'numeric')],
    evaluate: v => {
      const result = loanPayment(num(v, 'principal', 'Principal', 0.01, 1e12), num(v, 'rate', 'Annual rate', 0, 200), int(v, 'months', 'Term', 1, 1200));
      return [['Monthly payment', format(result.payment)], ['Total paid', format(result.total)], ['Total interest', format(result.interest)]];
    },
  },
  'compound-interest': {
    note: 'Fixed annual rate with no deposits, tax, or fees. The duration must match whole compounding periods.',
    fields: [f('principal', 'Starting balance', '1000', 'decimal'), f('rate', 'Annual rate (%)', '10', 'decimal'), f('years', 'Years', '2', 'decimal'),
      select('frequency', 'Compounding', '1', [['1','Annually'],['2','Twice per year'],['4','Quarterly'],['12','Monthly'],['365','Daily (365/year)']])],
    evaluate: v => {
      const result = compoundGrowth(num(v, 'principal', 'Starting balance', 0, 1e12), num(v, 'rate', 'Annual rate', -99, 200), num(v, 'years', 'Years', 0, 100), int(v, 'frequency', 'Frequency', 1, 365));
      return [['Final balance', format(result.total)], ['Interest gained or lost', format(result.interest)]];
    },
  },
  'discount-calculator': {
    note: 'A single discount from the original price. Saving is rounded to the nearest currency hundredth before subtraction.',
    fields: [f('amount', 'Original price', '120.00', 'decimal'), f('discount', 'Discount (%)', '25', 'decimal')],
    evaluate: v => {
      const result = discount(cents(v, 'amount', 'Original price', 1e12), cents(v, 'discount', 'Discount', 100));
      return [['Final price', fixedUnits(result.total)], ['You save', fixedUnits(result.saving)]];
    },
  },
  'tip-calculator': {
    note: 'Uses the bill you enter as the tip base. Split amounts allocate every hundredth, even when the total does not divide evenly.',
    fields: [f('bill', 'Bill amount', '48.00', 'decimal'), f('tip', 'Tip (%)', '20', 'decimal'), f('people', 'People splitting the bill', '3', 'numeric')],
    evaluate: v => {
      const people = BigInt(int(v, 'people', 'People', 1, 10000));
      const result = splitBill(cents(v, 'bill', 'Bill', 1e12), cents(v, 'tip', 'Tip', 100), people);
      return [['Tip', fixedUnits(result.tip)], ['Total bill', fixedUnits(result.total)],
        ['Split', result.extraShares === 0n ? `${fixedUnits(result.share)} each` : `${result.extraShares} pay ${fixedUnits(result.share + 1n)}; ${people - result.extraShares} pay ${fixedUnits(result.share)}`]];
    },
  },
  'ratio-calculator': {
    note: 'Reduces both non-negative integer terms by their greatest common divisor. 0:0 is not a ratio.',
    fields: [f('a', 'First term', '84', 'numeric'), f('b', 'Second term', '36', 'numeric')],
    evaluate: v => {
      const result = simplifyRatio(big(v, 'a', 'First term'), big(v, 'b', 'Second term'));
      return [['Simplified ratio', `${result.a} : ${result.b}`], ['Common divisor', result.divisor.toString()]];
    },
  },
  'fraction-calculator': {
    note: 'The result is exact, reduced to lowest terms with a positive denominator.',
    fields: [f('a', 'First numerator', '2'), f('b', 'First denominator', '3'),
      select('op', 'Operation', '+', [['+','Add'],['-','Subtract'],['*','Multiply'],['/','Divide']]),
      f('c', 'Second numerator', '3'), f('d', 'Second denominator', '4')],
    evaluate: v => {
      const result = fraction(big(v, 'a', 'First numerator'), big(v, 'b', 'First denominator'), big(v, 'c', 'Second numerator'), big(v, 'd', 'Second denominator'), val(v, 'op') as FractionOp);
      return [['Exact result', result.denominator === 1n ? result.numerator.toString() : `${result.numerator}/${result.denominator}`]];
    },
  },
  'number-base-converter': {
    note: 'Converts signed whole numbers exactly. Use digits 0–9 and A–Z without a prefix such as 0x.',
    fields: [f('text', 'Input number', '101101'), f('from', 'Input base', '2', 'numeric'), f('to', 'Output base', '16', 'numeric')],
    evaluate: v => [['Converted value', convertBase(val(v, 'text'), int(v, 'from', 'Input base', 2, 36), int(v, 'to', 'Output base', 2, 36))]],
  },
  'date-difference': {
    note: 'Counts calendar-day boundaries. Same day is zero; an end before the start gives a negative result. Time zones do not change the count.',
    fields: [start, end],
    evaluate: v => {
      const days = dateDifference(val(v, 'start'), val(v, 'end'));
      const absDays = Math.abs(days);
      return [['Signed difference', `${days} ${Math.abs(days) === 1 ? 'day' : 'days'}`], ['Absolute difference', `${Math.floor(absDays / 7)} weeks, ${absDays % 7} days`]];
    },
  },
  'working-days': {
    note: 'Working days are Monday–Friday. Public holidays are not excluded. The start is included; choose whether to count the end.',
    fields: [start, end, select('endMode', 'End-date counting', 'yes', [['yes','Include end date'],['no','Exclude end date']])],
    evaluate: v => {
      const result = workingDays(val(v, 'start'), val(v, 'end'), val(v, 'endMode') === 'yes');
      return [['Working days', result.weekdays.toString()], ['Weekend days', result.weekend.toString()], ['Calendar days counted', result.days.toString()]];
    },
  },
  'weighted-average': {
    note: 'Pair each value with its corresponding non-negative weight. Separate entries with commas or whitespace.',
    fields: [f('values', 'Values', '70, 80, 95', 'list'), f('weights', 'Weights', '2, 3, 5', 'list')],
    evaluate: v => {
      const result = weightedAverage(listInput(val(v, 'values'), 'Value', -1e12), listInput(val(v, 'weights'), 'Weight', 0));
      const display = new Intl.NumberFormat('en', { maximumSignificantDigits: 12 });
      return [['Weighted average', display.format(result.average)], ['Total weight', display.format(result.totalWeight)]];
    },
  },
};

function Calculator({ spec }: { spec: Spec }) {
  const id = useId();
  const initial = Object.fromEntries(spec.fields.map(field => [field.key, field.value]));
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [output, setOutput] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const change = (key: string, value: string) => {
    setValues(prev => ({ ...prev, [key]: value }));
    setError(''); setOutput(null);
  };
  const calculate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try { setOutput(spec.evaluate(values)); setError(''); }
    catch (reason) { setOutput(null); setError(reason instanceof Error ? reason.message : 'Please check the inputs.'); }
  };
  return <div className="utility-wb">
    <p id={`${id}-help`} className="wb-note">{spec.note}</p>
    <div className="wb-split">
    <form aria-describedby={`${id}-help`} onSubmit={calculate} className="wb-panel">
      <div className="wb-heading"><strong>Inputs</strong><span className="wb-kicker">Calculator</span></div>
      <div className="wb-controls">
        {spec.fields.map(field => {
          const fieldId = `${id}-${field.key}`;
          const classes = 'min-h-11 w-full min-w-0 rounded-md border border-input bg-background p-2 text-foreground';
          return <div key={field.key} className="grid min-w-0 gap-1">
            <label htmlFor={fieldId} className="text-sm font-medium">{field.label}</label>
            {field.choices
              ? <select id={fieldId} className={classes} value={values[field.key]} onChange={ev => change(field.key, ev.target.value)}>
                {field.choices.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              </select>
              : field.kind === 'list' ? <TextField workspaceName={field.label} id={fieldId} className={classes} maxLength={3100} rows={3} required
                  value={values[field.key]} onValueChange={value => change(field.key, value)} />
                : <input id={fieldId} className={classes} type={field.kind === 'date' ? 'date' : 'text'}
                  inputMode={field.kind === 'decimal' || field.kind === 'numeric' ? field.kind : undefined}
                  required maxLength={257} value={values[field.key]} onChange={ev => change(field.key, ev.target.value)} />}
          </div>;
        })}
      </div>
      <div className="wb-actions">
        <button type="submit" className="button button-primary">Calculate</button>
        <button type="button" className="button" onClick={() => { setValues(initial); setError(''); setOutput(null); }}>Reset</button>
      </div>
      {error && <p role="alert" className="wb-alert">{error}</p>}
    </form>
    <section className="wb-panel" aria-label="Calculation result" aria-live="polite" aria-atomic="true">
      <div className="wb-heading"><strong>Result</strong><span className="wb-kicker">Computed locally</span></div>
      {!output && <p className="wb-note">Press Calculate to see the result.</p>}
      {output && <dl className="wb-readout-list">
        {output.map(([label, value]) => <div className="min-w-0" key={label}>
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="break-all font-mono text-sm font-semibold">{value}</dd>
        </div>)}
      </dl>}
    </section>
    </div>
  </div>;
}

export default function MathBatchTool({ toolId }: { toolId: string; files?: File[] }) {
  const spec = Object.hasOwn(calculatorSpecs, toolId) ? calculatorSpecs[toolId] : undefined;
  return spec ? <Calculator key={toolId} spec={spec} /> : <p role="alert">This calculator is not available.</p>;
}
