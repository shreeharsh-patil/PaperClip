import { useDeferredValue, useMemo, type MouseEvent } from 'react'
import { DOCUMENT_LIMIT, previewMarkdown, sanitizeDocument, type DocumentFormat } from './documents'
import './text-workspace.css'

// A link in the preview must not replace this tab and lose the document.
const followLink = (event: MouseEvent) => {
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (!link) return
  event.preventDefault()
  if (/^(?:https?:|mailto:)/i.test(link.getAttribute('href') ?? '')) window.open(link.href, '_blank', 'noopener,noreferrer')
}

export default function DocumentPreview({ value, format, label = 'Document preview', empty = 'Your formatted text will appear here.' }: {
  value: string
  format: DocumentFormat
  label?: string
  empty?: string
}) {
  const source = useDeferredValue(value)
  const tooLarge = source.length > DOCUMENT_LIMIT
  const html = useMemo(() => {
    if (tooLarge || format === 'prose' || !source.trim()) return ''
    return format === 'markdown' ? previewMarkdown(source) : sanitizeDocument(source)
  }, [format, source, tooLarge])

  return (
    <div className="pc-document-preview" role="region" aria-label={label}>
      {tooLarge
        ? <p className="pc-document-empty">This document is too large to render. Open Source to read the full text.</p>
        : format === 'prose' && source
          ? <div className="pc-document-prose pc-document-plain">{source}</div>
          : html
            ? <div className="pc-document-prose" onClick={followLink} dangerouslySetInnerHTML={{ __html: html }} />
            : <p className="pc-document-empty">{empty}</p>}
    </div>
  )
}
