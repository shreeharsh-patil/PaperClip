import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { json } from '@codemirror/lang-json'
import { javascript } from '@codemirror/lang-javascript'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { openSearchPanel } from '@codemirror/search'
import { tags } from '@lezer/highlight'
import { basicSetup } from 'codemirror'
import { replaceLines } from './replace-lines'
import type { TextFormat } from './documents'
import './text-workspace.css'

const sync = Annotation.define<boolean>()
const syntax = {
  markdown,
  html,
  xml: html,
  css,
  json,
  javascript: () => javascript({ jsx: true }),
  typescript: () => javascript({ typescript: true, jsx: true }),
}
const highlights = syntaxHighlighting(HighlightStyle.define([
  { tag: [tags.keyword, tags.atom, tags.bool, tags.null], color: 'var(--pc-code-keyword)' },
  { tag: [tags.string, tags.regexp, tags.url], color: 'var(--pc-code-string)' },
  { tag: [tags.number, tags.className, tags.typeName], color: 'var(--pc-code-number)' },
  { tag: [tags.propertyName, tags.tagName, tags.attributeName], color: 'var(--pc-code-name)' },
  { tag: [tags.comment, tags.meta], color: 'var(--ink-3)' },
  { tag: [tags.heading, tags.strong], fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, textDecoration: 'underline' },
]))
const markdownActions = [
  { label: 'Heading', prefix: '## ', suffix: '', block: true },
  { label: 'Bold', prefix: '**', suffix: '**' },
  { label: 'Italic', prefix: '*', suffix: '*' },
  { label: 'Code', prefix: '`', suffix: '`' },
  { label: 'Quote', prefix: '> ', suffix: '', block: true },
  { label: 'Bullets', prefix: '- ', suffix: '', block: true },
  { label: 'Numbered list', prefix: '1. ', suffix: '', block: true },
  { label: 'Link', prefix: '[', suffix: '](https://example.com)' },
]

export default function SourceEditor({ value, format, label, onChange, readOnly = false }: {
  value: string
  format: TextFormat
  label: string
  onChange?: (value: string) => void
  readOnly?: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const [wrapped, setWrapped] = useState(true)
  const [wrapping] = useState(() => new Compartment())
  const sourceAtMount = useEffectEvent(() => value)
  const emit = useEffectEvent((source: string) => onChange?.(source))

  useEffect(() => {
    if (!container.current) return
    const language = format === 'text' || format === 'prose' ? [] : syntax[format]()
    const instance = new EditorView({
      parent: container.current,
      state: EditorState.create({
        doc: sourceAtMount(),
        extensions: [
          basicSetup, language, highlights, wrapping.of(EditorView.lineWrapping),
          EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
          EditorView.contentAttributes.of({
            'aria-label': label, spellcheck: format === 'prose' ? 'true' : 'false',
            ...(readOnly ? { tabindex: '0', 'aria-readonly': 'true' } : {}),
          }),
          replaceLines,
          EditorView.updateListener.of(update => {
            if (update.docChanged && !update.transactions.some(transaction => transaction.annotation(sync))) {
              emit(update.state.doc.toString())
            }
          }),
        ],
      }),
    })
    view.current = instance
    return () => { instance.destroy(); view.current = null }
  }, [format, label, readOnly, wrapping])

  useEffect(() => {
    view.current?.dispatch({ effects: wrapping.reconfigure(wrapped ? EditorView.lineWrapping : []) })
  }, [wrapped, wrapping, format, label, readOnly])

  useEffect(() => {
    const instance = view.current
    if (!instance || value.replace(/\r\n?/g, '\n') === instance.state.doc.toString()) return
    instance.dispatch({
      changes: { from: 0, to: instance.state.doc.length, insert: value },
      annotations: [sync.of(true), Transaction.addToHistory.of(false)],
    })
  }, [value])

  function insertFormat({ prefix, suffix, block }: typeof markdownActions[number]) {
    const instance = view.current
    if (!instance) return
    const selection = instance.state.selection.main
    const from = block ? instance.state.doc.lineAt(selection.from).from : selection.from
    const selected = instance.state.sliceDoc(from, selection.to) || 'text'
    instance.dispatch({
      changes: { from, to: selection.to, insert: prefix + selected + suffix },
      selection: { anchor: from + prefix.length, head: from + prefix.length + selected.length },
      scrollIntoView: true,
    })
    instance.focus()
  }

  return (
    <div className="pc-source-surface">
      <div className="pc-text-toolbar" role="group" aria-label="Source options">
        {format === 'markdown' && !readOnly && markdownActions.map(action => (
          <button key={action.label} type="button" onMouseDown={event => event.preventDefault()} onClick={() => insertFormat(action)}>{action.label}</button>
        ))}
        <button type="button" onClick={() => { if (view.current) openSearchPanel(view.current) }}>Find</button>
        <button type="button" aria-pressed={wrapped} onClick={() => setWrapped(value => !value)}>Wrap lines</button>
      </div>
      <div ref={container} />
    </div>
  )
}
