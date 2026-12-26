import DOMPurify from 'dompurify'
import { Marked } from 'marked'

export type TextFormat = 'text' | 'prose' | 'markdown' | 'html' | 'json' | 'css' | 'javascript' | 'typescript' | 'xml'
export type DocumentFormat = 'prose' | 'markdown' | 'html'
export type TextDraft = { value: string; styledHtml?: string }
export const DOCUMENT_LIMIT = 1024 * 1024
export const VISUAL_EDIT_LIMIT = 120_000

const documentTags = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'strong', 'b', 'em', 'i', 's', 'strike', 'del', 'u',
  'pre', 'code', 'blockquote', 'ul', 'ol', 'li', 'hr', 'a', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'div', 'span', 'section', 'article', 'header', 'footer', 'main',
]
export const documentLink = /^(?:https?:\/\/|mailto:|#)/i

export function sanitizeDocument(html: string) {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: documentTags,
    ALLOWED_ATTR: ['href', 'title', 'start', 'colspan', 'rowspan'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: documentLink,
  })
}

// Task lists become plain ☑ and ☐ so no form controls end up in a document.
const markdown = new Marked({ renderer: { checkbox: ({ checked }) => (checked ? '☑ ' : '☐ ') } })
// Web links, links within a site, and embedded pictures. Any other scheme (javascript:, file:) is dropped.
const exportUri = /^(?:https?:|mailto:|#|data:image\/(?:png|jpe?g|gif|webp);|[^:]*$)/i

/** Markdown as safe HTML for saving or publishing: pictures and relative links are kept. */
export function renderMarkdown(source: string) {
  return DOMPurify.sanitize(markdown.parse(source, { async: false }), {
    ALLOWED_TAGS: [...documentTags, 'img'],
    ALLOWED_ATTR: ['href', 'title', 'start', 'colspan', 'rowspan', 'src', 'alt'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: exportUri,
  })
}

/** For showing on screen: pictures from the web are named, not loaded, so a preview never contacts another site. */
export function previewMarkdown(source: string) {
  const template = document.createElement('template')
  template.innerHTML = renderMarkdown(source)
  for (const img of template.content.querySelectorAll('img')) {
    if (!img.getAttribute('src')?.startsWith('data:')) img.replaceWith(`[Picture: ${img.alt || img.getAttribute('src') || 'no description'}]`)
  }
  return template.innerHTML
}

export function escapeHtml(source: string) {
  return source.replace(/[&<>"']/g, char => {
    switch (char) {
      case '&': return '&amp;'
      case '<': return '&lt;'
      case '>': return '&gt;'
      case '"': return '&quot;'
      default: return '&#39;'
    }
  })
}

export function plainTextDocument(source: string) {
  return source.split(/\r\n?|\n/).map(line => `<p>${escapeHtml(line)}</p>`).join('')
}

export function documentText(html: string) {
  const template = document.createElement('template')
  template.innerHTML = sanitizeDocument(html)
  for (const br of template.content.querySelectorAll('br')) br.replaceWith('\n')
  for (const block of template.content.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre,hr')) block.after('\n')
  for (const cell of template.content.querySelectorAll('td + td, th + th')) cell.before('\t')
  for (const row of template.content.querySelectorAll('tr')) row.after('\n')
  return (template.content.textContent ?? '').replace(/\n$/, '')
}

export function documentFormat(extension: string): DocumentFormat | undefined {
  switch (extension) {
    case 'html':
    case 'htm': return 'html'
    case 'md':
    case 'markdown': return 'markdown'
    case 'txt': return 'prose'
  }
}
