import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { documentLink, sanitizeDocument } from './documents'
import './text-workspace.css'

export type RichTextChange = { html: string; text: string }

const extensions = [StarterKit.configure({
  link: {
    openOnClick: false,
    linkOnPaste: false,
    autolink: false,
    isAllowedUri: url => documentLink.test(url),
  },
})]
const parseOptions = { preserveWhitespace: 'full' } as const
const commands = [
  { label: 'Bold', mark: 'bold', run: (editor: Editor) => editor.chain().focus().toggleBold().run() },
  { label: 'Italic', mark: 'italic', run: (editor: Editor) => editor.chain().focus().toggleItalic().run() },
  { label: 'Underline', mark: 'underline', run: (editor: Editor) => editor.chain().focus().toggleUnderline().run() },
  { label: 'Strike', mark: 'strike', run: (editor: Editor) => editor.chain().focus().toggleStrike().run() },
  { label: 'Heading 1', mark: 'heading', attributes: { level: 1 }, run: (editor: Editor) => editor.chain().focus().toggleHeading({ level: 1 }).run() },
  { label: 'Heading 2', mark: 'heading', attributes: { level: 2 }, run: (editor: Editor) => editor.chain().focus().toggleHeading({ level: 2 }).run() },
  { label: 'Bullets', mark: 'bulletList', run: (editor: Editor) => editor.chain().focus().toggleBulletList().run() },
  { label: 'Numbered list', mark: 'orderedList', run: (editor: Editor) => editor.chain().focus().toggleOrderedList().run() },
  { label: 'Quote', mark: 'blockquote', run: (editor: Editor) => editor.chain().focus().toggleBlockquote().run() },
  { label: 'Code block', mark: 'codeBlock', run: (editor: Editor) => editor.chain().focus().toggleCodeBlock().run() },
]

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
  const toolbar = useEditorState({
    editor,
    selector: ({ editor: activeEditor }) => ({
      pressed: commands.map(command => activeEditor?.isActive(command.mark, command.attributes) ?? false),
      link: activeEditor?.isActive('link') ?? false,
      undo: activeEditor?.can().undo() ?? false,
      redo: activeEditor?.can().redo() ?? false,
    }),
  })

  useEffect(() => {
    if (!editor || lastValue.current === value) return
    lastValue.current = value
    editor.commands.setContent(sanitizeDocument(value), { emitUpdate: false, parseOptions })
  }, [editor, value])

  if (!editor) return <p className="pc-document-empty" role="status">Opening editor…</p>

  function editLink(activeEditor: Editor) {
    const current = activeEditor.getAttributes('link').href as string | undefined
    const next = window.prompt('Enter an HTTP, HTTPS, or mail link. Clear the field to remove the link.', current ?? '')
    if (next === null) return
    const href = next.trim()
    const chain = activeEditor.chain().focus().extendMarkRange('link')
    if (!href) chain.unsetLink().run()
    else if (documentLink.test(href)) chain.setLink({ href }).run()
    else window.alert('Enter an HTTP, HTTPS, or mail link.')
  }

  return (
    <div className="pc-rich-surface">
      <div className="pc-text-toolbar" role="group" aria-label="Text formatting">
        {commands.map((command, index) => (
          <button key={command.label} type="button" aria-pressed={toolbar?.pressed[index] ?? false}
            onMouseDown={event => event.preventDefault()} onClick={() => command.run(editor)}>{command.label}</button>
        ))}
        <button type="button" aria-pressed={toolbar?.link ?? false} onMouseDown={event => event.preventDefault()} onClick={() => editLink(editor)}>Link</button>
        <button type="button" disabled={!toolbar?.undo} onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().undo().run()}>Undo</button>
        <button type="button" disabled={!toolbar?.redo} onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().redo().run()}>Redo</button>
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}
