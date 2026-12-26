export type Box = { x: number; y: number; w: number; h: number }
const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export const KEYBOARD_HELP = 'By keyboard: focus the page and press Enter to add an area. Arrow keys move it, Shift and the arrow keys resize it, and Delete removes it. Hold Alt for small steps.'

/** Next list of areas (as fractions of the page) after a key press, or undefined when the key means nothing here. Keys act on the newest area. */
export function boxesAfterKey(boxes: Box[], event: { key: string; shiftKey: boolean; altKey: boolean }): Box[] | undefined {
  if (event.key === 'Enter') return [...boxes, { x: .3, y: .45, w: .4, h: .05 }]
  const last = boxes[boxes.length - 1], rest = boxes.slice(0, -1)
  if (!last) return
  if (event.key === 'Delete' || event.key === 'Backspace') return rest
  const step = KEYS[event.key]
  if (!step) return
  const size = event.altKey ? .002 : .01, dx = step[0] * size, dy = step[1] * size
  return [...rest, event.shiftKey
    ? { ...last, w: clamp(last.w + dx, .01, 1 - last.x), h: clamp(last.h + dy, .01, 1 - last.y) }
    : { ...last, x: clamp(last.x + dx, 0, 1 - last.w), y: clamp(last.y + dy, 0, 1 - last.h) }]
}
