/** Pure parsing and serialization for the local-only data studios. */
export const MAX_TEXT_LENGTH = 2 * 1024 * 1024;
const MAX_DEPTH = 100;
const MAX_CELLS = 300_000;
const MAX_COLUMNS = 512;
export type Delimiter = ',' | ';' | '\t' | '|';
const DELIMITERS: Delimiter[] = [',', ';', '\t', '|'];

export class DataParseError extends Error {
  constructor(message: string, source: string, offset: number) {
    const lines = source.slice(0, offset).split(/\r\n|[\r\n]/);
    super(`${message} (line ${lines.length}, column ${(lines.at(-1)?.length ?? 0) + 1}).`);
    this.name = 'DataParseError';
  }
}

function checkLength(source: string) {
  if (source.length > MAX_TEXT_LENGTH) throw new Error('Input is too large. The studio accepts up to 2 MiB of text.');
}

/** Decode a local text file, honouring UTF-8 and UTF-16 byte-order marks (Excel's "Unicode text" is UTF-16). */
export function decodeText(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { throw new Error('Could not read this file as UTF-8 text. Export it as UTF-8 and try again.'); }
}

export function parseCsv(input: string, delimiter: Delimiter = ','): string[][] {
  checkLength(input);
  const source = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  if (!source) return rows;
  let row: string[] = [];
  let field = '';
  let state: 'unquoted' | 'quoted' | 'closed' = 'unquoted';
  let cells = 0;
  let rowPending = false;
  const endField = () => {
    if (row.length >= MAX_COLUMNS) throw new Error(`A row exceeds the ${MAX_COLUMNS}-column limit.`);
    if (++cells > MAX_CELLS) throw new Error('The table is too large. Try a smaller CSV file.');
    row.push(field);
    field = '';
    state = 'unquoted';
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
    rowPending = false;
  };
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    rowPending = true;
    if (state === 'quoted') {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        state = 'closed';
      } else {
        field += char;
      }
    } else if (char === delimiter) {
      endField();
    } else if (char === '\r' || char === '\n') {
      endRow();
      if (char === '\r' && source[i + 1] === '\n') i += 1;
    } else if (state === 'closed') {
      throw new DataParseError('Expected a delimiter or line break after a closing quote', source, i);
    } else if (char === '"') {
      if (field) throw new DataParseError('Unexpected quote inside an unquoted field', source, i);
      state = 'quoted';
    } else {
      field += char;
    }
  }
  if ((state as string) === 'quoted') throw new DataParseError('Unclosed quoted field', source, source.length);
  if (rowPending) endRow();
  return rows;
}

export function detectDelimiter(source: string): Delimiter {
  checkLength(source);
  // Count separators per logical record, skipping quoted values and sampling a
  // few records. Do not silently fall back to a different delimiter on a later
  // parse error.
  const records: number[][] = [];
  let counts = [0, 0, 0, 0];
  let quote = false;
  let fieldStart = true;
  for (let i = source[0] === '\uFEFF' ? 1 : 0; i < source.length && records.length < 20; i += 1) {
    const c = source[i];
    if (quote) {
      if (c === '"' && source[i + 1] === '"') i += 1;
      else if (c === '"') quote = false;
    } else if (c === '"' && fieldStart) {
      quote = true;
      fieldStart = false;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i += 1;
      records.push(counts);
      counts = [0, 0, 0, 0];
      fieldStart = true;
    } else {
      const d = DELIMITERS.indexOf(c as Delimiter);
      if (d !== -1) counts[d] += 1;
      fieldStart = d !== -1;
    }
  }
  if (counts.some(Boolean)) records.push(counts);
  let best = -1;
  let choice: Delimiter = ',';
  for (let i = 0; i < DELIMITERS.length; i += 1) {
    const histogram = new Map<number, number>();
    for (const record of records) {
      if (record[i]) histogram.set(record[i], (histogram.get(record[i]) ?? 0) + 1);
    }
    for (const [separators, matches] of histogram) {
      const score = matches * 10 + Math.min(separators, 8);
      if (score > best) {
        best = score;
        choice = DELIMITERS[i];
      }
    }
  }
  return choice;
}

export function serializeCsv(rows: readonly (readonly string[])[], delimiter: Delimiter = ',', protect = false) {
  const escape = (cell: string) => {
    const dangerous = /^[\t\r\n]/.test(cell) ||
      (/^[\u0000-\u0020]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/.test(cell) && !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(cell));
    const value = protect && dangerous ? "'" + cell : cell;
    return value === '' || /[\r\n"]/.test(value) || value.includes(delimiter)
      ? `"${value.replace(/"/g, '""')}"` : value;
  };
  return rows.map((row) => row.map(escape).join(delimiter)).join('\r\n');
}

export type JsonValue =
  | { kind: 'object'; entries: [string, JsonValue][] }
  | { kind: 'array'; items: JsonValue[] }
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'null' };

export function parseJson(input: string): JsonValue {
  checkLength(input);
  const source = input.replace(/^\uFEFF/, '');
  const numberPattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  let offset = 0;
  let visited = 0;
  const fail = (message: string): never => { throw new DataParseError(message, source, offset); };
  const whitespace = () => { while (/[ \r\n\t]/.test(source.charAt(offset)) && offset < source.length) offset += 1; };
  const take = (char: string) => {
    whitespace();
    if (source[offset] !== char) return false;
    offset += 1;
    return true;
  };
  const string = (): string => {
    const start = offset;
    if (source[offset] !== '"') return fail('Expected a quoted string');
    offset += 1;
    while (offset < source.length) {
      const char = source[offset++];
      if (char === '"') {
        try { return JSON.parse(source.slice(start, offset)) as string; }
        catch { return fail('Invalid string escape'); }
      }
      if (char === '\\') offset += 1;
      else if (char.charCodeAt(0) < 32) { offset -= 1; return fail('Unescaped control character in string'); }
    }
    offset = source.length;
    return fail('Unclosed string');
  };
  const value = (depth: number): JsonValue => {
    if (depth > MAX_DEPTH) return fail(`JSON is nested more than ${MAX_DEPTH} levels`);
    if (++visited > MAX_CELLS) return fail('JSON contains too many values');
    whitespace();
    if (take('{')) {
      const entries: [string, JsonValue][] = [];
      const keys = new Set<string>();
      if (take('}')) return { kind: 'object', entries };
      do {
        whitespace();
        const key = string();
        if (keys.has(key)) return fail('Duplicate object key');
        keys.add(key);
        if (!take(':')) return fail('Expected a colon after an object key');
        entries.push([key, value(depth + 1)]);
        if (take('}')) return { kind: 'object', entries };
      } while (take(','));
      return fail("Expected ',' or '}'");
    }
    if (take('[')) {
      const items: JsonValue[] = [];
      if (take(']')) return { kind: 'array', items };
      do {
        items.push(value(depth + 1));
        if (take(']')) return { kind: 'array', items };
      } while (take(','));
      return fail("Expected ',' or ']'");
    }
    if (source[offset] === '"') return { kind: 'string', value: string() };
    if (source.startsWith('true', offset)) { offset += 4; return { kind: 'boolean', value: true }; }
    if (source.startsWith('false', offset)) { offset += 5; return { kind: 'boolean', value: false }; }
    if (source.startsWith('null', offset)) { offset += 4; return { kind: 'null' }; }
    numberPattern.lastIndex = offset;
    const number = numberPattern.exec(source);
    if (number) { offset = numberPattern.lastIndex; return { kind: 'number', value: number[0] }; }
    return fail('Expected a JSON value');
  };
  const root = value(0);
  whitespace();
  if (offset !== source.length) return fail('Unexpected text after JSON value');
  return root;
}

export function formatJson(root: JsonValue, indent = 2): string {
  const compact = indent < 1;
  const pad = (depth: number) => ' '.repeat(indent * depth);
  const join = (open: string, close: string, members: string[], depth: number) =>
    !members.length ? open + close
      : compact ? open + members.join(',') + close
        : `${open}\n${pad(depth + 1)}${members.join(',\n' + pad(depth + 1))}\n${pad(depth)}${close}`;
  const visit = (v: JsonValue, depth: number): string => {
    switch (v.kind) {
      case 'object': return join('{', '}', v.entries.map(([key, child]) =>
        JSON.stringify(key) + (compact ? ':' : ': ') + visit(child, depth + 1)), depth);
      case 'array': return join('[', ']', v.items.map(child => visit(child, depth + 1)), depth);
      case 'string': return JSON.stringify(v.value);
      case 'number':
      case 'boolean': return String(v.value);
      case 'null': return 'null';
    }
  };
  return visit(root, 0);
}

export interface TableData { columns: string[]; rows: string[][]; }

export function csvTable(records: string[][], header: boolean): TableData {
  const width = records.reduce((max, row) => Math.max(max, row.length), 0);
  const columns = Array.from({ length: width }, (_, i) => (header && records[0]?.[i]) || `Column ${i + 1}`);
  const rows = header ? records.slice(1) : records;
  // An empty line in a multi-column file is a gap between records, not a record.
  return { columns, rows: width > 1 ? rows.filter(row => row.length > 1 || row[0] !== '') : rows };
}

export function tableToJson(table: TableData): JsonValue {
  if (table.columns.length * table.rows.length > MAX_CELLS) throw new Error("This table is too large to convert to JSON. Filter rows or use CSV export.");
  const used = new Set<string>();
  const columns = table.columns.map((name) => {
    let key = name;
    let suffix = 2;
    while (used.has(key)) key = `${name} (${suffix++})`;
    used.add(key);
    return key;
  });
  return { kind: 'array', items: table.rows.map(row => ({ kind: 'object', entries: columns.map((key, i) =>
    [key, i < row.length ? { kind: 'string', value: row[i] } : { kind: 'null' }]) })) };
}

export function jsonTable(root: JsonValue): TableData {
  const values = root.kind === 'array' ? root.items : [root];
  if (!values.length) return { columns: [], rows: [] };
  const scalar = (v?: JsonValue) => !v ? '' : v.kind === 'string' ? v.value : formatJson(v, 0);
  if (values.every(v => v.kind === 'object')) {
    const keys = new Set<string>();
    for (const v of values) if (v.kind === 'object') for (const [key] of v.entries) keys.add(key);
    const columns = [...keys];
    if (columns.length > MAX_COLUMNS || columns.length * values.length > MAX_CELLS) {
      throw new Error('The JSON table is too wide or too large. The tree and JSON export are still available.');
    }
    return { columns, rows: values.map(v => {
      const members = new Map(v.kind === 'object' ? v.entries : []);
      return columns.map(key => scalar(members.get(key)));
    }) };
  }
  if (root.kind === 'array' && values.every(v => v.kind === 'array')) {
    const arrays = values.map(v => v.kind === 'array' ? v.items : []);
    const width = arrays.reduce((max, row) => Math.max(max, row.length), 0);
    if (width > MAX_COLUMNS || width * arrays.length > MAX_CELLS) {
      throw new Error('The JSON table is too wide or too large. The tree and JSON export are still available.');
    }
    return { columns: Array.from({ length: width }, (_, i) => `Column ${i + 1}`), rows: arrays.map(r => r.map(scalar)) };
  }
  return { columns: ['Value'], rows: values.map(v => [scalar(v)]) };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const plainNumber = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
export function selectRows(rows: string[][], filter: string, order: { column: number; descending: boolean } | null): string[][] {
  const query = filter.trim().toLocaleLowerCase();
  const selected = query ? rows.filter(row => row.some(cell => cell.toLocaleLowerCase().includes(query))) : rows;
  if (!order) return selected;
  const cell = (row: string[]) => (row[order.column] ?? '').trim();
  const direction = order.descending ? -1 : 1;
  // The collator treats "1.5" and "-5" as text fragments, so real numbers need a numeric comparison.
  if (selected.some(cell) && selected.every(row => !cell(row) || plainNumber.test(cell(row)))) {
    return [...selected].sort((a, b) => {
      const left = cell(a), right = cell(b);
      if (!left || !right) return Number(!left) - Number(!right);
      return (Number(left) - Number(right)) * direction;
    });
  }
  return [...selected].sort((a, b) => collator.compare(a[order.column] ?? '', b[order.column] ?? '') * direction);
}
