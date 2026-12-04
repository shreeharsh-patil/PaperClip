type Uint32Source = () => number;
export type RandomIndex = (exclusiveMaximum: number) => number;
const UINT32 = 4294967296;

export function uniformRandomIndex(
  max: number,
  source: Uint32Source = () => globalThis.crypto.getRandomValues(new Uint32Array(1))[0]!,
) {
  if (!Number.isInteger(max) || max < 1 || max > UINT32) throw new Error('Invalid random range.');
  const ceiling = UINT32 - (UINT32 % max);
  for (let tries = 0; tries < 128; tries++) {
    const roll = source();
    if (!Number.isInteger(roll) || roll < 0 || roll >= UINT32) throw new Error('Invalid random sample.');
    if (roll < ceiling) return roll % max;
  }
  throw new Error('The random source did not return an acceptable sample. Try again.');
}

export function integer(input: string, label: string, min: number, max: number) {
  const raw = input.trim();
  if (raw.length > 12 || !/^[+-]?\d+$/.test(raw)) throw new Error(`${label} must be a whole number.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be between ${min} and ${max}.`);
  }
  return value;
}

export function randomNumbers(min: number, max: number, count: number, unique: boolean, random: RandomIndex = uniformRandomIndex) {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < -1e9 || max > 1e9 || min > max) {
    throw new Error('Enter an ordered integer range from −1,000,000,000 to 1,000,000,000.');
  }
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('Generate between 1 and 100 numbers.');
  const span = max - min + 1;
  if (unique && count > span) throw new Error('The range does not contain enough distinct values.');
  if (!unique) return Array.from({ length: count }, () => min + random(span));
  // A partial Fisher–Yates shuffle indexed through a sparse map bounds memory by count, not range.
  const swaps = new Map<number, number>();
  return Array.from({ length: count }, (_, i) => {
    const index = i + random(span - i);
    const value = swaps.get(index) ?? index;
    swaps.set(index, swaps.get(i) ?? i);
    return min + value;
  });
}

export function dice(sides: number, count: number, random: RandomIndex = uniformRandomIndex) {
  if (!Number.isInteger(sides) || sides < 2 || sides > 1000) throw new Error('Choose between 2 and 1,000 sides.');
  return randomNumbers(1, sides, count, false, random);
}
export const coin = (random: RandomIndex = uniformRandomIndex) => random(2) === 0 ? 'Heads' : 'Tails';

export function randomChoice(source: string, random: RandomIndex = uniformRandomIndex) {
  if (source.length > 12_000) throw new Error('Keep the list below 12,000 characters.');
  const values = source.split(/\r\n?|\n/).map(value => value.trim()).filter(Boolean);
  if (values.length < 2 || values.length > 250) throw new Error('Enter between 2 and 250 choices, one per line.');
  if (new Set(values).size !== values.length) throw new Error('Each choice must be unique.');
  return values[random(values.length)]!;
}

export function timeSeconds(value: string) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) {
    throw new Error('Enter a valid 24-hour time, HH:MM or HH:MM:SS.');
  }
  const [hours, minutes, seconds = 0] = value.split(':').map(Number);
  return hours! * 3600 + minutes! * 60 + seconds;
}
export function timeDuration(start: string, end: string, nextDay: boolean) {
  const run = timeSeconds(end) - timeSeconds(start) + (nextDay ? 86_400 : 0);
  if (run < 0) throw new Error('The end time is earlier. Select next day for an overnight duration.');
  return run;
}
export function timeParts(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return { hours: Math.floor(whole / 3600), minutes: Math.floor(whole / 60) % 60, seconds: whole % 60 };
}
const pad = (value: number) => String(value).padStart(2, '0');
export function displaySeconds(total: number) {
  const t = timeParts(total);
  return [t.hours, t.minutes, t.seconds].map(pad).join(':');
}
export function elapsedMilliseconds(previous: number, started: number | null, now: number) {
  return previous + (started === null ? 0 : Math.max(0, now - started));
}
export function remainingMilliseconds(duration: number, previous: number, started: number | null, now: number) {
  return Math.max(0, duration - elapsedMilliseconds(previous, started, now));
}
export function beatInterval(bpm: number) {
  if (!Number.isInteger(bpm) || bpm < 30 || bpm > 300) throw new Error('Tempo must be 30–300 BPM.');
  return 60 / bpm;
}
export function zonedTime(date: Date, timeZone: string) {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const parts = Object.fromEntries(format.formatToParts(date).map(({type,value}) => [type,value]));
  return { clock: `${parts.hour}:${parts.minute}:${parts.second}`, date: `${parts.weekday}, ${parts.day} ${parts.month} ${parts.year}` };
}
