import '../utility-workbench.css';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { calculateGradeAverage, MAX_GRADE_ROWS } from './gpa';
import type { GradeRow, GradeScale } from './gpa';
import './gpa.css';

type Row = GradeRow & { id: number };
const blank = (id: number): Row => ({ id, points: '', credits: '' });

export default function GpaCalculator({ toolId }: { toolId: string; files?: File[] }) {
  return <Calculator key={toolId} cumulative={toolId === 'cgpa-calculator'} />;
}

function Calculator({ cumulative }: { cumulative: boolean }) {
  const label = cumulative ? 'CGPA' : 'GPA';
  const unit = cumulative ? 'Semester' : 'Course';
  const pointsLabel = cumulative ? 'Semester GPA' : 'Grade points';
  const prefix = useId();
  const [scale, setScale] = useState<GradeScale>('10');
  const [rows, setRows] = useState(() => [blank(0), blank(1), blank(2)]);
  const [next, setNext] = useState(3);
  const [result, setResult] = useState<ReturnType<typeof calculateGradeAverage> | null>(null);
  const [error, setError] = useState('');
  const clear = () => { setResult(null); setError(''); };
  function change(row: number, field: keyof GradeRow, value: string) {
    setRows(list => list.map(entry => entry.id === row ? { ...entry, [field]: value } : entry));
    clear();
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      setResult(calculateGradeAverage(rows, scale));
      setError('');
    } catch (reason) {
      setResult(null);
      setError(reason instanceof Error ? reason.message : 'Calculation failed.');
    }
  }
  return <div className="utility-wb gpa-workspace">
    <p id={prefix + '-hint'} className="wb-note">
      {cumulative
        ? 'Use each semester’s GPA and graded credits on the same scale. Results can differ from your transcript when semester GPAs have already been rounded.'
        : 'Enter numeric grade points from your institution’s grading table and the credits for each course.'}
      {' '}Check your institution’s rules for pass/fail courses, repeated grades, and rounding. Nothing is uploaded or stored.
    </p>
    <div className="wb-split">
      <form className="wb-panel" aria-describedby={prefix + '-hint'} onSubmit={submit}>
        <div className="wb-heading"><strong>Inputs</strong><span className="wb-kicker">Grade calculator</span></div>
        <label className="gpa-field">
          <span className="wb-label">Grading scale</span>
          <select value={scale} onChange={event => { setScale(event.target.value === '4' ? '4' : '10'); clear(); }}>
            <option value="10">10-point scale</option>
            <option value="4">4-point scale</option>
          </select>
        </label>
        {rows.map((row, index) => <fieldset key={row.id} className="gpa-row">
          <legend>{unit} {index + 1}</legend>
          <label className="gpa-field">
            <span>{pointsLabel}</span>
            <input inputMode="decimal" type="text" value={row.points} maxLength={12}
              onChange={event => change(row.id, 'points', event.target.value)} />
          </label>
          <label className="gpa-field">
            <span>Credits</span>
            <input inputMode="decimal" type="text" value={row.credits} maxLength={12}
              onChange={event => change(row.id, 'credits', event.target.value)} />
          </label>
          {rows.length > 1 && <button aria-label={'Remove ' + unit.toLowerCase() + ' ' + (index + 1)} type="button"
            className="button" onClick={() => { setRows(list => list.filter(item => item.id !== row.id)); clear(); }}>Remove</button>}
        </fieldset>)}
        <div className="wb-actions">
          <button type="button" className="button" disabled={rows.length >= MAX_GRADE_ROWS}
            onClick={() => { setRows(list => [...list, blank(next)]); setNext(value => value + 1); }}>Add {unit.toLowerCase()}</button>
          <button type="submit" className="button button-primary">Calculate {label}</button>
          <button type="button" className="button" onClick={() => {
            setRows([blank(0), blank(1), blank(2)]);
            setNext(3);
            setScale('10');
            clear();
          }}>Clear</button>
        </div>
        {error && <p className="wb-alert" role="alert">{error}</p>}
      </form>
      <section className="wb-panel" aria-label="Calculation result" aria-live="polite" aria-atomic="true">
        <div className="wb-heading"><strong>Result</strong><span className="wb-kicker">Computed locally</span></div>
        {result ? <dl className="wb-readout-list">
          <div><dt>{label}</dt><dd>{result.average} / {scale}</dd></div>
          <div><dt>Total graded credits</dt><dd>{result.credits}</dd></div>
          <div><dt>{cumulative ? 'Semesters included' : 'Courses included'}</dt><dd>{result.includedRows}</dd></div>
        </dl> : <p className="wb-note">Enter grade points and credits, then calculate.</p>}
        <p className="wb-note">Each grade is multiplied by its credits. The result is the sum of those products divided by total graded credits, rounded to two decimal places.</p>
      </section>
    </div>
  </div>;
}
