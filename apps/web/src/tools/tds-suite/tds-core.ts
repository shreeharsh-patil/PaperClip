// Pure local Text, Design, and Social helpers
import { marked, type Token, type Tokens } from 'marked'
import { analyzeReadingTime } from '../util-text-batch/util-text-core'

const FANCY_MAPS: Record<string, string> = {
  bold: '𝐀𝐁𝐂𝐃𝐄𝐅𝐆𝐇𝐈𝐉𝐊𝐋𝐌𝐍𝐎𝐏𝐐𝐑𝐒𝐓𝐔𝐕𝐖𝐗𝐘𝐙𝐚𝐛𝐜𝐝𝐞𝐟𝐠𝐡𝐢𝐣𝐤𝐥𝐦𝐧𝐨𝐩𝐪𝐫𝐬𝐭𝐮𝐯𝐰𝐱𝐲𝐳𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗',
  italic: '𝐴𝐵𝐶𝐷𝐸𝐹𝐺𝐻𝐼𝐽𝐾𝐿𝑀𝑁𝑂𝑃𝑄𝑅𝑆𝑇𝑈𝑉𝑊𝑋𝑌𝑍𝑎𝑏𝑐𝑑𝑒𝑓𝑔ℎ𝑖𝑗𝑘𝑙𝑚𝑛𝑜𝑝𝑞𝑟𝑠𝑡𝑢𝑣𝑤𝑥𝑦𝑧0123456789',
  cursive: '𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵𝒶𝒷𝒸𝒹ℯ𝒻ℊ𝒽𝒾𝒿𝓀𝓁𝓂𝓃ℴ𝓅𝓆𝓇𝓈𝓉𝓊𝓋𝓌𝓍𝓎𝓏0123456789',
  bubble: 'ⒶⒷⒸⒹⒺⒻⒼⒽⒾⒿⓀⓁⓂⓃⓄⓅⓆⓇⓈⓉⓊⓋⓌⓍⓎⓏⓐⓑⓒⓓⓔⓕⓖⓗⓘⓙⓚⓛⓜⓝⓞⓟⓠⓡⓢⓣⓤⓥⓦⓧⓨⓩ⓪①②③④⑤⑥⑦⑧⑨',
  sansbold: '𝗔𝗕𝗖𝗗𝗘𝗙𝗚𝗛𝗜𝗝𝗞𝗟𝗠𝗡𝗢𝗣𝗤𝗥𝗦𝗧𝗨𝗩𝗪𝗫𝗬𝗭𝗮𝗯𝗰𝗱𝗲𝗳𝗴𝗵𝗶𝗷𝗸𝗹𝗺𝗻𝗼𝗽𝗾𝗿𝘀𝘁𝘂𝘃𝘄𝘅𝘆𝘇𝟬𝟭𝟮𝟯𝟰𝟱𝟲𝟳𝟴𝟵',
  mono: '𝙰𝙱𝙲𝙳𝙴𝙵𝙶𝙷𝙸𝙹𝙺𝙻𝙼𝙽𝙾𝙿𝚀𝚁𝚂𝚃𝚄𝚅𝚆𝚇𝚈𝚉𝚊𝚋𝚌𝚍𝚎𝚏𝚐𝚑𝚒𝚓𝚔𝚕𝚖𝚗𝚘𝚙𝚚𝚛𝚜𝚝𝚞𝚟𝚠𝚡𝚢𝚣𝟶𝟷𝟸𝟹𝟺𝟻𝟼𝟽𝟾𝟿',
  double: '𝔸𝔹ℂ𝔻𝔼𝔽𝔾ℍ𝕀𝕁𝕂𝕃𝕄ℕ𝕆ℙℚℝ𝕊𝕋𝕌𝕍𝕎𝕏𝕐ℤ𝕒𝕓𝕔𝕕𝕖𝕗𝕘𝕙𝕚𝕛𝕜𝕝𝕞𝕟𝕠𝕡𝕢𝕣𝕤𝕥𝕦𝕧𝕨𝕩𝕪𝕫𝟘𝟙𝟚𝟛𝟜𝟝𝟞𝟟𝟠𝟡',
  wide: 'ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ０１２３４５６７８９',
  smallcaps: 'ABCDEFGHIJKLMNOPQRSTUVWXYZᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ0123456789',
}
const PLAIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'


const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
/** User-perceived characters: an emoji family or an accented letter is one item. */
export function graphemes(text: string): string[] {
  return segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text)
}

const FLIP = Object.fromEntries([
  ...Array.from('abcdefghijklmnopqrstuvwxyz').map((c, i) => [c, Array.from('ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz')[i]]),
  ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').map((c, i) => [c, Array.from('∀ᗺƆᗡƎℲ⅁HIſʞ⅂WNOԀΌᴚS⊥∩ΛMXʎZ')[i]]),
  ...Array.from('0123456789').map((c, i) => [c, Array.from('0ƖᄅƐㄣϛ9ㄥ86')[i]]),
  ...Array.from('.,\'"?!()[]{}<>&_').map((c, i) => [c, Array.from('˙\',„¿¡)(][}{><⅋‾')[i]]),
])
FLIP.Q = 'Ꝺ'

export const FANCY_STYLES: [string, string][] = [
  ['bold-text-generator', 'Bold serif'], ['sansbold', 'Bold sans'], ['italic-text-generator', 'Italic'], ['cursive-text-generator', 'Cursive'],
  ['bubble-text', 'Bubble'], ['small-caps-text', 'Small caps'], ['double', 'Double-struck'], ['mono', 'Monospace'], ['wide', 'Full width'],
  ['strikethrough-text', 'Strikethrough'], ['upside-down-text', 'Upside down'],
]

export function transformFancyText(text: string, style: string): string {
  if (style === 'strikethrough-text') return graphemes(text).map(c => /[\r\n]/.test(c) ? c : c + '\u0336').join('')
  if (style === 'upside-down-text') return graphemes(text).reverse().map(c => {
    const [base, ...marks] = Array.from(c.normalize('NFD'))
    return FLIP[base] ? FLIP[base] + marks.join('') : c
  }).join('')
  if (style === 'fancy-to-plain-text') return fancyToPlain(text)
  const key = FANCY_MAPS[style] ? style : style.includes('bold') ? 'bold' : style.includes('italic') ? 'italic' : style.includes('cursive') ? 'cursive' : style.includes('bubble') ? 'bubble' : 'smallcaps'
  const target = Array.from(FANCY_MAPS[key])
  return graphemes(text).map(c => {
    // Style the base letter and keep its accents: é becomes a styled e plus an accent.
    const [base, ...marks] = Array.from(c.normalize('NFD'))
    const idx = PLAIN.indexOf(base)
    return idx >= 0 ? target[idx] + marks.join('') : c
  }).join('')
}

const REVERSE = new Map<string, string>(Object.values(FANCY_MAPS).flatMap(map => Array.from(map).map((char, i): [string, string] => [char, PLAIN[i]]).filter(([char, plain]) => char !== plain)))
/** Undo decorative letters while leaving real accents, symbols and other scripts alone. */
function fancyToPlain(text: string) {
  return Array.from(text.replace(/[\u0332-\u0338\u20dd-\u20e3]/g, ''), char => {
    const known = REVERSE.get(char)
    if (known) return known
    const code = char.codePointAt(0)!
    const decorative = (code >= 0x1d400 && code <= 0x1d7ff) || (code >= 0x2460 && code <= 0x24ff) || (code >= 0x2776 && code <= 0x2793) ||
      (code >= 0xff01 && code <= 0xff5e) || (code >= 0x1f110 && code <= 0x1f149) || 'ℭℌℑℜℨℓ'.includes(char)
    if (decorative) {
      const plain = char.normalize('NFKC')
      if (plain !== char) return plain.replace(/^\((\w+)\)$/, '$1')
    }
    if (code >= 0x1f150 && code <= 0x1f169) return String.fromCharCode(65 + code - 0x1f150)
    if (code >= 0x1f170 && code <= 0x1f189) return String.fromCharCode(65 + code - 0x1f170)
    return char
  }).join('').normalize('NFC')
}

export const splitLines = (text: string) => text.split(/\r\n|\r|\n/)
const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’\-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu
export const wordTokens = (text: string) => (text.match(WORD) ?? []).map(word => word.toLocaleLowerCase().replaceAll('’', "'"))

export function textStats(text: string) {
  const { words, sentences, readLabel } = analyzeReadingTime(text)
  const characters = graphemes(text)
  const tokens = wordTokens(text)
  return {
    characters: characters.length,
    withoutSpaces: characters.filter(c => c.trim()).length,
    bytes: new TextEncoder().encode(text).length,
    words, sentences, readLabel,
    lines: text ? splitLines(text).length : 0,
    filledLines: splitLines(text).filter(line => line.trim()).length,
    paragraphs: text.trim() ? text.trim().split(/(?:\r\n|\r|\n)[^\S\r\n]*(?:\r\n|\r|\n)\s*/).length : 0,
    uniqueWords: new Set(tokens).size,
    averageWordLength: tokens.length ? Number((tokens.reduce((sum, word) => sum + graphemes(word).length, 0) / tokens.length).toFixed(1)) : 0,
  }
}

export function duplicateWords(text: string): [string, number][] {
  const counts = new Map<string, number>()
  for (const word of wordTokens(text)) counts.set(word, (counts.get(word) ?? 0) + 1)
  return [...counts].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1])
}

/** Phrases of 2 to 6 words that occur more than once, without the fragments of a longer repeat. */
export function repeatedPhrases(text: string): [string, number][] {
  const sentences = text.split(/[.!?;:。！？]+(?=\s|$)|[\r\n]+/).map(wordTokens)
  if (sentences.reduce((sum, words) => sum + words.length, 0) > 60_000) throw new Error('Phrase search handles up to 60,000 words. Try a shorter text.')
  const counts = new Map<string, number>()
  for (const words of sentences) for (let size = 2; size <= 6; size++) for (let i = 0; i + size <= words.length; i++) {
    const phrase = words.slice(i, i + size).join(' ')
    counts.set(phrase, (counts.get(phrase) ?? 0) + 1)
  }
  const repeated = [...counts].filter(([, count]) => count > 1).sort((a, b) => b[0].split(' ').length - a[0].split(' ').length)
  const covered = new Map<string, number>()
  const kept = repeated.filter(([phrase, count]) => {
    const words = phrase.split(' ')
    if (words.length > 2) for (const part of [words.slice(1).join(' '), words.slice(0, -1).join(' ')]) covered.set(part, Math.max(covered.get(part) ?? 0, count))
    return covered.get(phrase) !== count
  })
  return kept.sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
}

/** Numbers as written. A minus counts only where it cannot be a hyphen, as in 555-0199. */
export function extractNumbers(text: string): string[] {
  return text.match(/(?:(?<=^|[\s([{=:,;$€£¥*/])[-−+])?(?:(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?|(?<![\d.])\.\d+)(?:[eE][+-]?\d+(?![\p{L}\d]))?/gmu) ?? []
}

export function extractPhones(text: string): string[] {
  return (text.match(/(?<![\w.,/-]|\+)(?:\+|\(\+?)?\d(?:[ \t\u00a0().-]{0,3}\d){6,14}(?!\w|[.,-]\d)/g) ?? []).filter(candidate => {
    const digits = candidate.replace(/\D/g, '')
    if (/^\d{4}[-.]\d{1,2}[-.]\d{1,2}/.test(candidate) || /^\d+\.\d+$/.test(candidate)) return false
    if (/^\(?\+/.test(candidate)) return digits.length >= 8
    if (digits.startsWith('0')) return digits.length >= 9 && digits.length <= 14
    return digits.length === 10 || (digits.length === 11 && digits.startsWith('1')) || /^\d{3}[-. ]\d{4}$/.test(candidate)
  }).map(candidate => candidate.trim())
}

/** Applies a change to whole lines and keeps a final line break where it was. */
function onLines(text: string, change: (lines: string[]) => string[]) {
  const lines = splitLines(text)
  const newline = lines.length > 1 && lines.at(-1) === ''
  if (newline) lines.pop()
  return change(lines).join('\n') + (newline ? '\n' : '')
}
export type SortOrder = 'az' | 'za' | 'short' | 'long'
export function sortLines(text: string, order: SortOrder, caseSensitive = false) {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: caseSensitive ? 'variant' : 'accent', caseFirst: 'upper' })
  return onLines(text, lines => lines.sort((a, b) => order === 'az' ? collator.compare(a, b) : order === 'za' ? collator.compare(b, a)
    : (graphemes(a).length - graphemes(b).length) * (order === 'short' ? 1 : -1)))
}
export function uniqueLines(text: string, ignoreCase = false) {
  const seen = new Set<string>()
  return onLines(text, lines => lines.filter(line => {
    const key = ignoreCase ? line.trim().toLocaleLowerCase() : line
    return !seen.has(key) && Boolean(seen.add(key))
  }))
}
/** Fisher-Yates, so every order is equally likely. */
export function shuffleLines(text: string, random: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) {
  return onLines(text, lines => {
    for (let i = lines.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [lines[i], lines[j]] = [lines[j], lines[i]]
    }
    return lines
  })
}
export const removeEmptyLines = (text: string) => splitLines(text).filter(line => line.trim()).join('\n')
export const trimLines = (text: string) => splitLines(text).map(line => line.trim()).join('\n')
export const collapseSpaces = (text: string) => splitLines(text).map(line => line.replace(/[^\S\r\n]+/g, ' ').trim()).join('\n').trim()
export function straightenQuotes(text: string) {
  return text.replace(/[“”„‟«»″]/g, '"').replace(/[‘’‚‛‹›′]/g, "'").replace(/—/g, '--').replace(/[–‑]/g, '-').replace(/…/g, '...')
}

function inlineText(tokens: Token[] | undefined, fallback = ''): string {
  if (!tokens) return fallback
  return tokens.map(token => {
    if (token.type === 'image') return token.text as string
    if (token.type === 'html') return ''
    if ('tokens' in token && token.tokens) return inlineText(token.tokens)
    return 'text' in token ? unescapeEntities(String(token.text)) : ''
  }).join('')
}
const unescapeEntities = (text: string) => text.replace(/&(amp|lt|gt|quot|#39);/g, (_match, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[name]!))

export function generateMarkdownToc(md: string): string {
  const headings = marked.lexer(md).filter((token): token is Tokens.Heading => token.type === 'heading')
  if (!headings.length) return ''
  const base = Math.min(...headings.map(token => token.depth))
  const used = new Map<string, number>()
  return headings.map(token => {
    const title = inlineText(token.tokens, token.text).trim()
    // Same anchor rules as GitHub, including -1, -2 for repeated headings.
    const slug = title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-')
    const repeat = used.get(slug) ?? 0
    used.set(slug, repeat + 1)
    return `${'  '.repeat((token.depth) - base)}- [${title.replace(/([[\]\\])/g, '\\$1')}](#${slug}${repeat ? `-${repeat}` : ''})`
  }).join('\n')
}

export function extractMarkdownLinks(md: string): string[] {
  const found: string[] = []
  marked.walkTokens(marked.lexer(md), token => {
    if (token.type === 'link') found.push(`${inlineText(token.tokens, token.text as string) || '(no text)'} -> ${token.href as string}`)
    if (token.type === 'image') found.push(`Image: ${(token.text as string) || '(no alt text)'} -> ${token.href as string}`)
  })
  return found
}

/** Lossless clean-up: drops comments, prolog, editor metadata and layout whitespace, but never touches text or style content. */
export function optimizeSvg(svg: string): string {
  const tokens = svg.trim().match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>[]|\[[\s\S]*?\])*>|<(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</gi) ?? []
  const verbatim = /^(?:text|tspan|textPath|style|script|title|desc|foreignObject)$/
  const entities = tokens.some(token => /^<!DOCTYPE[\s\S]*<!ENTITY/i.test(token))
  const out: string[] = []
  const open: string[] = []
  let skip = 0
  for (const token of tokens) {
    if (token.startsWith('<!--') || /^<\?xml\b/i.test(token) || (/^<!DOCTYPE/i.test(token) && !entities)) continue
    const tag = /^<(\/?)([\w:.-]+)/.exec(token)
    const name = tag?.[2] ?? ''
    const closing = tag?.[1] === '/', single = /\/\s*>$/.test(token)
    const dropped = /^(?:metadata|sodipodi:.+|inkscape:.+)$/.test(name)
    if (skip || dropped) {
      if (dropped && !single) skip += closing ? -1 : 1
      continue
    }
    if (tag) {
      if (closing) open.pop()
      out.push(token.replace(/\s+(?:inkscape|sodipodi):[\w.-]+\s*=\s*(?:"[^"]*"|'[^']*')/g, '')
        .replace(/\s+(d|points|transform|viewBox)\s*=\s*(["'])([^"']*)\2/g, (_match, attribute: string, quote: string, value: string) => ` ${attribute}=${quote}${value.trim().replace(/\s+/g, ' ')}${quote}`)
        .replace(/"[^"]*"|'[^']*'|\s*=\s*|\s+(?=\/?>)|\s+/g, part => /^["']/.test(part) ? part : part.includes('=') ? '=' : /^\s+$/.test(part) ? ' ' : part)
        .replace(/ (?=\/?>$)/, ''))
      if (!closing && !single) open.push(name)
    } else if (/\S/.test(token) || open.some(parent => verbatim.test(parent))) out.push(token)
  }
  return out.join('')
}

export const SOCIAL_PRESETS: Record<string, { label: string; w: number; h: number }> = {
  'instagram-post-image': { label: 'Instagram Post', w: 1080, h: 1080 },
  'instagram-story-image': { label: 'Instagram Story', w: 1080, h: 1920 },
  'linkedin-banner-image': { label: 'LinkedIn Banner', w: 1584, h: 396 },
  'linkedin-post-image': { label: 'LinkedIn Post', w: 1200, h: 627 },
  'x-header-image': { label: 'X / Twitter Header', w: 1500, h: 500 },
  'x-post-image': { label: 'X / Twitter Post', w: 1600, h: 900 },
  'youtube-banner-image': { label: 'YouTube Banner', w: 2560, h: 1440 },
  'youtube-thumbnail-image': { label: 'YouTube Thumbnail', w: 1280, h: 720 },
  'social-image-maker': { label: 'Social Share Card', w: 1200, h: 630 },
  'social-image-resizer': { label: 'Social Resizer', w: 1200, h: 630 },
}
