// HTML and SVG inspection. DOMParser documents are inert: nothing loads and no script runs.
const HIDDEN = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'IFRAME', 'OBJECT', 'SVG', 'MATH'])
const BLOCK = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY', 'TFOOT', 'THEAD', 'TR', 'UL'])
const hidden = (node: Node) => node instanceof Element && HIDDEN.has(node.tagName.toUpperCase())

function parse(html: string) { return new DOMParser().parseFromString(html, 'text/html').body }

export function stripHtml(html: string): string {
  let out = ''
  const lineBreak = () => { out = out.replace(/ +$/, ''); if (out && !out.endsWith('\n')) out += '\n' }
  const visit = (node: Node, pre: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? ''
      if (pre) out += text
      else {
        const flat = text.replace(/[ \t\r\n\f]+/g, ' ')
        out += !out || /[\s]$/.test(out) ? flat.replace(/^ /, '') : flat
      }
      return
    }
    if (!(node instanceof Element) || hidden(node)) return
    if (node.tagName === 'BR') { out = out.replace(/ +$/, '') + '\n'; return }
    const block = BLOCK.has(node.tagName)
    if (block) lineBreak()
    if ((node.tagName === 'TD' || node.tagName === 'TH') && node.previousElementSibling) out += '\t'
    node.childNodes.forEach(child => visit(child, pre || node.tagName === 'PRE' || node.tagName === 'TEXTAREA'))
    if (block) lineBreak()
  }
  parse(html).childNodes.forEach(node => visit(node, false))
  return out.trim()
}

export function htmlToMarkdown(html: string): string {
  const escape = (text: string) => text.replace(/([\\`*_[\]])/g, '\\$1').replace(/<(?=[a-z/!])/gi, '\\<')
  const target = (url: string) => /[\s()<>]/.test(url) ? `<${url.replace(/[<>\n]/g, encodeURIComponent)}>` : url
  const wrap = (text: string, mark: string) => {
    const [, before, body, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!
    return body ? before + mark + body + mark + after : text
  }
  const codeSpan = (text: string) => {
    const ticks = '`'.repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length)) + 1)
    const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
    return ticks + pad + text + pad + ticks
  }
  const inline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return escape((node.textContent ?? '').replace(/[ \t\r\n\f]+/g, ' '))
    if (!(node instanceof Element) || hidden(node)) return ''
    const inner = () => Array.from(node.childNodes, inline).join('')
    switch (node.tagName) {
      case 'BR': return '  \n'
      case 'STRONG': case 'B': return wrap(inner(), '**')
      case 'EM': case 'I': return wrap(inner(), '*')
      case 'DEL': case 'S': case 'STRIKE': return wrap(inner(), '~~')
      case 'CODE': case 'KBD': case 'SAMP': return node.textContent ? codeSpan(node.textContent) : ''
      case 'IMG': return `![${escape(node.getAttribute('alt') ?? '')}](${target(node.getAttribute('src') ?? '')})`
      case 'INPUT': return node.getAttribute('type') === 'checkbox' ? (node.hasAttribute('checked') ? '[x] ' : '[ ] ') : ''
      case 'A': {
        const href = node.getAttribute('href')
        const text = inner().trim()
        if (!href || /^\s*(?:javascript|vbscript|data):/i.test(href)) return text
        const title = node.getAttribute('title')
        return `[${text || href}](${target(href)}${title ? ` "${title.replace(/"/g, '\\"')}"` : ''})`
      }
      default: return inner()
    }
  }
  const tidy = (text: string) => text.replace(/[ \t]*\n[ \t]*/g, match => match.startsWith('  ') ? '  \n' : '\n').replace(/^\s+|\s+$/g, '')
    // Text that merely looks like Markdown at a line start must stay text.
    .replace(/^(\s*)([#>+-]|\d+[.)])(?=\s)/gm, (_match, space: string, mark: string) => space + (/^\d/.test(mark) ? mark.replace(/([.)])$/, '\\$1') : '\\' + mark))
  const indent = (text: string, width: number) => text.replace(/\n(?=[^\n])/g, '\n' + ' '.repeat(width))

  const blocks = (parent: Node): string[] => {
    const out: string[] = []
    let run = ''
    const flush = () => { const text = tidy(run); if (text) out.push(text); run = '' }
    parent.childNodes.forEach(node => {
      if (hidden(node)) return
      const hasBlock = node instanceof Element && (BLOCK.has(node.tagName) || Array.from(node.querySelectorAll('*')).some(child => BLOCK.has(child.tagName)))
      if (!(node instanceof Element) || !hasBlock) { run += inline(node); return }
      flush()
      const heading = /^H([1-6])$/.exec(node.tagName)
      if (heading) {
        const text = tidy(Array.from(node.childNodes, inline).join('')).replace(/\s*\n/g, ' ')
        if (text) out.push('#'.repeat(Number(heading[1])) + ' ' + text)
      } else if (node.tagName === 'HR') out.push('---')
      else if (node.tagName === 'PRE') {
        const code = (node.textContent ?? '').replace(/\n$/, '')
        const language = /(?:^|\s)lang(?:uage)?-([\w+#-]+)/.exec(node.querySelector('code')?.className ?? node.className)?.[1] ?? ''
        const fence = '`'.repeat(Math.max(3, ...(code.match(/`+/g) ?? []).map(ticks => ticks.length + 1)))
        out.push(`${fence}${language}\n${code}\n${fence}`)
      } else if (node.tagName === 'BLOCKQUOTE') out.push(blocks(node).join('\n\n').replace(/^/gm, '> ').replace(/^> $/gm, '>'))
      else if (node.tagName === 'UL' || node.tagName === 'OL') {
        let number = Number(node.getAttribute('start') ?? 1) || 1
        const items = Array.from(node.children).filter(child => child.tagName === 'LI').map(item => {
          const marker = node.tagName === 'OL' ? `${number++}. ` : '- '
          const parts = blocks(item)
          const loose = item.querySelector(':scope > p + p')
          return marker + indent(parts.join(loose ? '\n\n' : '\n'), marker.length)
        })
        if (items.length) out.push(items.join('\n'))
      } else if (node.tagName === 'TABLE') out.push(...table(node))
      else out.push(...blocks(node))
    })
    flush()
    return out
  }
  const table = (node: Element): string[] => {
    const rows = Array.from(node.querySelectorAll('tr')).filter(row => row.closest('table') === node)
      .map(row => Array.from(row.children).map(cell => tidy(Array.from(cell.childNodes, inline).join('')).replace(/\s*\n/g, '<br>').replace(/\|/g, '\\|')))
      .filter(row => row.length)
    const caption = node.querySelector(':scope > caption')
    const lead = caption ? [tidy(inline(caption))] : []
    if (!rows.length) return lead
    const width = Math.max(...rows.map(row => row.length))
    const line = (row: string[]) => `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`
    return [...lead, [line(rows[0]), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n')]
  }
  return blocks(parse(html)).join('\n\n')
}

export type SvgReport = { error: string } | {
  error?: undefined; width: string; height: string; viewBox: string; elements: [string, number][]; total: number
  colors: string[]; ids: number; notes: string[]
}
/** Embedded images need the namespace that inline SVG can omit. */
export function withNamespace(svg: string) {
  return /<svg\b[^>]*\sxmlns\s*=/i.test(svg) ? svg : svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"')
}
export function inspectSvg(source: string): SvgReport {
  if (!source.trim()) return { error: 'Paste SVG markup or open an SVG file.' }
  const doc = new DOMParser().parseFromString(withNamespace(source.trim()), 'image/svg+xml')
  const problem = doc.querySelector('parsererror')
  if (problem) return { error: 'This SVG is not valid XML: ' + ((problem.querySelector('div') ?? problem).textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) }
  const root = doc.documentElement
  if (root.localName !== 'svg') return { error: 'The outermost element must be <svg>.' }
  const all = [root, ...root.querySelectorAll('*')]
  const counts = new Map<string, number>(), colors = new Set<string>()
  let scripts = false, external = false
  for (const element of all) {
    counts.set(element.localName, (counts.get(element.localName) ?? 0) + 1)
    if (element.localName === 'script') scripts = true
    for (const { name, value } of Array.from(element.attributes)) {
      if (/^on/i.test(name)) scripts = true
      if (/(?:^|:)href$/.test(name) && !/^(?:#|data:)/.test(value.trim()) && element.localName !== 'a') external = true
      if (/^(?:fill|stroke|stop-color|flood-color|lighting-color|color)$/.test(name) && !/^(?:none|inherit|url\()/.test(value.trim())) colors.add(value.trim().toLowerCase())
      if (name === 'style') for (const match of value.matchAll(/(?:fill|stroke|stop-color|flood-color|color)\s*:\s*([^;]+)/g)) if (!/^(?:none|inherit|url\()/.test(match[1])) colors.add(match[1].trim().toLowerCase())
    }
  }
  const notes: string[] = []
  if (!root.getAttribute('viewBox')) notes.push('No viewBox, so the drawing will not scale with its box.')
  if (scripts) notes.push('Contains scripts or event handlers. They never run in this preview.')
  if (external) notes.push('Refers to external files, which are not loaded here.')
  if (counts.has('text')) notes.push('Contains live text, which depends on installed fonts.')
  return {
    width: root.getAttribute('width') ?? 'Not set', height: root.getAttribute('height') ?? 'Not set', viewBox: root.getAttribute('viewBox') ?? 'Not set',
    elements: [...counts].sort((a, b) => b[1] - a[1]), total: all.length, colors: [...colors], ids: all.filter(element => element.id).length, notes,
  }
}
