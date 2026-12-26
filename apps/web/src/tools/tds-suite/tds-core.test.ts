import { describe, expect, it } from 'vitest'
import {
  collapseSpaces, duplicateWords, extractMarkdownLinks, extractNumbers, extractPhones, FANCY_STYLES, generateMarkdownToc, optimizeSvg,
  repeatedPhrases, shuffleLines, sortLines, textStats, transformFancyText, uniqueLines,
} from './tds-core'
import { blobRadius, buttonCss, contrast, noiseSvg, spacingScale, svgUrl, typeScale } from './tds-design'

describe('tds-core', () => {
  it('transforms fancy Unicode text, generates Markdown TOC/links, and optimizes SVG', () => {
    expect(transformFancyText('Hi', 'bold-text-generator')).not.toBe('Hi')
    expect(transformFancyText('Hi', 'strikethrough-text')).toContain('\u0336')
    expect(generateMarkdownToc('# Title\n## Sub')).toContain('[Sub](#sub)')
    expect(extractMarkdownLinks('[Docs](https://example.com)')).toEqual(['Docs -> https://example.com'])
    expect(optimizeSvg('<svg>  <!-- c -->  <rect/>  </svg>')).toBe('<svg><rect/></svg>')
  })

  it('keeps emoji, accents and line order intact in decorated text, and reverses it', () => {
    expect(transformFancyText('👨‍👩‍👧 ab', 'upside-down-text')).toBe('qɐ 👨‍👩‍👧')
    expect(transformFancyText('👨‍👩‍👧\n', 'strikethrough-text')).toBe('👨‍👩‍👧\u0336\n')
    const plain = 'Zoë 42 café — ½ ™ 名前'
    for (const [style] of FANCY_STYLES.filter(([id]) => id !== 'upside-down-text' && id !== 'small-caps-text')) {
      expect(transformFancyText(plain, style), style).not.toBe(plain)
      expect(transformFancyText(transformFancyText(plain, style), 'fancy-to-plain-text'), style).toBe(plain)
    }
    expect(transformFancyText(transformFancyText('quick fox', 'small-caps-text'), 'fancy-to-plain-text')).toBe('quick fox')
  })

  it('counts what a reader sees', () => {
    expect(textStats('👨‍👩‍👧 e\u0301')).toMatchObject({ characters: 3, withoutSpaces: 2, words: 1, lines: 1 })
    expect(textStats('')).toMatchObject({ characters: 0, words: 0, lines: 0, sentences: 0, paragraphs: 0 })
    expect(textStats('One 3.5 two.\r\n\r\nNo full stop')).toMatchObject({ sentences: 2, paragraphs: 2, lines: 3 })
  })

  it('finds repeated words and whole phrases in any script', () => {
    expect(duplicateWords('Être ou être; don’t don\'t')).toEqual([['être', 2], ["don't", 2]])
    expect(repeatedPhrases('we like red tea. they like red tea. red tea')).toEqual([['red tea', 3], ['like red tea', 2]])
    expect(repeatedPhrases('one two. one three')).toEqual([])
  })

  it('extracts numbers and phone numbers without mixing them up', () => {
    expect(extractNumbers('$1,199.50, -3.5 and 800-555-0123, 1,2 v2 .5 6e3 10-20')).toEqual(['1,199.50', '-3.5', '800', '555', '0123', '1', '2', '2', '.5', '6e3', '10', '20'])
    expect(extractPhones('+44 20 7946 0958, (415) 555-0199 or 020 7946 0958; 555-0123')).toEqual(['+44 20 7946 0958', '(415) 555-0199', '020 7946 0958', '555-0123'])
    expect(extractPhones('2026-01-02 10:30, 4111 1111 1111 1111, 3.14159265358, 192.168.100.200, 12345')).toEqual([])
  })

  it('sorts, deduplicates and shuffles without inventing or losing lines', () => {
    expect(sortLines('p10\np2\nB\na\n', 'az')).toBe('a\nB\np2\np10\n')
    expect(sortLines('p10\np2', 'za')).toBe('p10\np2')
    expect(uniqueLines('A\na \nb\nA')).toBe('A\na \nb')
    expect(uniqueLines('A\na \nb\nA', true)).toBe('A\nb')
    expect(shuffleLines('a\nb\nc\n').split('\n').sort()).toEqual(['', 'a', 'b', 'c'])
    expect(shuffleLines('a\nb\nc', () => 0)).toBe('b\nc\na')
    expect(collapseSpaces('a \u00a0 b  \n\tc')).toBe('a b\nc')
  })

  it('reads Markdown structure rather than line patterns', () => {
    const md = '## Café `run()` & *you*!\n\n```\n# not a heading\n[no](x)\n```\n\nSetext\n------\n\n## Setext\n'
    expect(generateMarkdownToc(md)).toBe('- [Café run() & you!](#café-run--you)\n- [Setext](#setext)\n- [Setext](#setext-1)')
    expect(extractMarkdownLinks('[a](https://x.example/A_(B) "t") ![pic](p.png) <https://y.example> [r][1]\n\n[1]: https://z.example')).toEqual([
      'a -> https://x.example/A_(B)', 'Image: pic -> p.png', 'https://y.example -> https://y.example', 'r -> https://z.example',
    ])
  })

  it('optimizes SVG without touching text, styles or quoted values', () => {
    const svg = '<?xml version="1.0"?>\n<svg  xmlns:inkscape="i"\n viewBox=" 0 0  9 9 " inkscape:v="1">\n<metadata><a>x</a></metadata>\n<style>a  > b { }</style><text>two  <tspan>x</tspan> <tspan>y</tspan></text>\n<path d="M0 0\n  L1 1" aria-label="a = b"  /></svg>'
    expect(optimizeSvg(svg)).toBe('<svg xmlns:inkscape="i" viewBox="0 0 9 9"><style>a  > b { }</style><text>two  <tspan>x</tspan> <tspan>y</tspan></text><path d="M0 0 L1 1" aria-label="a = b"/></svg>')
  })

  it('generates usable design values', () => {
    expect(contrast('#000', '#fff')).toBeCloseTo(21, 5)
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
    expect(typeScale(16, 1.25, 1, 2).map(token => token.px)).toEqual([25, 20, 16, 12.8])
    expect(spacingScale(4, 6, 'steps').map(token => token.px)).toEqual([4, 8, 12, 16, 24, 32])
    expect(blobRadius(42, 45, 30, 45)).toBe('42% 58% 70% 30% / 45% 45% 55% 55%')
    expect(decodeURIComponent(svgUrl(noiseSvg(.8, 3, 35, 200)).slice(24, -2))).toBe(noiseSvg(.8, 3, 35, 200).replaceAll('"', "'"))
    expect(() => typeScale(NaN, 1.25, 1, 2)).toThrow(/Base size/)
    expect(() => buttonCss({ background: '#000', color: '#fff', radius: -1, padX: 1, padY: 1, size: 12, border: 1 })).toThrow(/Radius/)
  })
})
