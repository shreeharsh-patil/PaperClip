import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Shuffle } from 'lucide-react'
import { TextField } from '../../components/text-workspace/TextField'
import { errorText, Grid, OutputActions, Problem } from './shared'
import { blobRadius, buttonCss, contrast, FONT_PAIRS, noiseSvg, spacingScale, svgUrl, tokenCss, TYPE_RATIOS, typeScale } from './tds-design'

const stage: CSSProperties = { display: 'grid', placeItems: 'center', minHeight: '13rem', padding: '1.5rem', overflow: 'auto', border: '1px solid var(--line-mid)', borderRadius: 'var(--r)', background: 'var(--field)', minWidth: 0 }
const Stage = ({ label, children, style }: { label: string; children: ReactNode; style?: CSSProperties }) =>
  <div role="group" aria-label={label} style={{ ...stage, ...style }}>{children}</div>
const SAMPLE_TEXT = 'The quick brown fox jumps over the lazy dog. 0123456789'
const SYSTEM_FONTS = ['system-ui', 'Georgia', 'Arial', 'Verdana', 'Times New Roman', 'Trebuchet MS', 'Courier New', 'Impact', 'Palatino Linotype', 'Helvetica Neue']

const defaults = {
  bg: '#fadd7c', ink: '#111111', shadow: '#111111', text: 'Paperclip', x: '5', y: '5', blur: '0', radius: '8', border: '2', padX: '20', padY: '11', size: '16',
  top: '42', right: '45', bottom: '30', left: '45', frequency: '0.8', octaves: '3', opacity: '35', tile: '200',
  base: '16', ratio: '1.25', down: '2', up: '6', unit: '4', count: '10', method: 'steps', pair: '0', font: 'system-ui', weight: '400', style: 'normal', fontSize: '32', line: '1.4', sample: SAMPLE_TEXT,
  w: '3000', h: '2000', dpi: '300',
}
type Key = keyof typeof defaults
const neo = { x: '6', y: '6', border: '3', radius: '0', padX: '24', padY: '22' }
const glow = { x: '3', y: '3', blur: '0', size: '56', ink: '#2447d5', shadow: '#fadd7c' }

export default function DesignTools({ toolId, files }: { toolId: string; files?: File[] }) {
  const [data, setData] = useState({ ...defaults, ...(toolId === 'neo-brutalism-generator' ? neo : toolId === 'text-shadow-generator' ? glow : {}) })
  const [face, setFace] = useState<{ family: string; label: string } | null>(null)
  const [fontError, setFontError] = useState('')
  const set = (key: Key, value: string) => setData(old => ({ ...old, [key]: value }))
  const n = (key: Key) => data[key].trim() ? Number(data[key]) : NaN
  const color = (key: Key, label: string) => <label className="field">{label}<input type="color" value={data[key]} onChange={e => set(key, e.target.value)} /></label>
  const slide = (key: Key, label: string, min: number, max: number, unit = 'px', step = 1) => <label className="field">{label} ({data[key]}{unit})<input type="range" min={min} max={max} step={step} value={data[key]} onChange={e => set(key, e.target.value)} /></label>
  const num = (key: Key, label: string, min: number, max: number, step = 1) => <label className="field">{label}<input type="number" min={min} max={max} step={step} value={data[key]} onChange={e => set(key, e.target.value)} /></label>
  const attempt = <T,>(run: () => T): { value?: T; error?: string } => {
    try { return { value: run() } } catch (reason) { return { error: errorText(reason, 'Check the values.') } }
  }

  async function openFont(file: File) {
    setFontError('')
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('Choose a font file no larger than 20 MiB.')
      const family = `Preview ${Date.now()}`
      const loaded = await new FontFace(family, await file.arrayBuffer()).load().catch(() => { throw new Error('This is not a font the browser can open. Try TTF, OTF, WOFF or WOFF2.') })
      document.fonts.add(loaded)
      setFace({ family, label: file.name })
    } catch (reason) { setFontError(errorText(reason, 'Could not open this font.')) }
  }
  const incoming = files?.[0]
  useEffect(() => { if (incoming && toolId === 'font-inspector') void openFont(incoming) }, [incoming, toolId])
  useEffect(() => () => { if (face) document.fonts.forEach(font => { if (font.family.replace(/"/g, '') === face.family) document.fonts.delete(font) }) }, [face])

  if (toolId === 'dpi-calculator') {
    const [w, h, dpi] = [n('w'), n('h'), n('dpi')]
    const valid = [w, h, dpi].every(value => Number.isFinite(value) && value > 0)
    const quality = dpi >= 300 ? 'Sharp at reading distance' : dpi >= 200 ? 'Good for photos' : dpi >= 100 ? 'Posters viewed from a distance' : 'Large signs only'
    return <div className="form-stack">
      <Grid>{num('w', 'Width (px)', 1, 100000)}{num('h', 'Height (px)', 1, 100000)}{num('dpi', 'Print DPI', 1, 4800)}</Grid>
      {!valid ? <Problem>Enter sizes and a DPI greater than zero.</Problem> : <div className="utility-stats" role="status">
        <div><span>Print size (in)</span><strong>{(w / dpi).toFixed(2)}" × {(h / dpi).toFixed(2)}"</strong></div>
        <div><span>Print size (cm)</span><strong>{(w / dpi * 2.54).toFixed(1)} × {(h / dpi * 2.54).toFixed(1)} cm</strong></div>
        <div><span>Resolution</span><strong>{(w * h / 1e6).toFixed(1)} MP</strong></div>
        <div><span>Typical use</span><strong>{quality}</strong></div>
      </div>}
      {valid && <p className="muted">For an A4 print (21 × 29.7 cm) at {dpi} DPI you need {Math.round(8.2677 * dpi).toLocaleString()} × {Math.round(11.6929 * dpi).toLocaleString()} px.</p>}
    </div>
  }

  if (toolId === 'font-inspector') {
    const family = face ? `"${face.family}"` : data.font === 'system-ui' ? 'system-ui' : `"${data.font}"`
    const style: CSSProperties = { fontFamily: `${family}, sans-serif`, fontWeight: Number(data.weight), fontStyle: data.style, lineHeight: data.line }
    const css = `font-family: ${face ? `"${face.label.replace(/\.[^.]+$/, '').replace(/["\\]/g, '')}"` : family}, sans-serif;\nfont-size: ${data.fontSize}px;\nfont-weight: ${data.weight};\nfont-style: ${data.style};\nline-height: ${data.line};`
    return <div className="form-stack">
      <label className="field">Open a font file (TTF, OTF, WOFF, WOFF2)<input type="file" accept=".ttf,.otf,.woff,.woff2,font/*" onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void openFont(file) }} /></label>
      <Problem>{fontError}</Problem>
      <p className="muted" role="status">{face ? `Showing ${face.label}. The font stays in this tab.` : 'Showing a font installed on this device. Names that are not installed fall back to sans-serif.'}</p>
      {face && <div className="button-row"><button type="button" className="button" onClick={() => setFace(null)}>Use an installed font instead</button></div>}
      <Grid>
        {!face && <label className="field">Installed font<input list="tds-fonts" value={data.font} onChange={e => set('font', e.target.value.replace(/["\\;{}]/g, ''))} /><datalist id="tds-fonts">{SYSTEM_FONTS.map(font => <option key={font} value={font} />)}</datalist></label>}
        <label className="field">Weight<select value={data.weight} onChange={e => set('weight', e.target.value)}>{[100, 200, 300, 400, 500, 600, 700, 800, 900].map(weight => <option key={weight}>{weight}</option>)}</select></label>
        <label className="field">Style<select value={data.style} onChange={e => set('style', e.target.value)}><option value="normal">Normal</option><option value="italic">Italic</option></select></label>
        {slide('fontSize', 'Size', 10, 120)}{slide('line', 'Line height', .9, 2.2, '', .1)}
      </Grid>
      <label className="field">Sample text<textarea rows={2} style={{ minHeight: '4.5rem' }} value={data.sample} onChange={e => set('sample', e.target.value)} /></label>
      <Stage label="Font preview" style={{ placeItems: 'center start' }}><div style={{ ...style, fontSize: `${data.fontSize}px`, overflowWrap: 'anywhere', minWidth: 0 }}>{data.sample}</div></Stage>
      <Stage label="Size waterfall" style={{ placeItems: 'start', gap: '.5rem' }}>{[12, 16, 24, 36, 48].map(size => <div key={size} style={{ ...style, fontSize: size, whiteSpace: 'nowrap' }}><small style={{ font: '11px var(--mono)', color: 'var(--ink-3)' }}>{size}px </small>{data.sample.slice(0, 60)}</div>)}</Stage>
      <TextField label="CSS" format="css" readOnly rows={5} value={css} />
      <OutputActions value={css} />
    </div>
  }

  if (toolId === 'font-pairing') {
    const pair = FONT_PAIRS[Number(data.pair)] ?? FONT_PAIRS[0]
    const css = `:root {\n  --font-heading: ${pair.heading};\n  --font-body: ${pair.body};\n}\nh1, h2, h3 { font-family: var(--font-heading); }\nbody { font-family: var(--font-body); }`
    return <div className="form-stack">
      <label className="field">Font pair<select value={data.pair} onChange={e => set('pair', e.target.value)}>{FONT_PAIRS.map((option, i) => <option key={option.name} value={i}>{option.name}</option>)}</select></label>
      <p className="muted">{pair.note}. These stacks use fonts that ship with common systems, so nothing is downloaded; a device without the first font shows the next in its list.</p>
      <label className="field">Heading<input value={data.text} onChange={e => set('text', e.target.value)} /></label>
      <Stage label="Font pair preview" style={{ placeItems: 'center start', gap: '.75rem' }}>
        <div style={{ fontFamily: pair.heading, fontSize: 'clamp(1.8rem, 5vw, 2.8rem)', fontWeight: 700, lineHeight: 1.1, overflowWrap: 'anywhere', minWidth: 0 }}>{data.text}</div>
        <div style={{ fontFamily: pair.body, lineHeight: 1.6, maxWidth: '60ch' }}>Good pairs differ clearly in shape but share a similar mood. Check the pair at reading size, in bold, and with the numbers 0123456789 that your page will use.</div>
      </Stage>
      <TextField label="Generated CSS" format="css" readOnly rows={7} value={css} />
      <OutputActions value={css} filename="font-pair.css" type="text/css" />
    </div>
  }

  if (toolId === 'type-scale' || toolId === 'spacing-calculator') {
    const typed = toolId === 'type-scale'
    const { value: tokens, error } = attempt(() => typed ? typeScale(n('base'), n('ratio'), n('down'), n('up')) : spacingScale(n('unit'), n('count'), data.method as 'linear'))
    const css = tokens ? tokenCss(tokens) : ''
    const largest = Math.max(1, ...(tokens ?? []).map(token => token.px))
    return <div className="form-stack">
      <Grid>{typed ? <>
        {num('base', 'Base size (px)', 6, 100, .5)}
        <label className="field">Ratio<select value={data.ratio} onChange={e => set('ratio', e.target.value)}>{TYPE_RATIOS.map(([name, ratio]) => <option key={name} value={ratio}>{name} ({ratio})</option>)}</select></label>
        {num('down', 'Steps below base', 0, 4)}{num('up', 'Steps above base', 1, 10)}
      </> : <>
        {num('unit', 'Base unit (px)', 1, 64)}{num('count', 'Number of steps', 2, 16)}
        <label className="field">Progression<select value={data.method} onChange={e => set('method', e.target.value)}><option value="steps">Practical (1, 2, 3, 4, 6, 8, 12…)</option><option value="linear">Even steps</option><option value="double">Doubling</option></select></label>
      </>}</Grid>
      <Problem>{error}</Problem>
      {tokens && <>
        <Stage label={typed ? 'Type scale preview' : 'Spacing preview'} style={{ placeItems: 'center start', gap: '.6rem', maxHeight: '28rem', alignContent: 'start' }}>
          {tokens.map(token => <div key={token.name} style={{ display: 'flex', alignItems: 'baseline', gap: '.8rem', whiteSpace: 'nowrap' }}>
            <code style={{ minWidth: '11rem', fontSize: '.75rem', color: 'var(--ink-3)' }}>{token.name.slice(2)}: {token.px}px</code>
            {typed ? <span style={{ fontSize: Math.min(token.px, 160), lineHeight: 1.1 }}>{data.text}</span>
              : <span aria-hidden style={{ display: 'inline-block', height: 14, width: largest > 480 ? token.px / largest * 480 : token.px, background: 'var(--accent-brand)' }} />}
          </div>)}
        </Stage>
        <TextField label="Generated CSS" format="css" readOnly rows={8} value={css} />
        <p className="muted">rem values assume the browser default of 16px.</p>
        <OutputActions value={css} filename={`${toolId}.css`} type="text/css" />
      </>}
    </div>
  }

  if (toolId === 'css-noise-generator') {
    const { value: svg, error } = attempt(() => noiseSvg(n('frequency'), n('octaves'), n('opacity'), n('tile')))
    const css = svg ? `background-color: ${data.bg};\nbackground-image: ${svgUrl(svg)};` : ''
    return <div className="form-stack">
      <Grid>{color('bg', 'Background color')}{slide('frequency', 'Grain frequency', .05, 1.5, '', .05)}{slide('octaves', 'Detail', 1, 6, '')}{slide('opacity', 'Strength', 5, 100, '%', 5)}{num('tile', 'Tile size (px)', 50, 1000)}</Grid>
      <Problem>{error}</Problem>
      {svg && <>
        <Stage label="Noise preview" style={{ backgroundColor: data.bg, backgroundImage: svgUrl(svg) }}>{null}</Stage>
        <TextField label="Generated CSS" format="css" readOnly rows={6} value={css} />
        <TextField label="SVG tile" format="xml" readOnly rows={4} value={svg} />
        <OutputActions value={css} filename="noise.css" type="text/css" />
      </>}
    </div>
  }

  let css = '', controls: ReactNode, preview: ReactNode, note: ReactNode
  const ratio = contrast(data.bg, data.ink)
  const legible = <p className="muted" role="status">Text contrast {ratio.toFixed(2)}:1. {ratio >= 7 ? 'Passes WCAG AA and AAA.' : ratio >= 4.5 ? 'Passes WCAG AA.' : ratio >= 3 ? 'Passes WCAG AA for large text only.' : 'Fails WCAG AA. Choose colors that differ more in lightness.'}</p>
  if (toolId === 'css-button-generator') {
    css = buttonCss({ background: data.bg, color: data.ink, radius: n('radius'), padX: n('padX'), padY: n('padY'), size: n('size'), border: n('border') })
    controls = <>{color('bg', 'Background')}{color('ink', 'Text and border')}{slide('size', 'Text size', 12, 32)}{slide('padX', 'Side padding', 4, 60)}{slide('padY', 'Top padding', 2, 32)}{slide('radius', 'Radius', 0, 60)}{slide('border', 'Border', 0, 8)}<label className="field">Label<input value={data.text} onChange={e => set('text', e.target.value)} /></label></>
    preview = <button type="button" style={{ padding: `${data.padY}px ${data.padX}px`, border: `${data.border}px solid ${data.ink}`, borderRadius: Number(data.radius), background: data.bg, color: data.ink, font: `600 ${data.size}px/1.2 system-ui, sans-serif`, cursor: 'pointer' }}>{data.text || 'Button'}</button>
    note = legible
  } else if (toolId === 'neo-brutalism-generator') {
    const box = { background: data.bg, color: data.ink, border: `${data.border}px solid ${data.shadow}`, borderRadius: Number(data.radius), padding: `${data.padY}px ${data.padX}px`, boxShadow: `${data.x}px ${data.y}px 0 ${data.shadow}`, fontWeight: 700 }
    css = `.neo {\n  background: ${data.bg};\n  color: ${data.ink};\n  border: ${data.border}px solid ${data.shadow};\n  border-radius: ${data.radius}px;\n  padding: ${data.padY}px ${data.padX}px;\n  font-weight: 700;\n  box-shadow: ${data.x}px ${data.y}px 0 ${data.shadow};\n  transition: transform .1s, box-shadow .1s;\n}\n.neo:active {\n  transform: translate(${data.x}px, ${data.y}px);\n  box-shadow: 0 0 0 ${data.shadow};\n}`
    controls = <>{color('bg', 'Fill')}{color('ink', 'Text')}{color('shadow', 'Border and shadow')}{slide('x', 'Shadow X', -20, 20)}{slide('y', 'Shadow Y', -20, 20)}{slide('border', 'Border', 1, 10)}{slide('radius', 'Radius', 0, 40)}{slide('padX', 'Side padding', 4, 60)}{slide('padY', 'Top padding', 4, 60)}</>
    preview = <div style={box}>Thick borders, hard shadows.</div>
    note = legible
  } else if (toolId === 'text-shadow-generator') {
    const shadow = `${data.x}px ${data.y}px ${data.blur}px ${data.shadow}`
    css = `color: ${data.ink};\ntext-shadow: ${shadow};`
    controls = <>{color('ink', 'Text color')}{color('shadow', 'Shadow color')}{slide('x', 'Offset X', -30, 30)}{slide('y', 'Offset Y', -30, 30)}{slide('blur', 'Blur', 0, 40)}{slide('size', 'Preview size', 16, 120)}<label className="field">Preview text<input value={data.text} onChange={e => set('text', e.target.value)} /></label></>
    preview = <div style={{ color: data.ink, textShadow: shadow, fontSize: Number(data.size), fontWeight: 800, lineHeight: 1.15, overflowWrap: 'anywhere', minWidth: 0 }}>{data.text}</div>
  } else {
    const shape = blobRadius(n('top'), n('right'), n('bottom'), n('left'))
    css = `width: 240px;\nheight: 240px;\nbackground: ${data.bg};\nborder-radius: ${shape};`
    controls = <>{color('bg', 'Color')}{slide('top', 'Top edge', 0, 100, '%')}{slide('right', 'Right edge', 0, 100, '%')}{slide('bottom', 'Bottom edge', 0, 100, '%')}{slide('left', 'Left edge', 0, 100, '%')}</>
    preview = <div role="img" aria-label="Blob shape" style={{ width: 200, height: 200, background: data.bg, borderRadius: shape }} />
    note = <div className="button-row"><button type="button" className="button" onClick={() => { const next = () => String(20 + Math.round(Math.random() * 60)); setData(old => ({ ...old, top: next(), right: next(), bottom: next(), left: next() })) }}><Shuffle size={15} aria-hidden /> Random blob</button></div>
  }
  return <div className="form-stack">
    <Grid>{controls}</Grid>
    <Stage label="Preview">{preview}</Stage>
    {note}
    <TextField label="Generated CSS" format="css" readOnly rows={Math.min(14, css.split('\n').length + 1)} value={css} />
    <OutputActions value={css} filename={`${toolId.replace(/-generator$/, '')}.css`} type="text/css" />
  </div>
}
