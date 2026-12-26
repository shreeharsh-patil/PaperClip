// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { marked } from 'marked'
import { htmlToMarkdown, inspectSvg, stripHtml } from './tds-html'

describe('HTML conversion', () => {
  it('converts common structure to Markdown', () => {
    const html = '<h2>Title &amp; more</h2><p>Some <b>bold </b>and <em>it</em>, <a href="/a b" title="t">link</a><br>next</p><ul><li>One<ul><li>Two</li></ul></li><li><p>Three</p></li></ul><ol start="3"><li>x</li></ol><blockquote><p>a</p><p>b</p></blockquote><pre><code class="language-js">let a = 1\n  // *</code></pre><hr><table><tr><th>A</th><th>B</th></tr><tr><td>1|2</td></tr></table>'
    expect(htmlToMarkdown(html)).toBe([
      '## Title & more', 'Some **bold** and *it*, [link](</a b> "t")  \nnext', '- One\n  - Two\n- Three', '3. x', '> a\n>\n> b',
      '```js\nlet a = 1\n  // *\n```', '---', '| A | B |\n| --- | --- |\n| 1\\|2 |  |',
    ].join('\n\n'))
  })
  it('escapes literal Markdown so text survives a round trip, and drops scripts', () => {
    const text = '1. not *a* list <b> [x] `y`'
    const html = marked.parse(htmlToMarkdown('<p>1. not *a* list &lt;b&gt; [x] `y`</p><script>alert(1)</script><a href="javascript:alert(1)">z</a>'), { async: false })
    expect(stripHtml(html)).toBe(text + '\nz')
    expect(html).not.toMatch(/script/)
  })
  it('strips tags to readable text', () => {
    expect(stripHtml('<style>p{}</style><h1>Hi\n  there</h1><p>1 &lt; 2 &amp; <i>x</i>y<br>z</p><script>var a = "<p>"</script><table><tr><td>a</td><td>b</td></tr></table>')).toBe('Hi there\n1 < 2 & xy\nz\na\tb')
  })
  it('reports SVG facts and rejects broken XML', () => {
    expect(inspectSvg('<svg viewBox="0 0 1 1"><rect fill="#FFF" onclick="x()"/><g/><g/></svg>')).toMatchObject({ viewBox: '0 0 1 1', total: 4, colors: ['#fff'], elements: [['g', 2], ['svg', 1], ['rect', 1]] })
    expect(inspectSvg('<svg><rect></svg>').error).toMatch(/not valid XML/)
    expect(inspectSvg('<p/>').error).toMatch(/outermost/)
  })
})
