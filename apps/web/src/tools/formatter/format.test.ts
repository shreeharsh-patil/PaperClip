import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { FORMATTER_MAX_BYTES, formatSource } from './format'

describe('Paperclip syntax-formatters', () => {
  it('formats strict JSON and preserves numeric literals in the source', async () => {
    const result = await formatSource('{"items":[1,2],"id":9007199254740993}', 'json', 2)
    expect(result).toMatch(/"items": \[1, 2\]/)
    expect(result).toContain('9007199254740993')
    expect(JSON.parse(result).items).toEqual([1, 2])
  })
  it('keeps every JSON number exactly as written', async () => {
    const result = await formatSource('{"a 1.50":1.10,"b":[-0.0,1E+05,2.50],"c":"3.10 \\" 4.0"}', 'json', 2)
    for (const kept of ['"a 1.50": 1.10', '-0.0', '1E+05', '2.50', '"3.10 \\" 4.0"']) expect(result).toContain(kept)
  })
  it('rejects malformed JSON including trailing commas', async () => {
    await expect(formatSource('{"hi":1,}', 'json', 2)).rejects.toThrow()
  })
  it('formats nested HTML without running script text', async () => {
    const result = await formatSource('<main><h1>Hi</h1><script>throw 1</script></main>', 'html', 2)
    expect(result).toContain('\n  <h1>Hi</h1>')
    expect(result).toContain('throw 1')
    await expect(formatSource('<div></span>', 'html', 2)).rejects.toThrow()
  })
  it('formats CSS declarations and reports unclosed blocks', async () => {
    const result = await formatSource('body{color:red;margin:0}', 'css', 4)
    expect(result).toContain('\n    color: red;')
    await expect(formatSource('body{color:red', 'css', 2)).rejects.toThrow()
  })
  it('formats JavaScript as text or returns parser errors', async () => {
    const result = await formatSource('const value={foo(){return 2}}', 'javascript', 2)
    expect(result).toContain('return 2;')
    await expect(formatSource('const broken = {', 'javascript', 2)).rejects.toThrow()
  })
  it('rejects blank and oversized inputs', async () => {
    await expect(formatSource(' ', 'json', 2)).rejects.toThrow(/enter some source/i)
    await expect(formatSource('é'.repeat(FORMATTER_MAX_BYTES), 'json', 2)).rejects.toThrow(/512 KB/)
  })
  it('keeps the meaning of regex literals, templates, comment-like strings and semicolon-free code', async () => {
    const source = 'const r = /[/"\'`]\\/\\/ *x/g\nconst t = `a  // ${ "/*" + `b\n  c` }`\nconst u = "http://x"\nlet n = 1\n;[1, 2].forEach(v => { n += v })\nconst f = () => {\n  return\n  1\n}\nout = [r.source, r.flags, t, u, n, f(), 010 === 8, 5 / 2 / 1]'
    const run = (code: string) => { const box: { out?: unknown } = {}; runInNewContext(code, box); return JSON.stringify(box.out) }
    const formatted = await formatSource(source, 'javascript', 2)
    expect(run(formatted)).toBe(run(source))
    expect(await formatSource(formatted, 'javascript', 2)).toBe(formatted)
  })
  it('keeps preformatted HTML, inline spacing and CSS strings exact', async () => {
    const html = await formatSource('<p>a<b>b</b> c</p><pre>x\n   y  z</pre><textarea> t\n  u</textarea>', 'html', 2)
    expect(html).toContain('a<b>b</b> c')
    expect(html).toContain('x\n   y  z</pre')
    // HTML ignores one line break right after the opening tag.
    expect(html).toMatch(/<textarea>\n? t\n  u<\/textarea/)
    const css = await formatSource('.sm\\:p::before{content:"/* a;  } */";background:url(data:a;b,//c)}', 'css', 2)
    expect(css).toContain('content: "/* a;  } */";')
    expect(css).toContain('url(data:a;b,//c)')
    expect(css).toContain('.sm\\:p::before')
  })
})
