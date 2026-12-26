export const MAX_SOURCE = 512 * 1024;
const MAX_OUTPUT = 2 * 1024 * 1024;
const MAX_DIFF_WORK = 1_000_000;
const MAX_INSPECT = 2_000;

type DiffRow = { type: 'same' | 'added' | 'removed'; value: string };
type Measure = { label: string; value: string };
export type TextResult = { output: string; summary?: string; rows?: DiffRow[]; measures?: Measure[] };
export type TextOptions = {
  other?: string; find?: string; replace?: string; caseSensitive?: boolean; firstOnly?: boolean; start?: number;
  removeNumbers?: boolean; readingSpeed?: number; speakingSpeed?: number; ascii?: boolean; unique?: boolean;
};
export const textToolIds = [
  'reverse-lines', 'find-replace', 'text-diff', 'line-numbers', 'reading-time', 'slug-generator',
  'extract-urls', 'extract-emails', 'extract-hashtags', 'extract-mentions', 'whitespace-visualizer', 'unicode-inspector',
] as const;
export type TextToolId = (typeof textToolIds)[number];

const checkInput = (source: string) => {
  if (source.length > MAX_SOURCE || new TextEncoder().encode(source).length > MAX_SOURCE) {
    throw new Error('Text exceeds 512 KiB. Try a smaller document.');
  }
};

function lineParts(text: string) {
  const pieces = text.split(/(\r\n|\r|\n)/);
  const values = pieces.filter((_value, i) => i % 2 === 0);
  const separators = pieces.filter((_value, i) => i % 2 === 1);
  if (separators.length && values.at(-1) === '') values.pop();
  return { values, separators };
}
function joinLines(values: string[], separators: string[]) {
  return values.map((line, i) => line + (separators[i] || '')).join('');
}

export function reverseLines(text: string) {
  const { values, separators } = lineParts(text);
  return joinLines(values.reverse(), separators);
}

export function literalReplace(input: string, search: string, replacement: string, caseSensitive: boolean, firstOnly: boolean): TextResult {
  if (!search) throw new Error('Enter text to find first.');
  if (search.length > 2048) throw new Error('Find text is too long (limit 2,048 characters).');
  const literal = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(literal, caseSensitive ? 'gu' : 'giu');
  const pieces: string[] = [];
  let previous = 0;
  let matches = 0;
  let outputLength = 0;
  for (const hit of input.matchAll(pattern)) {
    const index = hit.index!;
    outputLength += index - previous + replacement.length;
    if (outputLength > MAX_OUTPUT) throw new Error('The replacement would produce more than 2 MiB of text.');
    pieces.push(input.slice(previous, index), replacement);
    previous = index + hit[0].length;
    matches += 1;
    if (firstOnly) break;
  }
  if (outputLength + input.length - previous > MAX_OUTPUT) throw new Error('The replacement would produce more than 2 MiB of text.');
  pieces.push(input.slice(previous));
  return { output: pieces.join(''), summary: `${matches.toLocaleString()} ${matches === 1 ? 'replacement' : 'replacements'}` };
}

export function diffText(before: string, after: string): TextResult {
  const a = before ? before.split(/\r\n|\r|\n/) : [];
  const b = after ? after.split(/\r\n|\r|\n/) : [];
  if (a.length + b.length > 4000 || (a.length + 1) * (b.length + 1) > MAX_DIFF_WORK) {
    throw new Error('These documents are too large to compare together. Try comparing sections of up to 1,000 lines each.');
  }
  const width = b.length + 1;
  const scores = new Uint16Array((a.length + 1) * width);
  for (let x = a.length - 1; x >= 0; x -= 1) {
    for (let y = b.length - 1; y >= 0; y -= 1) {
      const i = x * width + y;
      scores[i] = a[x] === b[y] ? scores[i + width + 1] + 1 : Math.max(scores[i + 1], scores[i + width]);
    }
  }
  const rows: DiffRow[] = [];
  let x = 0;
  let y = 0;
  let added = 0;
  let removed = 0;
  while (x < a.length || y < b.length) {
    if (x < a.length && y < b.length && a[x] === b[y]) {
      rows.push({ type: 'same', value: a[x++] }); y += 1;
    } else if (x < a.length && (y === b.length || scores[(x + 1) * width + y] >= scores[x * width + y + 1])) {
      rows.push({ type: 'removed', value: a[x++] }); removed += 1;
    } else {
      rows.push({ type: 'added', value: b[y++] }); added += 1;
    }
  }
  return {
    rows,
    output: rows.map(row => `${row.type === 'added' ? '+' : row.type === 'removed' ? '-' : ' '} ${row.value}`).join('\n'),
    summary: `${added.toLocaleString()} added · ${removed.toLocaleString()} removed`,
  };
}

export function numberLines(source: string, start: number, remove: boolean) {
  const { values, separators } = lineParts(source);
  if (remove) return joinLines(values.map(line => line.replace(/^\s*\d+[.):][ \t]+/, '')), separators);
  if (!Number.isSafeInteger(start) || start < 0 || start > 1_000_000) throw new Error('Start must be a whole number from 0 to 1,000,000.');
  if (!source) return '';
  return joinLines(values.map((line, i) => `${start + i}. ${line}`), separators);
}

function duration(seconds: number) {
  if (!seconds) return '0 sec';
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return [minutes ? `${minutes} min` : '', secs ? `${secs} sec` : ''].filter(Boolean).join(' ');
}
const wordSegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
const graphemeSegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export function readingTime(source: string, readingSpeed: number, speakingSpeed: number): TextResult {
  if (![readingSpeed, speakingSpeed].every(n => Number.isFinite(n) && n >= 30 && n <= 1200)) {
    throw new Error('Enter reading and speaking speeds between 30 and 1,200 words per minute.');
  }
  let words = 0;
  if (wordSegmenter) {
    for (const segment of wordSegmenter.segment(source)) if (segment.isWordLike) words += 1;
  } else {
    words = source.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu)?.length ?? 0;
  }
  const measures = [
    { label: 'Words', value: words.toLocaleString() },
    { label: 'Reading', value: duration(Math.ceil(words * 60 / readingSpeed)) },
    { label: 'Speaking', value: duration(Math.ceil(words * 60 / speakingSpeed)) },
  ];
  return { measures, output: `${words} words\nReading: ${measures[1].value} at ${readingSpeed} wpm\nSpeaking: ${measures[2].value} at ${speakingSpeed} wpm` };
}

export function makeSlug(source: string, ascii: boolean) {
  const folded = ascii
    ? source.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/æ/gi, 'ae').replace(/ø/gi, 'o').replace(/ł/gi, 'l')
      .replace(/ẞ/g, 'ss').replace(/œ/gi, 'oe').replace(/[đð]/gi, 'd').replace(/þ/gi, 'th').replace(/ı/g, 'i').replace(/ħ/gi, 'h')
    : source.normalize('NFC');
  const lowered = folded.toLowerCase().replace(/['’]/g, '');
  const pattern = ascii ? /[^a-z0-9]+/g : /[^\p{L}\p{M}\p{N}]+/gu;
  return lowered.replace(pattern, '-').replace(/^-+|-+$/g, '');
}

function removeUrlTail(candidate: string) {
  let url = candidate.replace(/[.,!?;:…»”’]+$/u, '');
  for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}']]) {
    let balance = 0;
    for (const char of url) if (char === open) balance += 1; else if (char === close) balance -= 1;
    while (balance < 0 && url.endsWith(close)) { url = url.slice(0, -1); balance += 1; }
  }
  return url;
}

export function extractValues(source: string, type: 'urls' | 'emails' | 'hashtags' | 'mentions', unique: boolean): TextResult {
  let found: string[];
  const outsideLinks = () => source.replace(/(?:https?:\/\/|www\.)[^\s<>"'“”]+/giu, ' ');
  switch (type) {
    case 'urls':
      found = (source.match(/(?<![\p{L}\p{N}_@])(?:https?:\/\/|www\.)[^\s<>"'“”]+/giu) ?? [])
        .map(removeUrlTail).filter(candidate => {
          try {
            const url = new URL(/^www\./i.test(candidate) ? 'https://' + candidate : candidate);
            return ['https:', 'http:'].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password;
          } catch { return false; }
        });
      break;
    case 'emails':
      found = outsideLinks().match(/(?<![A-Z0-9.!#$%&'*+/=?^_`{|}~-])[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)*\.[A-Z]{2,63}(?![A-Z0-9_-])/gi) ?? [];
      found = found.filter(email => {
        const part = email.slice(0, email.indexOf('@'));
        return !part.startsWith('.') && !part.endsWith('.') && !part.includes('..');
      });
      break;
    case 'hashtags': found = outsideLinks().match(/(?<![\p{L}\p{M}\p{N}_#])#[\p{L}\p{N}_][\p{L}\p{M}\p{N}_]*/gu) ?? []; break;
    case 'mentions': found = outsideLinks().match(/(?<![\p{L}\p{M}\p{N}_@.+-])@[\p{L}\p{N}_][\p{L}\p{M}\p{N}_]*/gu) ?? []; break;
  }
  if (unique) found = [...new Set(found)];
  return { output: found.join('\n'), summary: `${found.length.toLocaleString()} ${found.length === 1 ? 'match' : 'matches'}` };
}

const visibleWhitespace: Record<string, string> = {
  ' ': '·', '\t': '⇥', '\n': '↵\n', '\r': '␍', '\u00a0': '⍽', '\u200b': '[ZWSP]',
  '\u200c': '[ZWNJ]', '\u200d': '[ZWJ]', '\u2028': '[LS]', '\u2029': '[PS]', '\ufeff': '[BOM]',
  '\u00ad': '[SHY]', '\u200e': '[LRM]', '\u200f': '[RLM]', '\u061c': '[ALM]', '\u2060': '[WJ]', '\u202f': '[NNBSP]', '\u3000': '[IDSP]', '\u180e': '[MVS]',
  '\u2009': '[THSP]', '\u200a': '[HSP]', '\u2003': '[EMSP]', '\u2002': '[ENSP]', '\u0085': '[NEL]', '\v': '[VT]', '\f': '[FF]',
};
const codeLabel = (char: string) => `[U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`;
export function revealWhitespace(source: string) {
  return source.replace(/[\p{Z}\p{Cf}\t\r\n\v\f\u0085]/gu, char => visibleWhitespace[char] ?? codeLabel(char));
}

export function inspectUnicode(source: string): TextResult {
  const chars = Array.from(source);
  if (chars.length > MAX_INSPECT) throw new Error(`Inspect up to ${MAX_INSPECT.toLocaleString()} code points at a time.`);
  const encoder = new TextEncoder();
  const hex = (n: number, width: number) => n.toString(16).toUpperCase().padStart(width, '0');
  let graphemes = 0;
  if (graphemeSegmenter) for (const _ of graphemeSegmenter.segment(source)) graphemes += 1;
  const measures = [
    { label: 'Code points', value: String(chars.length) },
    { label: 'Graphemes', value: graphemeSegmenter ? String(graphemes) : 'Unavailable' },
    { label: 'UTF-8 bytes', value: String(encoder.encode(source).length) },
  ];
  return {
    output: chars.map((char, i) => {
      const display = visibleWhitespace[char]?.trimEnd() || JSON.stringify(char);
      const bytes = Array.from(encoder.encode(char), byte => hex(byte, 2)).join(' ');
      return `${i + 1}\tU+${hex(char.codePointAt(0)!, 4)}\t${display}\t${bytes}`;
    }).join('\n'),
    measures,
  };
}

export function runTextTool(id: TextToolId, source: string, options: TextOptions = {}): TextResult {
  checkInput(source);
  if (id !== 'text-diff' && !source) return { output: '' };
  switch (id) {
    case 'reverse-lines': return { output: reverseLines(source) };
    case 'find-replace': return literalReplace(source, options.find || '', options.replace ?? '', options.caseSensitive ?? true, options.firstOnly ?? false);
    case 'text-diff': checkInput(options.other ?? ''); return diffText(source, options.other ?? '');
    case 'line-numbers': return { output: numberLines(source, options.start ?? 1, options.removeNumbers ?? false) };
    case 'reading-time': return readingTime(source, options.readingSpeed ?? 238, options.speakingSpeed ?? 130);
    case 'slug-generator': return { output: makeSlug(source, options.ascii ?? false) };
    case 'extract-urls': return extractValues(source, 'urls', options.unique ?? true);
    case 'extract-emails': return extractValues(source, 'emails', options.unique ?? true);
    case 'extract-hashtags': return extractValues(source, 'hashtags', options.unique ?? true);
    case 'extract-mentions': return extractValues(source, 'mentions', options.unique ?? true);
    case 'whitespace-visualizer': return { output: revealWhitespace(source) };
    case 'unicode-inspector': return inspectUnicode(source);
  }
}
