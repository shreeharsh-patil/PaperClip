import { lazy, Suspense, useState } from 'react'
import DocumentPreview from './DocumentPreview'
import { plainTextDocument, VISUAL_EDIT_LIMIT, type TextDraft, type TextFormat } from './documents'

const SourceEditor = lazy(() => import('./SourceEditor'))
const RichTextComposer = lazy(() => import('./RichTextComposer'))

type Mode = 'write' | 'source' | 'preview'

export default function TextDialogBody({ name, initial, format, value, maxLength, readOnly, keepsFormatting, changedElsewhere, onApply }: {
  name: string
  initial: TextDraft
  format: TextFormat
  value: string
  maxLength?: number
  readOnly: boolean
  keepsFormatting: boolean
  changedElsewhere: boolean
  onApply: (draft: TextDraft) => void
}) {
  const previewFormat = format === 'prose' || format === 'html' || format === 'markdown' ? format : undefined
  const canWrite = !readOnly && (format === 'prose' || format === 'html') && initial.value.length <= VISUAL_EDIT_LIMIT
  const startingMode: Mode = readOnly && previewFormat ? 'preview' : canWrite && format === 'prose' ? 'write' : 'source'
  const [mode, setMode] = useState<Mode>(startingMode)
  const [opened, setOpened] = useState<ReadonlySet<Mode>>(() => new Set([startingMode]))
  const [draft, setDraft] = useState(initial)
  const source = readOnly ? value : draft.value
  const tooLong = maxLength !== undefined && source.length > maxLength && source !== initial.value
  const canRenderEditor = canWrite && draft.value.length <= VISUAL_EDIT_LIMIT
  const loading = <p className="pc-document-empty" role="status">Opening editor…</p>

  function select(next: Mode) {
    setOpened(current => current.has(next) ? current : new Set([...current, next]))
    setMode(next)
  }

  return (
    <>
      {previewFormat && (
        <div className="pc-text-toolbar pc-text-modes" role="group" aria-label="Workspace view">
          {canWrite && <button type="button" aria-pressed={mode === 'write'} onClick={() => select('write')}>Rich text</button>}
          <button type="button" aria-pressed={mode === 'source'} onClick={() => select('source')}>Source</button>
          <button type="button" aria-pressed={mode === 'preview'} onClick={() => select('preview')}>Preview</button>
        </div>
      )}
      {opened.has('write') && (
        <div hidden={mode !== 'write'}>
          {canRenderEditor
            ? <Suspense fallback={loading}>
                <RichTextComposer label={name + ' rich text'} value={format === 'html' ? draft.value : draft.styledHtml ?? plainTextDocument(draft.value)}
                  onChange={change => setDraft(format === 'html' ? { value: change.html } : { value: change.text, styledHtml: change.html })} />
              </Suspense>
            : <p className="pc-document-empty">This draft is too large for rich text editing. Continue in Source.</p>}
        </div>
      )}
      {opened.has('source') && (
        <div hidden={mode !== 'source'}>
          <Suspense fallback={loading}>
            <SourceEditor label={/\bsource$/i.test(name) ? name : name + ' source'} format={format} value={source} readOnly={readOnly}
              onChange={value => setDraft(current => current.value === value ? current : { value })} />
          </Suspense>
        </div>
      )}
      {mode === 'preview' && previewFormat && (
        <DocumentPreview label={name + ' preview'} format={draft.styledHtml ? 'html' : previewFormat}
          value={draft.styledHtml ?? source} />
      )}
      {!readOnly && (
        <footer className="pc-text-dialog-footer">
          <div>
            {changedElsewhere
              ? <p role="alert">The tool’s input changed while this editor was open. Reopen the editor to use the latest input.</p>
              : tooLong
                ? <p role="alert">Shorten the draft to {maxLength?.toLocaleString()} characters to apply it.</p>
                : format === 'prose' && <p>{keepsFormatting ? 'Formatting is included in the document.' : 'The tool uses the plain text. Formatting stays in this editor.'}</p>}
          </div>
          <button type="button" className="button button-primary" disabled={tooLong || changedElsewhere}
            onClick={() => onApply(draft)}>Apply changes</button>
        </footer>
      )}
    </>
  )
}
