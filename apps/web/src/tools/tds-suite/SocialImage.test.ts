import { expect, it } from 'vitest'
import { fitText } from './SocialImage'

it('wraps and shrinks headlines to fit, keeping manual line breaks and long words', () => {
  const measure = (line: string, size: number) => line.length * size * .5
  expect(fitText('one two three\nfour', { width: 100, height: 400 }, 20, measure)).toEqual({ lines: ['one two', 'three', 'four'], size: 20 })
  const long = fitText('x'.repeat(30), { width: 200, height: 100 }, 80, measure)
  expect(long.lines).toHaveLength(1)
  expect(measure(long.lines[0], long.size)).toBeLessThanOrEqual(200)
})
