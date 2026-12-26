import { parseHex, type RGB } from '../design-batch/core'

const px = (value: number, min: number, max: number, name: string) => {
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${name} must be from ${min} to ${max}.`)
  return value
}
const round = (value: number, digits = 3) => Number(value.toFixed(digits))

/** WCAG 2.x relative luminance and contrast ratio. */
export function luminance([r, g, b]: RGB) {
  const [x, y, z] = [r, g, b].map(channel => {
    const c = channel / 255
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4
  })
  return .2126 * x + .7152 * y + .0722 * z
}
export function contrast(a: string, b: string) {
  const [high, low] = [luminance(parseHex(a)), luminance(parseHex(b))].sort((x, y) => y - x)
  return (high + .05) / (low + .05)
}

export const TYPE_RATIOS: [string, number][] = [
  ['Minor second', 1.067], ['Major second', 1.125], ['Minor third', 1.2], ['Major third', 1.25],
  ['Perfect fourth', 1.333], ['Augmented fourth', 1.414], ['Perfect fifth', 1.5], ['Golden ratio', 1.618],
]
export function typeScale(base: number, ratio: number, down: number, up: number) {
  px(base, 6, 100, 'Base size'); px(ratio, 1.01, 3, 'Ratio'); px(down, 0, 4, 'Steps below'); px(up, 1, 10, 'Steps above')
  return Array.from({ length: Math.round(down + up) + 1 }, (_, i) => {
    const step = up - i
    const size = base * ratio ** step
    return { step, name: step < 0 ? `--text-down-${-step}` : step ? `--text-up-${step}` : '--text-base', px: round(size, 2), rem: round(size / 16, 4) }
  })
}
export function spacingScale(base: number, count: number, method: 'linear' | 'double' | 'steps') {
  px(base, 1, 64, 'Base unit'); px(count, 2, 16, 'Number of steps')
  const factors = [1, 2, 3, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 56, 64, 80]
  return Array.from({ length: Math.round(count) }, (_, i) => {
    const size = base * (method === 'linear' ? i + 1 : method === 'double' ? 2 ** i : factors[i])
    return { name: `--space-${i + 1}`, px: round(size, 2), rem: round(size / 16, 4) }
  })
}
export const tokenCss = (tokens: { name: string; px: number; rem: number }[]) =>
  `:root {\n${tokens.map(token => `  ${token.name}: ${token.rem}rem; /* ${token.px}px */`).join('\n')}\n}`

export function noiseSvg(frequency: number, octaves: number, opacity: number, size: number) {
  px(frequency, .01, 2, 'Grain size'); px(octaves, 1, 6, 'Detail'); px(opacity, 0, 100, 'Opacity'); px(size, 50, 1000, 'Tile size')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><filter id="n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="${octaves}" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#n)" opacity="${round(opacity / 100, 2)}"/></svg>`
}
/** Percent-encoded so the URL is safe inside double-quoted CSS. */
export const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/%20/g, ' ').replace(/%3D/g, '=').replace(/%3A/g, ':').replace(/%2F/g, '/').replace(/%22/g, "'")}")`

/** Four edge positions; opposite radii on each edge add to 100% so corners always meet. */
export function blobRadius(top: number, right: number, bottom: number, left: number) {
  for (const value of [top, right, bottom, left]) px(value, 0, 100, 'Edge')
  return `${top}% ${100 - top}% ${100 - bottom}% ${bottom}% / ${left}% ${right}% ${100 - right}% ${100 - left}%`
}
export type ButtonOptions = { background: string; color: string; radius: number; padX: number; padY: number; size: number; border: number }
export function buttonCss(o: ButtonOptions) {
  px(o.radius, 0, 100, 'Radius'); px(o.padX, 0, 100, 'Side padding'); px(o.padY, 0, 60, 'Top padding'); px(o.size, 8, 60, 'Text size'); px(o.border, 0, 12, 'Border')
  return `.button {
  display: inline-block;
  padding: ${o.padY}px ${o.padX}px;
  border: ${o.border}px solid ${o.color};
  border-radius: ${o.radius}px;
  background: ${o.background};
  color: ${o.color};
  font: 600 ${o.size}px/1.2 system-ui, sans-serif;
  text-decoration: none;
  cursor: pointer;
}
.button:hover { filter: brightness(1.08); }
.button:active { transform: translateY(1px); }
.button:focus-visible { outline: 3px solid ${o.background}; outline-offset: 3px; }
.button:disabled { opacity: .5; cursor: not-allowed; }`
}
export const FONT_PAIRS = [
  { name: 'Georgia and system sans', heading: 'Georgia, "Times New Roman", serif', body: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', note: 'Editorial pages and long reading' },
  { name: 'System sans and Georgia', heading: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', body: 'Georgia, "Times New Roman", serif', note: 'Plain headings over bookish text' },
  { name: 'Palatino and Optima', heading: '"Palatino Linotype", Palatino, "Book Antiqua", serif', body: 'Optima, Candara, "Noto Sans", sans-serif', note: 'Calm, classical layouts' },
  { name: 'Trebuchet and Verdana', heading: '"Trebuchet MS", "Lucida Grande", sans-serif', body: 'Verdana, Geneva, sans-serif', note: 'Friendly and very legible at small sizes' },
  { name: 'Impact and Arial', heading: 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif', body: 'Arial, Helvetica, sans-serif', note: 'Posters and loud announcements' },
  { name: 'Courier and Helvetica', heading: '"Courier New", Courier, monospace', body: 'Helvetica, Arial, sans-serif', note: 'Technical notes and receipts' },
  { name: 'Baskerville and Gill Sans', heading: 'Baskerville, "Baskerville Old Face", Garamond, serif', body: '"Gill Sans", "Gill Sans MT", Calibri, sans-serif', note: 'British print character' },
]
