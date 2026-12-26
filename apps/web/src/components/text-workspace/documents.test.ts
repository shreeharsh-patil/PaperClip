// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { previewMarkdown, renderMarkdown } from './documents'

describe('markdown documents', () => {
  it('keeps pictures, relative links and task marks', () => {
    const html = renderMarkdown('![Cat](https://example.com/cat.png) [guide](docs/guide.md)\n\n- [x] done\n- [ ] next')
    expect(html).toContain('<img src="https://example.com/cat.png" alt="Cat">')
    expect(html).toContain('href="docs/guide.md"')
    expect(html).toContain('☑ done')
    expect(html).toContain('☐ next')
    expect(html).not.toContain('<input')
  })
  it('drops scripts and unsafe addresses', () => {
    const page = document.createElement('div')
    page.innerHTML = renderMarkdown('<script>alert(1)</script><img src=x onerror=alert(1)>\n\n[x](javascript:alert) <a href="java&#10;script:alert(1)">y</a> <a href="data:text/html,x">z</a> <a href=" vbscript:x">w</a>')
    expect(page.querySelector('script, [onerror]')).toBeNull()
    expect([...page.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual([null, null, null, null])
  })
  it('never loads web pictures in a preview', () => {
    const html = previewMarkdown('![Cat](https://example.com/cat.png)')
    expect(html).not.toContain('<img')
    expect(html).toContain('[Picture: Cat]')
  })
})
