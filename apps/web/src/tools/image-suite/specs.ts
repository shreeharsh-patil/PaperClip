// What each image tool offers. Only controls that change the output are listed.
export type Value = string | number | boolean
export type Options = Record<string, Value>
export type Control = {
  key: string; label: string; type: 'range' | 'number' | 'color' | 'check' | 'text' | 'select'
  value: Value; min?: number; max?: number; step?: number; unit?: string; choices?: [string, string][]; placeholder?: string
  /** Shown only while this returns true. */
  when?: (options: Options) => boolean
}
export type Spec = {
  controls?: Control[]
  /** Fixed output type, or 'any' to offer a choice, or 'alpha' to offer only types that keep transparency. */
  output?: 'png' | 'jpeg' | 'webp' | 'any' | 'alpha' | 'lossy'
  quality?: number
  min?: number; max?: number; generator?: boolean; accept?: string; note?: string
}
const range = (key: string, label: string, value: number, min: number, max: number, unit = '', step = 1): Control => ({ key, label, type: 'range', value, min, max, unit, step })
const number = (key: string, label: string, value: number, min: number, max: number): Control => ({ key, label, type: 'number', value, min, max })
const color = (key: string, label: string, value: string): Control => ({ key, label, type: 'color', value })
const check = (key: string, label: string, value = false): Control => ({ key, label, type: 'check', value })
const text = (key: string, label: string, value = '', placeholder = ''): Control => ({ key, label, type: 'text', value, placeholder })
const select = (key: string, label: string, value: string, choices: [string, string][]): Control => ({ key, label, type: 'select', value, choices })
const when = (control: Control, test: (o: Options) => boolean): Control => ({ ...control, when: test })

const angle = select('angle', 'Rotate clockwise', '90', [['90', '90°'], ['180', '180°'], ['270', '270°']])
const anyAngle = select('angle', 'Rotate clockwise', '0', [['0', 'No rotation'], ['90', '90°'], ['180', '180°'], ['270', '270°']])
const flip = select('flip', 'Flip', 'none', [['none', 'No flip'], ['h', 'Horizontally (mirror)'], ['v', 'Vertically'], ['both', 'Both ways']])
const ratios: [string, string][] = [['1:1', '1:1 square'], ['4:3', '4:3'], ['3:2', '3:2'], ['16:9', '16:9 widescreen'], ['3:4', '3:4 portrait'], ['2:3', '2:3 portrait'], ['4:5', '4:5 portrait'], ['9:16', '9:16 story']]
const position = [range('px', 'Horizontal position', 50, 0, 100, '%'), range('py', 'Vertical position', 50, 0, 100, '%')]
const size = [number('width', 'Width (px)', 1200, 16, 4096), number('height', 'Height (px)', 630, 16, 4096)]
const join = [range('gap', 'Gap', 0, 0, 100, ' px'), check('match', 'Scale images to line up edges', true), check('fill', 'Fill the background'), when(color('background', 'Background color', '#ffffff'), o => !!o.fill)]
const convert = (output: 'png' | 'jpeg' | 'webp', accept = 'image/*', note = ''): Spec => ({ output, max: 30, accept, note })
const patterns = [select('style', 'Pattern', 'stripes', [['stripes', 'Diagonal stripes'], ['dots', 'Dots'], ['grid', 'Grid lines'], ['checker', 'Checkerboard']]), range('size', 'Spacing', 28, 6, 120, ' px'), when(range('line', 'Line or dot size', 4, 1, 60, ' px'), o => o.style !== 'checker'), color('ink', 'Pattern color', '#8196f5'), color('paper', 'Background color', '#fadd7c')]
const windowFrame = [range('padding', 'Outer padding', 48, 0, 200, ' px'), color('background', 'Background color', '#fadd7c'), select('chrome', 'Window theme', 'light', [['light', 'Light'], ['dark', 'Dark']])]
const device = [select('fit', 'Screenshot placement', 'cover', [['cover', 'Crop to fill the screen'], ['contain', 'Show the whole image']]), range('padding', 'Outer padding', 48, 0, 200, ' px'), color('background', 'Background color', '#fadd7c'), color('body', 'Device color', '#1d1e22')]
const iconFit = 'Non-square images are centered with transparent padding, never stretched.'

export const SPECS: Record<string, Spec> = {
  'png-to-jpg': convert('jpeg'), 'webp-to-jpg': convert('jpeg'), 'avif-to-jpg': convert('jpeg'),
  'png-to-webp': convert('webp'), 'jpg-to-webp': convert('webp'),
  'jpg-to-png': convert('png'), 'webp-to-png': convert('png'), 'avif-to-png': convert('png'), 'bmp-to-png': convert('png'),
  'gif-to-png': convert('png', 'image/*', 'Saves the first frame of an animation. Use GIF Frame Extractor for every frame.'),
  'svg-to-png': { output: 'png', max: 30, accept: '.svg,image/svg+xml', controls: [number('width', 'Output width (px, 0 keeps the original)', 0, 0, 8192)], note: 'The drawing is rasterized at the size you choose, so larger widths stay sharp.' },
  'image-optimizer': { output: 'lossy', quality: 75, controls: [number('maxWidth', 'Maximum width (px, 0 keeps the original)', 0, 0, 8192)] },
  'batch-compress': { output: 'lossy', quality: 70, max: 30, controls: [number('maxWidth', 'Maximum width (px, 0 keeps the original)', 0, 0, 8192)] },
  'batch-convert': { output: 'any', max: 30 },
  'batch-crop': { output: 'any', max: 30, controls: [select('ratio', 'Aspect ratio', '1:1', ratios), ...position] },
  'batch-rotate': { output: 'any', max: 30, controls: [angle] },
  'batch-images': { output: 'any', max: 30, controls: [number('maxWidth', 'Maximum width (px, 0 for no limit)', 1600, 0, 8192), number('maxHeight', 'Maximum height (px, 0 for no limit)', 0, 0, 8192), anyAngle, flip, check('gray', 'Convert to grayscale')] },
  'image-transform': { output: 'any', max: 30, controls: [anyAngle, flip, select('ratio', 'Crop to', 'none', [['none', 'No crop'], ...ratios]), ...position.map(c => when(c, o => o.ratio !== 'none'))], note: 'Applied in order: rotate, flip, then crop.' },
  'image-rotate': { output: 'any', controls: [angle] },
  'image-flip': { output: 'any', controls: [{ ...flip, label: 'Direction', value: 'h', choices: flip.choices!.slice(1) }] },
  'circle-crop': { output: 'alpha', controls: position },
  'rounded-corners': { output: 'alpha', controls: [range('radius', 'Corner radius', 20, 0, 100, '%')], note: '100% rounds the shorter side completely.' },
  'image-border': { output: 'any', controls: [range('border', 'Border width', 24, 0, 300, ' px'), color('ink', 'Border color', '#1d1e22'), range('mat', 'Inner mat width', 0, 0, 300, ' px'), color('paper', 'Mat color', '#ffffff')] },
  'browser-mockup': { output: 'any', controls: [text('title', 'Address bar text', 'example.com'), ...windowFrame] },
  'macos-window-frame': { output: 'any', controls: [text('title', 'Window title'), ...windowFrame] },
  'windows-window-frame': { output: 'any', controls: [text('title', 'Window title', 'Screenshot'), ...windowFrame] },
  'phone-mockup': { output: 'any', controls: device },
  'laptop-mockup': { output: 'any', controls: device },
  'screenshot-studio': { output: 'any', controls: [range('padding', 'Padding', 64, 0, 300, ' px'), range('radius', 'Corner radius', 12, 0, 80, ' px'), range('shadow', 'Shadow', 40, 0, 100, '%'), color('ink', 'Gradient start', '#8196f5'), color('paper', 'Gradient end', '#fa9387')] },
  'image-combine': { output: 'any', min: 2, max: 30, controls: [select('direction', 'Direction', 'h', [['h', 'Side by side'], ['v', 'Stacked']]), ...join] },
  'screenshot-stitch-horizontal': { output: 'any', min: 2, max: 30, controls: join },
  'screenshot-stitch-vertical': { output: 'any', min: 2, max: 30, controls: join },
  'sprite-sheet-generator': { output: 'png', min: 2, max: 100, controls: [number('columns', 'Columns', 4, 1, 100), range('gap', 'Gap', 0, 0, 64, ' px')], note: 'Exports a PNG sheet plus a JSON map with each frame’s x, y, width and height.' },
  'image-split': { output: 'png', controls: [number('columns', 'Columns', 2, 1, 20), number('rows', 'Rows', 2, 1, 20)] },
  'image-pixelate': { output: 'any', controls: [range('block', 'Block size', 12, 2, 120, ' px')] },
  'pixel-art-maker': { output: 'png', controls: [range('across', 'Pixels across', 64, 8, 256), range('levels', 'Shades per color channel', 6, 2, 32), check('native', 'Export at one pixel per block')] },
  'halftone-generator': { output: 'any', controls: [range('block', 'Dot spacing', 8, 3, 60, ' px'), color('ink', 'Dot color', '#111111'), color('paper', 'Paper color', '#ffffff')] },
  'hue-shift': { output: 'any', controls: [range('hue', 'Hue rotation', 90, 0, 360, '°')] },
  'image-filters': { output: 'any', controls: [select('preset', 'Filter', 'vivid', [['vivid', 'Vivid'], ['noir', 'Noir'], ['vintage', 'Vintage'], ['warm', 'Warm'], ['cool', 'Cool'], ['fade', 'Faded']]), range('amount', 'Strength', 100, 0, 100, '%')] },
  'image-effects': { output: 'any', controls: [select('effect', 'Effect', 'blur', [['blur', 'Blur'], ['sharpen', 'Sharpen'], ['pixelate', 'Pixelate'], ['posterize', 'Posterize'], ['emboss', 'Emboss'], ['edges', 'Edges'], ['sketch', 'Sketch'], ['grain', 'Grain'], ['vignette', 'Vignette']]), range('amount', 'Strength', 40, 1, 100, '%')] },
  'photo-editor': { output: 'any', controls: [range('brightness', 'Brightness', 0, -100, 100), range('contrast', 'Contrast', 0, -100, 100), range('saturation', 'Saturation', 0, -100, 100), range('warmth', 'Warmth', 0, -100, 100), range('fade', 'Fade', 0, 0, 100), range('sharpen', 'Sharpen', 0, 0, 100), anyAngle, flip, select('ratio', 'Crop to', 'none', [['none', 'No crop'], ...ratios])] },
  'add-text-to-image': { output: 'any', controls: [text('title', 'Text', 'Paperclip'), select('place', 'Position', 'bottom', [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']]), select('align', 'Alignment', 'center', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']]), range('size', 'Text size', 8, 2, 40, '%'), color('ink', 'Text color', '#ffffff'), check('outline', 'Add an outline', true), when(color('paper', 'Outline color', '#111111'), o => !!o.outline)] },
  'vignette-effect': { output: 'any', controls: [range('amount', 'Darkness', 60, 0, 100, '%'), color('ink', 'Vignette color', '#000000')] },
  'invert-image': { output: 'any' },
  'sepia-filter': { output: 'any', controls: [range('amount', 'Strength', 100, 0, 100, '%')] },
  'threshold-image': { output: 'any', controls: [range('amount', 'Cutoff brightness', 128, 0, 255)], note: 'Pixels at least this bright turn white; the rest turn black.' },
  'posterize-image': { output: 'any', controls: [range('amount', 'Shades per color channel', 4, 2, 32)] },
  'solarize-image': { output: 'any', controls: [range('amount', 'Invert channels brighter than', 128, 0, 255)] },
  'gamma-correction': { output: 'any', controls: [range('amount', 'Gamma', 1.5, 0.1, 4, '', 0.05)], note: '1 leaves the image unchanged. Higher values lift shadows; lower values deepen them.' },
  'colorize-image': { output: 'any', controls: [color('ink', 'Tint color', '#8196f5')] },
  'duotone-generator': { output: 'any', controls: [color('ink', 'Shadow color', '#1b1464'), color('paper', 'Highlight color', '#fadd7c')] },
  'film-grain': { output: 'any', controls: [range('amount', 'Grain', 35, 1, 100, '%')] },
  'image-color-blindness': { output: 'any', controls: [select('vision', 'Color vision', 'deuteranopia', [['protanopia', 'Protanopia (no red cones)'], ['deuteranopia', 'Deuteranopia (no green cones)'], ['tritanopia', 'Tritanopia (no blue cones)'], ['achromatopsia', 'Achromatopsia (no color)']])], note: 'An approximate simulation, useful for spotting contrast problems. It is not a diagnosis.' },
  'edge-detection': { output: 'any', controls: [range('amount', 'Sensitivity', 60, 5, 100, '%')] },
  'emboss-image': { output: 'any', controls: [range('amount', 'Depth', 50, 5, 100, '%')] },
  'photo-to-sketch': { output: 'any', controls: [range('amount', 'Pencil softness', 40, 5, 100, '%')] },
  'remove-background': { output: 'alpha', controls: [check('auto', 'Detect the background color from the edges', true), when(color('key', 'Background color', '#ffffff'), o => !o.auto), range('amount', 'Tolerance', 12, 0, 60, '%'), range('soft', 'Edge softness', 4, 0, 30, '%'), check('connected', 'Only remove areas touching the image edge', true)], note: 'Works on plain, single-color backdrops. It does not recognize subjects in a busy photo.' },
  'remove-white-background': { output: 'alpha', controls: [range('amount', 'Tolerance', 8, 0, 60, '%'), range('soft', 'Edge softness', 6, 0, 30, '%'), check('connected', 'Keep white areas inside the subject')] },
  'green-screen-remover': { output: 'alpha', controls: [range('amount', 'Removal strength', 60, 1, 100, '%')], note: 'Green spill on remaining edges is neutralized.' },
  'signature-extractor': { output: 'alpha', controls: [range('amount', 'Ink cutoff', 150, 20, 250), color('ink', 'Ink color', '#111111')], note: 'Raise the cutoff if strokes break up; lower it if paper shadows remain.' },
  'image-to-ico': { controls: [select('size', 'Icon sizes', 'all', [['all', '16, 32, 48, 64, 128 and 256 px'], ...['16', '32', '48', '64', '128', '256'].map(s => [s, `${s} px only`] as [string, string])])], note: iconFit },
  'favicon-generator': { note: 'ZIP with favicon.ico, PNG sizes, an Apple touch icon, a web manifest and the HTML tags to paste. ' + iconFit },
  'app-icon-generator': { controls: [color('background', 'Icon background', '#ffffff')], note: 'ZIP with iOS, Android launcher and store sizes. App stores reject transparent icons, so the background color fills any gaps.' },
  'color-extractor': { controls: [range('count', 'Number of colors', 8, 1, 16)] },
  'image-palette': { controls: [range('count', 'Number of colors', 6, 1, 16)], note: 'Also available as CSS custom properties below.' },
  'image-to-ascii': { controls: [range('columns', 'Characters per line', 72, 16, 200), check('invert', 'Invert for light text on dark backgrounds')] },
  'image-dimensions': { max: 30 },
  'image-viewer': {},
  'image-to-base64': { controls: [select('wrap', 'Copy as', 'uri', [['uri', 'Data URI'], ['raw', 'Base64 only'], ['html', 'HTML image tag'], ['css', 'CSS background']])], note: 'The original file is encoded byte for byte, including any metadata.' },
  'placeholder-image': { generator: true, output: 'any', controls: [...size, text('title', 'Label (blank shows the size)'), color('paper', 'Background color', '#d8dbe2'), color('ink', 'Text color', '#4a4f5c')] },
  'background-generator': { generator: true, output: 'any', controls: [...size, select('style', 'Style', 'linear', [['linear', 'Linear gradient'], ['radial', 'Radial gradient'], ['solid', 'Solid color']]), color('ink', 'First color', '#8196f5'), when(color('paper', 'Second color', '#fadd7c'), o => o.style !== 'solid'), when(range('degrees', 'Angle', 135, 0, 360, '°'), o => o.style === 'linear')] },
  'mesh-gradient-generator': { generator: true, output: 'any', controls: [...size, color('c1', 'Color 1', '#8196f5'), color('c2', 'Color 2', '#fa9387'), color('c3', 'Color 3', '#fadd7c'), color('c4', 'Color 4', '#8be4b6'), range('seed', 'Layout', 1, 1, 100)] },
  'noise-texture-generator': { generator: true, output: 'any', controls: [...size, range('grain', 'Grain size', 1, 1, 16, ' px'), range('amount', 'Contrast', 100, 1, 100, '%'), check('colored', 'Colored noise')] },
  'pattern-generator': { generator: true, output: 'any', controls: [...size, ...patterns] },
  'css-pattern-generator': { generator: true, controls: patterns },
  'text-favicon': { generator: true, controls: [text('title', 'Letter or emoji (up to 3)', 'P'), select('shape', 'Shape', 'rounded', [['square', 'Square'], ['rounded', 'Rounded'], ['circle', 'Circle']]), color('paper', 'Background color', '#8196f5'), color('ink', 'Text color', '#111111')], note: 'ZIP with favicon.ico, PNG sizes, an Apple touch icon, a web manifest and the HTML tags to paste.' },
}
export const defaultsFor = (spec: Spec): Options => ({
  ...Object.fromEntries((spec.controls ?? []).map(c => [c.key, c.value])),
  format: spec.output === 'lossy' ? 'webp' : 'png', quality: spec.quality ?? 85, matte: '#ffffff',
})
