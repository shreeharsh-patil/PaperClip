import { describe, expect, it } from 'vitest'
import {
  computeStats, csvRecords, csvToJsonObjects, csvToJsonText, diffJson, flattenNode, jsonToSqlInsert, percentile, sortNode, unescapeJson, unflattenNode, decryptBytesAesGcm, encryptBytesAesGcm,
  flattenJson, inferJsonSchema, jsonObjectsToCsv, mergeCsvColumns, parseCsvSimple, rowsToSqlInsert,
  sortFilterCsv, sortJsonKeys, splitCsvColumn, unflattenJson, validateCsvRows,
} from './data-suite-core'
import { formatJson, parseCsv, parseJson } from '../data/data-core'

describe('data-suite-core', () => {
  it('converts CSV/JSON, flattens, unflattens, sorts keys, and infers schema', () => {
    expect(csvToJsonObjects('a,b\n1,2')).toEqual([{ a: '1', b: '2' }])
    expect(parseCsv(jsonObjectsToCsv('[{"a":1,"b":2}]'))).toEqual([['a','b'], ['1','2']])
    const flat = flattenJson({ a: { b: 1 } })
    expect(flat).toEqual({ 'a.b': 1 })
    expect(unflattenJson(flat)).toEqual({ a: { b: 1 } })
    expect(Object.keys(sortJsonKeys({ z: 1, a: 2 }) as Record<string, unknown>)).toEqual(['a', 'z'])
    expect(inferJsonSchema({ n: 1 }).type).toBe('object')
    expect(computeStats([10, 20, 30]).mean).toBe(20)
  })

  it('preserves quotes, multiline cells, duplicate headers and numeric precision in CSV/JSON conversion', () => {
    const csv = 'Name,Note,Name\r\n"Ada, A","line 1\nline 2",Lovelace'
    expect(csvToJsonObjects(csv)).toEqual([{ Name: 'Ada, A', Note: 'line 1\nline 2', 'Name (2)': 'Lovelace' }])
    // Use JSON.stringify for the quoted field while retaining the large integer lexeme.
    const source = '[{"a,b":' + JSON.stringify('hello, "world"') + ',"n":9007199254740993,"nested":{"x":2}}]'
    expect(parseCsv(jsonObjectsToCsv(source))).toEqual([['a,b','n','nested'], ['hello, "world"','9007199254740993','{"x":2}']])
  })

  it('validates ragged rows and duplicate headings, and rejects malformed quotes', () => {
    const rows = parseCsvSimple('name,name,score\nAda,Ada,95\nGrace,Grace')
    expect(validateCsvRows(rows)).toEqual(['Duplicate header "name" in columns 1 and 2.', 'Row 3 has 2 fields; expected 3.'])
    expect(validateCsvRows(parseCsvSimple('name,score\nAda,95'))).toEqual([])
    expect(() => parseCsvSimple('name,score\n"Ada,95')).toThrow(/unclosed quoted field/i)
  })

  it('splits a chosen column, merges chosen columns and filters/sorts without corrupting quoted values', () => {
    const rows = parseCsvSimple('Name,City,Score\n"Ada Lovelace","New York",10\nGrace Hopper,Boston,2\nAlan Turing,London,30')
    expect(splitCsvColumn(rows, 0, ' ')[1]).toEqual(['Ada','Lovelace','New York','10'])
    expect(mergeCsvColumns(rows, 1, 0, ', ')[1]).toEqual(['New York, Ada Lovelace','10'])
    expect(sortFilterCsv(rows, 2, false, '', -1).slice(1).map(row => row[2])).toEqual(['2','10','30'])
    expect(sortFilterCsv(rows, 0, false, 'on', 1).slice(1).map(row => row[0])).toEqual(['Alan Turing','Grace Hopper'])
    expect(() => mergeCsvColumns(rows, 1, 1, ' ')).toThrow(/different columns/i)
    const ragged = [['A', 'B', 'C'], ['1']]
    expect(splitCsvColumn(ragged, 2, '-')[1]).toEqual(['1', '', ''])
    expect(mergeCsvColumns(ragged, 1, 2, '-')[1]).toEqual(['1', '-'])
  })

  it('quotes SQL values and keeps each row aligned with the headings', () => {
    expect(rowsToSqlInsert('9 table', ['name', 'score'], [["O'Brien"], ['Ada', '2', 'extra']])).toBe(
      "INSERT INTO _9_table (name, score) VALUES ('O''Brien', '');\nINSERT INTO _9_table (name, score) VALUES ('Ada', '2');",
    )
  })

  it('keeps empty JSON objects, blocks conflicting paths and does not mutate object prototypes', () => {
    expect(flattenJson({ a: {} })).toEqual({ a: {} })
    const nested = unflattenJson(JSON.parse('{"__proto__.polluted":true}'))
    expect(Object.hasOwn(nested, '__proto__')).toBe(true)
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined()
    expect(() => unflattenJson({ a: 1, 'a.b': 2 })).toThrow(/conflicting paths/i)
  })

  it('covers every observed item type in an inferred array schema', () => {
    expect(inferJsonSchema([1, 'x', false])).toEqual({ type: 'array', items: { anyOf: [{ type: 'number' }, { type: 'string' }, { type: 'boolean' }] } })
    expect(() => computeStats([1, Number.NaN])).toThrow(/finite numbers/i)
  })

  it('flattens arrays and awkward keys losslessly, keeping long numbers', () => {
    const source = '{"a.b":1,"a":{"b":[{"id":9007199254740993},[]]},"":{"[0]":true},"10":1,"9":2}'
    const flat = flattenNode(parseJson(source))
    expect(formatJson(flat, 0)).toBe('{"a\\\\.b":1,"a.b[0].id":9007199254740993,"a.b[1]":[],".\\\\[0\\\\]":true,"10":1,"9":2}')
    expect(formatJson(unflattenNode(flat), 0)).toBe(source)
    expect(formatJson(unflattenNode(flattenNode(parseJson('[[1],{"x":2}]'))), 0)).toBe('[[1],{"x":2}]')
    expect(() => unflattenNode(parseJson('{"a[1]":1}'))).toThrow(/without gaps/)
    expect(() => unflattenNode(parseJson('[1]'))).toThrow(/JSON object/)
  })

  it('sorts numeric-looking keys as text and keeps number lexemes', () => {
    expect(formatJson(sortNode(parseJson('{"b":1.50,"10":0,"2":12345678901234567890}')), 0)).toBe('{"10":0,"2":12345678901234567890,"b":1.50}')
  })

  it('diffs structure, ignoring key order and number spelling', () => {
    const diff = (a: string, b: string) => diffJson(parseJson(a), parseJson(b))
    expect(diff('{"l":[{"x":1,"y":2}],"n":1.0}', '{"n":1,"l":[{"y":2,"x":1}]}')).toEqual([])
    expect(diff('{"a":1,"l":[1,2]}', '{"a":2,"l":[1],"new key":null}')).toEqual(['~ $.a: 1 → 2', '- $.l[1]: 2', '+ $["new key"]: null'])
    expect(diff('[9007199254740993]', '[9007199254740992]')).toEqual(['~ $[0]: 9007199254740993 → 9007199254740992'])
  })

  it('unescapes with or without the outer quotes and never prints [object Object]', () => {
    expect(unescapeJson('"a\\n\\"b\\""')).toBe('a\n"b"')
    expect(unescapeJson('{\\"a\\":1}')).toBe('{"a":1}')
    expect(() => unescapeJson('{"a":1}')).toThrow(/escaped JSON string/)
  })

  it('exports every JSON field to SQL with its own type', () => {
    expect(jsonToSqlInsert('t', parseJson('[{"id":9007199254740993,"ok":true,"n":null},{"id":2,"o":{"k":"it\'s"}}]'))).toBe(
      "INSERT INTO t (id, ok, n, o) VALUES (9007199254740993, TRUE, NULL, NULL);\nINSERT INTO t (id, ok, n, o) VALUES (2, NULL, NULL, '{\"k\":\"it''s\"}');",
    )
    expect(rowsToSqlInsert('t', ['a b', 'a-b', '名前'], [['1', '2', '3']])).toContain('(a_b, a_b_2, 名前)')
    expect(() => jsonToSqlInsert('t', parseJson('[1]'))).toThrow(/array of objects/)
  })

  it('converts CSV to JSON in column order without phantom rows, with optional types', () => {
    const rows = csvRecords('2,1,flag\n007,9007199254740993,TRUE\n\n,1.50,x\n', ',')
    expect(csvToJsonText(rows)).toContain('"2": "007",\n    "1": "9007199254740993"')
    expect(formatJson(parseJson(csvToJsonText(rows, true)), 0)).toBe('[{"2":"007","1":9007199254740993,"flag":true},{"2":null,"1":1.50,"flag":"x"}]')
  })

  it('interpolates percentiles and reports sample as well as population spread', () => {
    expect([25, 50, 75, 100].map(p => percentile([1, 2, 3, 4], p))).toEqual([1.75, 2.5, 3.25, 4])
    const stats = computeStats([2, 4, 4, 4, 5, 5, 7, 9])
    expect([stats.stdDev, stats.modes]).toEqual([2, [4]])
    expect(stats.sampleStdDev).toBeCloseTo(2.138089935, 8)
    expect(computeStats([1]).sampleStdDev).toBeUndefined()
  })

  it('explains a wrong passphrase', async () => {
    const enc = await encryptBytesAesGcm(new Uint8Array([1]), 'right')
    await expect(decryptBytesAesGcm(enc, 'wrong')).rejects.toThrow(/passphrase is wrong/)
  })

  it('encrypts and decrypts binary files with AES-256-GCM', async () => {
    const raw = new TextEncoder().encode('Paperclip secret file')
    const enc = await encryptBytesAesGcm(raw, 'pass123')
    const dec = await decryptBytesAesGcm(enc, 'pass123')
    expect(new TextDecoder().decode(dec)).toBe('Paperclip secret file')
    const view = new Uint8Array([0, 1, 2, 3]).subarray(1, 3)
    expect(await decryptBytesAesGcm(await encryptBytesAesGcm(view, 'pass123'), 'pass123')).toEqual(new Uint8Array([1, 2]))
  })
})
