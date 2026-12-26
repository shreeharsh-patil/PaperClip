import { TextField } from '../../components/text-workspace/TextField'
import '../utility-workbench.css';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  beatInterval, coin, dice, displaySeconds, elapsedMilliseconds, integer, randomChoice,
  randomNumbers, remainingMilliseconds, timeDuration, zonedTime,
} from './utility-core';

const controlClass = 'min-h-11 w-full rounded-md border border-input bg-background p-2 text-foreground';
const outputClass = 'wb-readout';
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Check the inputs and try again.';

function Input({ label, value, set, numeric = false, maxLength = 16, disabled = false }: {
  label: string; value: string; set: (v: string) => void; numeric?: boolean; maxLength?: number; disabled?: boolean;
}) {
  const id = useId();
  return <div className="grid min-w-0 gap-1">
    <label htmlFor={id} className="text-sm font-medium">{label}</label>
    <input id={id} className={controlClass} value={value} required maxLength={maxLength} disabled={disabled}
      inputMode={numeric ? 'numeric' : undefined} onChange={event => set(event.currentTarget.value)} />
  </div>;
}

function FormTool({ type }: { type: 'dice-roller' | 'random-picker' | 'random-number' | 'duration-calculator' }) {
  const id = useId();
  const [mode, setMode] = useState<'dice' | 'coin'>('dice');
  const [a, setA] = useState(type === 'dice-roller' ? '6' : type === 'duration-calculator' ? '09:15' : '1');
  const [b, setB] = useState(type === 'duration-calculator' ? '17:40' : '100');
  const [count, setCount] = useState('1');
  const [list, setList] = useState('Paper\nInk\nScissors');
  const [flag, setFlag] = useState(false);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const change = <T,>(set: (v:T) => void) => (value: T) => { set(value); setAnswer(''); setError(''); };
  const action = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(''); setAnswer('');
    try {
      if (type === 'dice-roller') {
        if (mode === 'coin') { setAnswer(coin()); return; }
        const rolls = dice(integer(a, 'Sides', 2, 1000), integer(count, 'Dice', 1, 100));
        setAnswer(`Rolls: ${rolls.join(', ')}. Total: ${rolls.reduce((sum, value) => sum + value, 0)}.`);
      } else if (type === 'random-picker') setAnswer(randomChoice(list));
      else if (type === 'random-number') {
        setAnswer(randomNumbers(integer(a, 'Minimum', -1e9, 1e9), integer(b, 'Maximum', -1e9, 1e9), integer(count, 'Count', 1, 100), flag).join(', '));
      } else {
        const result = timeDuration(a, b, flag);
        setAnswer(`${displaySeconds(result)} · ${result.toLocaleString()} seconds`);
      }
    } catch (reason) { setError(errorText(reason)); }
  };
  let fields: ReactNode;
  let note: string;
  let actionLabel: string;
  if (type === 'dice-roller') {
    note = 'Uses the browser’s cryptographic random source for unbiased outcomes.';
    actionLabel = mode === 'coin' ? 'Flip coin' : 'Roll dice';
    fields = <>
      <label className="grid gap-1 text-sm font-medium">Mode
        <select className={controlClass} value={mode} onChange={event => change(setMode)(event.currentTarget.value === 'coin' ? 'coin' : 'dice')}>
          <option value="dice">Dice</option><option value="coin">Coin</option>
        </select>
      </label>
      {mode === 'dice' && <>
        <Input label="Sides per die" value={a} set={change(setA)} numeric />
        <Input label="Number of dice" value={count} set={change(setCount)} numeric />
      </>}
    </>;
  } else if (type === 'random-picker') {
    note = 'Enter one unique choice per line. Blank lines don’t count.';
    actionLabel = 'Pick a choice';
    fields = <div className="grid gap-1 sm:col-span-2"><label htmlFor={`${id}-choices`} className="text-sm font-medium">Choices</label>
      <TextField workspaceName="Choices" id={`${id}-choices`} className={controlClass} rows={6} value={list} maxLength={12000} required onValueChange={value => change(setList)(value)} />
    </div>;
  } else if (type === 'random-number') {
    note = 'Both endpoints are included. Use the unique option to sample without replacement.';
    actionLabel = 'Generate numbers';
    fields = <>
      <Input label="Minimum" value={a} set={change(setA)} />
      <Input label="Maximum" value={b} set={change(setB)} />
      <Input label="Count" value={count} set={change(setCount)} numeric />
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={flag} onChange={event=>change(setFlag)(event.currentTarget.checked)} /> Unique values</label>
    </>;
  } else {
    note = 'Use 24-hour clock times: HH:MM or HH:MM:SS. This compares clock times, not dates or daylight-saving offsets.';
    actionLabel = 'Calculate duration';
    fields = <>
      <Input label="Start time" value={a} set={change(setA)} maxLength={8} />
      <Input label="End time" value={b} set={change(setB)} maxLength={8} />
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={flag} onChange={event=>change(setFlag)(event.currentTarget.checked)} /> End time is next day</label>
    </>;
  }
  return <div className="utility-wb">
    <p id={`${id}-help`} className="wb-note">{note}</p>
    <form aria-describedby={`${id}-help`} className="wb-panel" onSubmit={action}>
      <div className="wb-heading"><strong>Inputs</strong><span className="wb-kicker">Local utility</span></div>
      <div className="wb-controls">{fields}</div>
      <div className="wb-actions"><button className="button button-primary" type="submit">{actionLabel}</button></div>
    </form>
    {error && <p role="alert" className="wb-alert">{error}</p>}
    <div aria-live="polite">{answer && <p className={outputClass}>{answer}</p>}</div>
  </div>;
}

function Chronometer({ countdown }: { countdown: boolean }) {
  const [minutes, setMinutes] = useState('5');
  const [seconds, setSeconds] = useState('0');
  const [budget, setBudget] = useState(0);
  const [carried, setCarried] = useState(0);
  const [started, setStarted] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState('');
  const [laps, setLaps] = useState<number[]>([]);
  const [sound, setSound] = useState(true);
  const audio = useRef<AudioContext | null>(null);
  const soundOn = useRef(true);
  useEffect(() => { soundOn.current = sound; }, [sound]);
  useEffect(() => () => { void audio.current?.close().catch(() => {}); audio.current = null; }, []);
  const shown = countdown ? remainingMilliseconds(budget, carried, started, now) : elapsedMilliseconds(carried, started, now);
  useEffect(() => {
    if (started === null) return;
    const tick = () => {
      const sample = performance.now();
      setNow(sample);
      if (countdown && remainingMilliseconds(budget, carried, started, sample) === 0) {
        setCarried(budget);
        setFinished(true);
        if (soundOn.current && audio.current) beep(audio.current);
        setStarted(null);
      }
    };
    const timer = window.setInterval(tick, countdown ? 100 : 43);
    return () => window.clearInterval(timer);
  }, [started, carried, countdown, budget]);

  function start() {
    setError('');
    if (countdown && (budget === 0 || finished)) {
      try {
        const total = (integer(minutes, 'Minutes', 0, 1440) * 60 + integer(seconds, 'Seconds', 0, 59)) * 1000;
        if (total === 0) throw new Error('Enter a countdown greater than zero.');
        setBudget(total); setCarried(0);
      } catch (reason) { setError(errorText(reason)); return; }
    }
    if (countdown && typeof AudioContext !== 'undefined') {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => {});
    }
    const time = performance.now(); setNow(time); setStarted(time); setFinished(false);
  }
  function pause() {
    const time = performance.now();
    if (countdown && remainingMilliseconds(budget, carried, started, time) === 0) {
      setCarried(budget); setFinished(true);
    } else setCarried(elapsedMilliseconds(carried, started, time));
    setStarted(null); setNow(time);
  }
  function reset() {
    setStarted(null); setCarried(0); setBudget(0); setFinished(false); setError(''); setLaps([]);
  }
  function lap() {
    const value = elapsedMilliseconds(carried, started, performance.now());
    setLaps(previous => previous.length < 50 ? [...previous, value] : previous);
  }
  const stopwatchText = (value: number) => `${displaySeconds(value / 1000)}.${String(Math.floor(value / 10) % 100).padStart(2, '0')}`;
  const display = countdown
    ? displaySeconds(budget ? Math.ceil(shown / 1000) : Math.max(0, Number(minutes) || 0) * 60 + Math.max(0, Number(seconds) || 0))
    : stopwatchText(shown);
  return <div className="utility-wb">
    <p className="wb-note">Runs in this tab only. Closing or reloading the page resets it.</p>
    {countdown && <div className="wb-controls">
      <Input label="Minutes" value={minutes} set={setMinutes} numeric disabled={budget > 0 && !finished} maxLength={4} />
      <Input label="Seconds" value={seconds} set={setSeconds} numeric disabled={budget > 0 && !finished} maxLength={2} />
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={sound} onChange={event => setSound(event.currentTarget.checked)} /> Play a sound at zero</label>
    </div>}
    <p role="timer" aria-label={countdown ? 'Time remaining' : 'Elapsed time'} className="wb-readout wb-clock">{display}</p>
    <div className="wb-actions">
      {started === null ? <button className="button button-primary" type="button" onClick={start}>{finished ? 'Restart' : carried > 0 ? 'Resume' : 'Start'}</button>
        : <button className="button button-primary" type="button" onClick={pause}>Pause</button>}
      {!countdown && <button className="button" type="button" disabled={started === null || laps.length >= 50} onClick={lap}>Lap</button>}
      <button className="button" type="button" onClick={reset}>Reset</button>
    </div>
    {error && <p role="alert" className="wb-alert">{error}</p>}
    {finished && <p role="status" className="text-sm font-semibold">Time is up.</p>}
    {laps.length > 0 && <ol aria-label="Recorded laps" className="grid gap-2">
      {laps.map((total, index) => <li className={outputClass} key={index}>Lap {index + 1}: {stopwatchText(total - (laps[index - 1] ?? 0))} (total {stopwatchText(total)})</li>)}
    </ol>}
    {laps.length === 50 && <p className="wb-note">50 laps recorded. Reset to clear them.</p>}
  </div>;
}

/** Three short beeps. The context is opened by the Start click, because browsers block sound without one. */
function beep(context: AudioContext) {
  for (let i = 0; i < 3; i++) {
    const at = context.currentTime + 0.05 + i * 0.35, oscillator = context.createOscillator(), gain = context.createGain();
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at); oscillator.stop(at + 0.26);
  }
}

const cityZones = {
  UTC: 'UTC', London: 'Europe/London', Paris: 'Europe/Paris',
  'New York': 'America/New_York', 'Los Angeles': 'America/Los_Angeles',
  Dubai: 'Asia/Dubai', Kolkata: 'Asia/Kolkata', Singapore: 'Asia/Singapore',
  Tokyo: 'Asia/Tokyo', Sydney: 'Australia/Sydney', Auckland: 'Pacific/Auckland',
} as const;
type City = keyof typeof cityZones;

function WorldClock() {
  const [now, setNow] = useState<Date | null>(null);
  const [selected, setSelected] = useState<City[]>(['UTC', 'New York', 'Kolkata']);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick(); const task = window.setInterval(tick, 1000);
    return () => window.clearInterval(task);
  }, []);
  return <div className="utility-wb">
    <p className="wb-note">Based on this device’s clock. Time zones include their current daylight-saving rules.</p>
    <fieldset className="wb-panel wb-city-picker">
      <legend className="wb-label">Compare cities</legend>
      {Object.keys(cityZones).map(city => <label className="flex min-h-9 items-center gap-2 text-sm" key={city}>
        <input type="checkbox" checked={selected.includes(city as City)} onChange={event => {
          const enabled = event.currentTarget.checked;
          setSelected(previous => enabled ? [...previous, city as City] : previous.filter(item => item !== city));
        }} /> {city}
      </label>)}
    </fieldset>
    <ul aria-label="Local times" className="grid gap-2">
      {selected.map(city => {
        const time = now ? zonedTime(now, cityZones[city]) : null;
        return <li key={city} className={outputClass}>{city}: {time ? `${time.clock} · ${time.date}` : 'Loading local clock…'}</li>;
      })}
    </ul>
    {selected.length === 0 && <p className="wb-note">Select at least one city to compare.</p>}
  </div>;
}

function Metronome() {
  const [tempo, setTempo] = useState('100');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AudioContext | null>(null);
  const onHide = useRef<(() => void) | null>(null);
  const scheduler = useRef<number | null>(null);
  const stopAudio = () => {
    if (onHide.current) { document.removeEventListener('visibilitychange', onHide.current); onHide.current = null; }
    if (scheduler.current !== null) { window.clearInterval(scheduler.current); scheduler.current = null; }
    if (active.current) {
      const context = active.current; active.current = null;
      void context.close().catch(() => {});
    }
  };
  useEffect(() => () => stopAudio(), []);
  async function start() {
    if (active.current) return;
    setError('');
    try {
      const period = beatInterval(integer(tempo, 'Tempo', 30, 300));
      if (typeof AudioContext === 'undefined') throw new Error('This browser does not support Web Audio.');
      const context = new AudioContext();
      active.current = context;
      await context.resume();
      if (active.current !== context) return;
      let next = context.currentTime + 0.04;
      const schedule = () => {
        if (active.current !== context || context.state !== 'running') return;
        // After a stall, skip the missed beats but stay on the original grid.
        if (next < context.currentTime) next += Math.ceil((context.currentTime - next) / period) * period;
        // Background tabs run timers about once a second, so queue further ahead there.
        while (next < context.currentTime + (document.hidden ? 1.5 : 0.5)) {
          const oscillator = context.createOscillator(), gain = context.createGain();
          oscillator.frequency.value = 880;
          gain.gain.setValueAtTime(0.0001, next);
          gain.gain.exponentialRampToValueAtTime(0.10, next + 0.003);
          gain.gain.exponentialRampToValueAtTime(0.0001, next + 0.06);
          oscillator.connect(gain).connect(context.destination);
          oscillator.start(next); oscillator.stop(next + 0.065);
          next += period;
        }
      };
      schedule();
      scheduler.current = window.setInterval(schedule, 24);
      onHide.current = schedule;
      document.addEventListener('visibilitychange', schedule);
      setRunning(true);
    } catch (reason) {
      if (active.current) stopAudio();
      setRunning(false); setError(errorText(reason));
    }
  }
  return <div className="utility-wb">
    <p className="wb-note">Starts sound only after you press the button. Stops when you leave this tool.</p>
    <Input label="Tempo (beats per minute)" value={tempo} set={setTempo} disabled={running} numeric maxLength={3} />
    <div className="wb-actions">{running
      ? <button className="button button-primary" type="button" onClick={() => { stopAudio(); setRunning(false); }}>Stop metronome</button>
      : <button className="button button-primary" type="button" onClick={() => void start()}>Start metronome</button>}</div>
    {error && <p role="alert" className="wb-alert">{error}</p>}
    <p role="status" className="wb-note">{running ? `Playing at ${tempo} BPM.` : 'Metronome stopped.'}</p>
  </div>;
}

export default function MoreUtilitiesTool({ toolId }: { toolId: string; files?: File[] }) {
  switch (toolId) {
    case 'dice-roller': case 'random-picker': case 'random-number': case 'duration-calculator':
      return <FormTool key={toolId} type={toolId} />;
    case 'timer': return <Chronometer key={toolId} countdown />;
    case 'stopwatch': return <Chronometer key={toolId} countdown={false} />;
    case 'world-clock': return <WorldClock />;
    case 'metronome': return <Metronome />;
    default: return <p role="alert">This utility is not available.</p>;
  }
}
