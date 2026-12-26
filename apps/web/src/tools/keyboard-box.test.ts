import { expect, it } from 'vitest'
import { boxesAfterKey, type Box } from './keyboard-box'

it('adds, moves, resizes and removes a redaction area by keyboard, staying on the page', () => {
  const press = (boxes: Box[], key: string, shiftKey = false) => boxesAfterKey(boxes, { key, shiftKey, altKey: false })
  let boxes = press([], 'Enter')!
  boxes = press(boxes, 'ArrowRight')!
  expect(boxes[0].x).toBeCloseTo(.31)
  boxes = press(boxes, 'ArrowDown', true)!
  expect(boxes[0].h).toBeCloseTo(.06)
  for (let i = 0; i < 200; i++) boxes = press(boxes, 'ArrowRight')!
  expect(boxes[0].x + boxes[0].w).toBeCloseTo(1)
  expect(press(boxes, 'Delete')).toEqual([])
  expect(press([], 'ArrowUp')).toBeUndefined()
  expect(press(boxes, 'Tab')).toBeUndefined()
})
