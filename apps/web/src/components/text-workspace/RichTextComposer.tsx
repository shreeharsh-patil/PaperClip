import { useEffect, useRef, useState } from 'react'
import { EditorContent, Extension, Mark, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Code, Highlighter, Italic, Link2, List, ListOrdered,
  Minus, Quote, Redo2, RemoveFormatting, Strikethrough, Underline, Undo2,
} from 'lucide-react'
import { documentLink, sanitizeDocument, sanitizeInlineStyle } from './documents'
import './text-workspace.css'

export type RichTextChange = { html: string; text: string }

const TEXT_COLORS = ['#14161a', '#1746d1', '#b42318', '#0b7a48', '#6b2394', '#8a5a00'] as const
const HIGHLIGHT_COLORS = ['#fff3a8', '#c8f7dc', '#cfe3ff', '#ffd6e6', '#ffe0b8'] as const

const safeStyleAttr = (prop: 'color' | 'background-color' | 'text-align', value: string | null | undefined) => {
  if (!value) return undefined
  const filtered = sanitizeInlineStyle(`${prop}: ${value}`)
  return filtered ? filtered.slice(prop.length + 1).trim() : undefined
}

const TextAlignExt = Extension.create({
  name: 'textAlign',
  addGlobalAttributes() {
    return [
      {
        types: ['heading', 'paragraph'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: element => safeStyleAttr('text-align', element.style?.textAlign) ?? null,
            renderHTML: attributes => {
              const safe = safeStyleAttr('text-align', attributes.textAlign as string | undefined)
              return safe ? { style: `text-align: ${safe}` } : {}
            },
          },
        },
      },
    ]
  },
})

const TextColorMark = Mark.create({
  name: 'textColor',
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: element => safeStyleAttr('color', element.style?.color) ?? null,
        renderHTML: attributes => {
          const safe = safeStyleAttr('color', attributes.color as string | undefined)
          return safe ? { style: `color: ${safe}` } : {}
        },
      },
    }
  },
  parseHTML() {
    return [{ style: 'color', getAttrs: value => (typeof value === 'string' && safeStyleAttr('color', value) ? {} : false) }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  },
})

const TextHighlightMark = Mark.create({
  name: 'textHighlight',
  addAttributes() {
    return {
      color: {
        default: '#fff3a8',
        parseHTML: element => safeStyleAttr('background-color', element.style?.backgroundColor) ?? '#fff3a8',
        renderHTML: attributes => {
          const safe = safeStyleAttr('background-color', attributes.color as string | undefined) ?? '#fff3a8'
          return { style: `background-color: ${safe}` }
        },
      },
    }
  },
  parseHTML() {
    return [{ tag: 'mark' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', HTMLAttributes, 0]
  },
})

const extensions = [
  StarterKit.configure({
    link: {
      openOnClick: false,
      linkOnPaste: false,
      autolink: false,
      isAllowedUri: url => documentLink.test(url),
    },
  }),
  TextAlignExt,
  TextColorMark,
  TextHighlightMark,
]

const parseOptions = { preserveWhitespace: 'full' } as const

function editedText(editor: Editor) {
  const lines: string[] = []
  editor.state.doc.descendants(node => {
    if (!node.isTextblock) return true
    lines.push(node.textBetween(0, node.content.size, '', '\n'))
    return false
  })
  return lines.join('\n')
}

export default function RichTextComposer({ value, onChange, label }: {
  value: string
  onChange: (value: RichTextChange) => void
  label: string
}) {
  const [initial] = useState(() => sanitizeDocument(value))
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const [linkError, setLinkError] = useState('')
  const lastValue = useRef(value)
  const editor = useEditor({
    extensions,
    content: initial,
    parseOptions,
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': label, 'aria-multiline': 'true', class: 'pc-document-prose pc-rich-composer' },
      transformPastedHTML: sanitizeDocument,
    },
    onUpdate: ({ editor: activeEditor }) => {
      const html = activeEditor.getHTML()
      lastValue.current = html
      onChange({ html, text: editedText(activeEditor) })
    },
  })

  const state = useEditorState({
    editor,
    selector: ({ editor: activeEditor }) => {
      if (!activeEditor) {
        return {
          block: 'p', bold: false, italic: false, underline: false, strike: false, code: false,
          bulletList: false, orderedList: false, blockquote: false, codeBlock: false,
          link: false, align: 'left', color: '', highlight: '', undo: false, redo: false,
        }
      }
      const block = activeEditor.isActive('heading', { level: 1 }) ? 'h1'
        : activeEditor.isActive('heading', { level: 2 }) ? 'h2'
          : activeEditor.isActive('heading', { level: 3 }) ? 'h3'
            : activeEditor.isActive('codeBlock') ? 'codeBlock' : 'p'
      const headingAlign = activeEditor.getAttributes('heading').textAlign as string | undefined
      const paraAlign = activeEditor.getAttributes('paragraph').textAlign as string | undefined
      return {
        block,
        bold: activeEditor.isActive('bold'),
        italic: activeEditor.isActive('italic'),
        underline: activeEditor.isActive('underline'),
        strike: activeEditor.isActive('strike'),
        code: activeEditor.isActive('code'),
        bulletList: activeEditor.isActive('bulletList'),
        orderedList: activeEditor.isActive('orderedList'),
        blockquote: activeEditor.isActive('blockquote'),
        codeBlock: activeEditor.isActive('codeBlock'),
        link: activeEditor.isActive('link'),
        align: headingAlign || paraAlign || 'left',
        color: (activeEditor.getAttributes('textColor').color as string | undefined) ?? '',
        highlight: activeEditor.isActive('textHighlight') ? ((activeEditor.getAttributes('textHighlight').color as string | undefined) ?? '#fff3a8') : '',
        undo: activeEditor.can().undo(),
        redo: activeEditor.can().redo(),
      }
    },
  })

  useEffect(() => {
    if (!editor || lastValue.current === value) return
    lastValue.current = value
    editor.commands.setContent(sanitizeDocument(value), { emitUpdate: false, parseOptions })
  }, [editor, value])

  if (!editor) return <p className="pc-document-empty" role="status">Opening editor…</p>

  const active = state!

  function setBlock(next: string) {
    const chain = editor!.chain().focus()
    if (next === 'h1') chain.setHeading({ level: 1 }).run()
    else if (next === 'h2') chain.setHeading({ level: 2 }).run()
    else if (next === 'h3') chain.setHeading({ level: 3 }).run()
    else if (next === 'codeBlock') chain.toggleCodeBlock().run()
    else chain.setParagraph().run()
  }

  function setAlign(align: 'left' | 'center' | 'right' | 'justify') {
    const type = editor!.isActive('heading') ? 'heading' : 'paragraph'
    editor!.chain().focus().updateAttributes(type, { textAlign: align === 'left' ? null : align }).run()
  }

  function openLinkBar() {
    const current = (editor!.getAttributes('link').href as string | undefined) ?? ''
    setLinkUrl(current)
    setLinkError('')
    setLinkOpen(open => !open)
  }

  function applyLink() {
    const href = linkUrl.trim()
    const chain = editor!.chain().focus().extendMarkRange('link')
    if (!href) {
      chain.unsetLink().run()
      setLinkOpen(false)
      setLinkError('')
      return
    }
    if (!documentLink.test(href)) {
      setLinkError('Use an https://, http://, mailto:, or #anchor link.')
      return
    }
    chain.setLink({ href }).run()
    setLinkOpen(false)
    setLinkError('')
  }

  function applyTextColor(color: string | null) {
    const chain = editor!.chain().focus()
    if (!color) chain.unsetMark('textColor').run()
    else chain.setMark('textColor', { color }).run()
  }

  function applyHighlight(color: string | null) {
    const chain = editor!.chain().focus()
    if (!color) chain.unsetMark('textHighlight').run()
    else chain.setMark('textHighlight', { color }).run()
  }

  return (
    <div className="pc-rich-surface">
      <div className="pc-text-toolbar" role="group" aria-label="Text formatting">
        <select
          className="pc-text-block-select"
          aria-label="Text style"
          value={active.block}
          onChange={e => setBlock(e.currentTarget.value)}
        >
          <option value="p">Normal text</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
          <option value="codeBlock">Code block</option>
        </select>
        <span className="pc-toolbar-sep" aria-hidden="true" />
        <button type="button" title="Bold" aria-label="Bold" aria-pressed={active.bold} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={15} /></button>
        <button type="button" title="Italic" aria-label="Italic" aria-pressed={active.italic} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={15} /></button>
        <button type="button" title="Underline" aria-label="Underline" aria-pressed={active.underline} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleUnderline().run()}><Underline size={15} /></button>
        <button type="button" title="Strikethrough" aria-label="Strikethrough" aria-pressed={active.strike} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough size={15} /></button>
        <button type="button" title="Inline code" aria-label="Inline code" aria-pressed={active.code} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleCode().run()}><Code size={15} /></button>
        <span className="pc-toolbar-sep" aria-hidden="true" />
        <div className="pc-swatch-strip" role="group" aria-label="Text color">
          {TEXT_COLORS.map(color => (
            <button
              key={color}
              type="button"
              className="pc-mini-swatch"
              style={{ backgroundColor: color }}
              title={`Text color ${color}`}
              aria-label={`Text color ${color}`}
              aria-pressed={active.color.toLowerCase() === color}
              onMouseDown={e => e.preventDefault()}
              onClick={() => applyTextColor(active.color.toLowerCase() === color ? null : color)}
            />
          ))}
        </div>
        <div className="pc-swatch-strip" role="group" aria-label="Highlight color">
          <Highlighter size={13} aria-hidden="true" />
          {HIGHLIGHT_COLORS.map(color => (
            <button
              key={color}
              type="button"
              className="pc-mini-swatch"
              style={{ backgroundColor: color }}
              title={`Highlight ${color}`}
              aria-label={`Highlight ${color}`}
              aria-pressed={active.highlight.toLowerCase() === color}
              onMouseDown={e => e.preventDefault()}
              onClick={() => applyHighlight(active.highlight.toLowerCase() === color ? null : color)}
            />
          ))}
        </div>
        <span className="pc-toolbar-sep" aria-hidden="true" />
        <button type="button" title="Align left" aria-label="Align left" aria-pressed={active.align === 'left'} onMouseDown={e => e.preventDefault()} onClick={() => setAlign('left')}><AlignLeft size={15} /></button>
        <button type="button" title="Align center" aria-label="Align center" aria-pressed={active.align === 'center'} onMouseDown={e => e.preventDefault()} onClick={() => setAlign('center')}><AlignCenter size={15} /></button>
        <button type="button" title="Align right" aria-label="Align right" aria-pressed={active.align === 'right'} onMouseDown={e => e.preventDefault()} onClick={() => setAlign('right')}><AlignRight size={15} /></button>
        <button type="button" title="Justify" aria-label="Justify" aria-pressed={active.align === 'justify'} onMouseDown={e => e.preventDefault()} onClick={() => setAlign('justify')}><AlignJustify size={15} /></button>
        <span className="pc-toolbar-sep" aria-hidden="true" />
        <button type="button" title="Bulleted list" aria-label="Bullets" aria-pressed={active.bulletList} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleBulletList().run()}><List size={15} /></button>
        <button type="button" title="Numbered list" aria-label="Numbered list" aria-pressed={active.orderedList} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered size={15} /></button>
        <button type="button" title="Quote" aria-label="Quote" aria-pressed={active.blockquote} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleBlockquote().run()}><Quote size={15} /></button>
        <button type="button" title="Horizontal rule" aria-label="Horizontal rule" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setHorizontalRule().run()}><Minus size={15} /></button>
        <button type="button" title="Link" aria-label="Link" aria-pressed={active.link || linkOpen} onMouseDown={e => e.preventDefault()} onClick={openLinkBar}><Link2 size={15} /></button>
        <button type="button" title="Clear formatting" aria-label="Clear formatting" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}><RemoveFormatting size={15} /></button>
        <span className="pc-toolbar-sep" aria-hidden="true" />
        <button type="button" title="Undo" aria-label="Undo" disabled={!active.undo} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().undo().run()}><Undo2 size={15} /></button>
        <button type="button" title="Redo" aria-label="Redo" disabled={!active.redo} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().redo().run()}><Redo2 size={15} /></button>
      </div>
      {linkOpen && (
        <form
          className="pc-link-bar"
          onSubmit={e => { e.preventDefault(); applyLink() }}
        >
          <input
            type="text"
            aria-label="Link URL"
            placeholder="https://example.com or mailto:name@example.com"
            value={linkUrl}
            autoFocus
            onChange={e => { setLinkUrl(e.currentTarget.value); setLinkError('') }}
          />
          <button type="submit">Apply</button>
          {active.link && (
            <button type="button" onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); setLinkOpen(false); setLinkError('') }}>Remove</button>
          )}
          <button type="button" onClick={() => { setLinkOpen(false); setLinkError('') }}>Cancel</button>
          {linkError && <span role="alert" className="pc-link-error">{linkError}</span>}
        </form>
      )}
      <EditorContent editor={editor} />
    </div>
  )
}
