import { describe, expect, it } from 'vitest'
import { formatJson, parseJson } from '../data/data-core'
import { fromPlain, queryJsonPath, toPlain } from './json-path'

const data = { store: { book: [
  { title: 'A', price: 8, category: 'fiction' },
  { title: 'B', price: 12, category: 'history' },
  { title: 'C', price: 3, category: 'fiction' },
], 'odd.key': 'value' } }

describe('JSONPath queries', () => {
  it('selects properties, indices, quoted keys, wildcards and descendants', () => {
    expect(queryJsonPath(data, '$.store.book[0].title')).toEqual(['A'])
    expect(queryJsonPath(data, '$.store.book[-1].title')).toEqual(['C'])
    expect(queryJsonPath(data, '$.store["odd.key"]')).toEqual(['value'])
    expect(queryJsonPath(data, '$.store.book[*].title')).toEqual(['A', 'B', 'C'])
    expect(queryJsonPath(data, '$..title')).toEqual(['A', 'B', 'C'])
  })
  it('supports simple comparisons without evaluating code', () => {
    expect(queryJsonPath(data, '$.store.book[?(@.price < 10)].title')).toEqual(['A', 'C'])
    expect(queryJsonPath(data, "$.store.book[?(@.category == 'fiction')].title")).toEqual(['A', 'C'])
    expect(() => queryJsonPath(data, '$.store.book[?(@.price < alert(1))]')).toThrow(/filter values/i)
    expect(() => queryJsonPath(data, '$.store.book[?(@.price + 1)]')).toThrow(/unsupported/i)
    expect(queryJsonPath(data, '$.store.missing')).toEqual([])
  })
  it('returns long numbers with their original digits', () => {
    const root = toPlain(parseJson('[{"id":9007199254740993,"näme":"x"},{"id":9007199254740992},{"id":0.1}]'))
    const query = (path: string) => formatJson(fromPlain(queryJsonPath(root, path)), 0)
    expect(query('$[*].id')).toBe('[9007199254740993,9007199254740992,0.1]')
    expect(query('$[?(@.id == 9007199254740993)].näme')).toBe('["x"]')
    expect(query('$[?(@.id > 5)].id')).toBe('[9007199254740993,9007199254740992]')
  })
  it('rejects malformed paths instead of silently returning the original document', () => {
    expect(() => queryJsonPath(data, 'store.book')).toThrow(/start with/i)
    expect(() => queryJsonPath(data, '$.store.book[')).toThrow(/closing bracket/i)
  })
})
