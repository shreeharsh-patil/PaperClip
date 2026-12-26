import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { csvTable, decodeText, detectDelimiter, formatJson, jsonTable, MAX_TEXT_LENGTH, parseCsv, parseJson, selectRows, serializeCsv, tableToJson } from './data-core';

describe('CSV studio', () => {
  it('reads a real UTF-8 fixture with BOM, CRLF, quotes, embedded line breaks and empty cells', () => {
    const source = readFileSync(new URL('./fixtures/catalog.csv', import.meta.url), 'utf8');
    const rows = parseCsv(source);
    expect(rows).toEqual([
      ['Name', 'Description', 'Active'],
      ['Zoë', 'line one\r\nline two', 'true'],
      ['Ari', '12" screen, wide', 'false'],
      ['Cal', '', ''],
    ]);
    expect(parseCsv(serializeCsv(rows))).toEqual(rows);
  });
  it('recognizes separators in records and ignores those in quoted fields', () => {
    expect(detectDelimiter('name;notes\r\nJo;"x,y,z"\r\nKim;"a,b"')).toBe(';');
    expect(detectDelimiter('name\tqty\nPlums\t17')).toBe('\t');
    expect(detectDelimiter('name|qty\nPlums|17')).toBe('|');
    expect(detectDelimiter('name\nPlums')).toBe(',');
  });
  it('preserves blank rows, trailing empty fields, and quoted one-cell records', () => {
    expect(parseCsv('x,\r\n\r\n""\r\n"last"')).toEqual([['x', ''], [''], [''], ['last']]);
    expect(parseCsv(serializeCsv([['']]))).toEqual([['']]);
  });
  it('reports malformed quotes with line and column', () => {
    expect(() => parseCsv('Name\n"missing')).toThrow('Unclosed quoted field (line 2, column 9).');
    expect(() => parseCsv('Name\n"ok"no')).toThrow('line 2, column 5');
    expect(() => parseCsv('x"oops"')).toThrow('Unexpected quote');
  });
  it('offers formula protection without changing raw CSV exports', () => {
    const rows = [['=1+2', '@SUM(2)', '  +CMD', '-42', 'word', '＝A1', '\tfoo']];
    expect(parseCsv(serializeCsv(rows, ',', false))).toEqual(rows);
    expect(parseCsv(serializeCsv(rows, ',', true))).toEqual([["'=1+2", "'@SUM(2)", "'  +CMD", '-42', 'word', "'＝A1", "'\tfoo"]]);
  });
  it('converts duplicate and blank headers, preserving leading zeros and gaps', () => {
    const table = csvTable(parseCsv('ID,ID,\n001,002\n007,,Extra'), true);
    expect(JSON.parse(formatJson(tableToJson(table)))).toEqual([
      { ID: '001', 'ID (2)': '002', 'Column 3': null },
      { ID: '007', 'ID (2)': '', 'Column 3': 'Extra' },
    ]);
  });
  it('filters case-insensitively and sorts numeric-like values without changing the source', () => {
    const rows = [['Bananas', '10'], ['bananas', '2'], ['Kiwis', '1']];
    expect(selectRows(rows, 'BANANAS', { column: 1, descending: false })).toEqual([rows[1], rows[0]]);
    expect(rows[0]).toEqual(['Bananas', '10']);
  });
});

describe('CSV regressions', () => {
  it('sorts negatives and decimals by value and keeps blanks last in both directions', () => {
    const rows = [['1.5'], ['-5'], [''], ['1.25'], ['-10'], ['1e2']];
    expect(selectRows(rows, '', { column: 0, descending: false }).flat()).toEqual(['-10', '-5', '1.25', '1.5', '1e2', '']);
    expect(selectRows(rows, '', { column: 0, descending: true }).flat()).toEqual(['1e2', '1.5', '1.25', '-5', '-10', '']);
  });
  it('does not turn blank lines into records', () => {
    expect(csvTable(parseCsv('a,b\n1,2\n\n3,4\n\n'), true).rows).toEqual([['1', '2'], ['3', '4']]);
    expect(csvTable(parseCsv('a\n\nx'), true).rows).toEqual([[''], ['x']]);
  });
  it('leaves plain signed and scientific numbers alone under formula protection', () => {
    expect(serializeCsv([['-1.5e-3', '+42', '-.5', '-1+cmd', '+1-2']], ',', true)).toBe("-1.5e-3,+42,-.5,'-1+cmd,'+1-2");
  });
  it('decodes UTF-16 spreadsheets and rejects invalid UTF-8', () => {
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0xe9, 0, 9, 0, 0x42, 0]))).toBe('é\tB');
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0xc3, 0xa9]))).toBe('é');
    expect(() => decodeText(new Uint8Array([0x61, 0xe9, 0x62]))).toThrow('UTF-8');
  });
});

describe('JSON studio', () => {
  it('round trips number precision, key order, unusual keys, escapes and Unicode', () => {
    const fixture = readFileSync(new URL('./fixtures/large-numbers.json', import.meta.url), 'utf8');
    const value = parseJson(fixture);
    const min = formatJson(value, 0);
    expect(min).toContain('90071992547409931234567');
    expect(min).toContain('1e-290');
    expect(min).toContain('"__proto__":{"constructor":"text only"}');
    expect(parseJson(formatJson(value, 4))).toEqual(value);
    expect(parseJson(min)).toEqual(value);
  });
  it('validates nested structure and rejects ambiguous duplicate keys', () => {
    expect(() => parseJson('{"a":1,"\u0061":2}')).toThrow('Duplicate object key');
    expect(() => parseJson('{"x":[1,]}')).toThrow('Expected a JSON value');
    expect(() => parseJson('[01]')).toThrow("Expected ',' or ']'");
    expect(() => parseJson('true false')).toThrow('Unexpected text');
    expect(() => parseJson('"unclosed')).toThrow('Unclosed string');
    expect(() => parseJson('['.repeat(101) + '0' + ']'.repeat(101))).toThrow('nested more than');
    expect(() => parseJson(' '.repeat(MAX_TEXT_LENGTH + 1))).toThrow('too large');
  });
  it('converts object rows, positional arrays, and mixed values deterministically', () => {
    expect(jsonTable(parseJson('[{"title":"Field","child":{"a":1}},{"title":"Report","active":true}]'))).toEqual({
      columns: ['title', 'child', 'active'], rows: [['Field', '{"a":1}', ''], ['Report', '', 'true']],
    });
    expect(jsonTable(parseJson('[[1,null],[false,"y"]]'))).toEqual({ columns: ['Column 1', 'Column 2'], rows: [['1', 'null'], ['false', 'y']] });
    expect(jsonTable(parseJson('[1,{"x":2}]'))).toEqual({ columns: ['Value'], rows: [['1'], ['{"x":2}']] });
  });
});
