import { useDeferredValue, useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { basicSetup } from 'codemirror'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import './editor-tool.css'

const MAX_BYTES = 1024 * 1024
const NO_FILES: File[] = []
const tags = ['h1','h2','h3','h4','h5','h6','p','br','strong','b','em','i','s','strike','del','u','pre','code','blockquote','ul','ol','li','hr','a','table','thead','tbody','tr','th','td']
const clean = (html: string) => DOMPurify.sanitize(html, {
  ALLOWED_TAGS: tags, ALLOWED_ATTR: ['href','title','start'], ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false, ALLOWED_URI_REGEXP: /^(?:https?:\/\/|mailto:|#)/i,
})
const escape = (text: string) => text.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char] ?? char))
const renderMarkdown = (source: string) => clean(marked.parse(source, { async: false }))
function download(name: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
function exportHtml(contents: string) {
  download('paperclip-document.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Paperclip document</title></head><body>' + clean(contents) + '</body></html>', 'text/html;charset=utf-8')
}

function DocumentControls({ kind, files, onLoad, getSource, getText, exportActions, children }: {
  kind: 'rich' | 'markdown'; files: File[]; onLoad: (source: string, extension: string) => void;
  getSource: () => string; getText: () => string; exportActions: ReactNode; children: ReactNode;
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const seen = useRef<File | undefined>(undefined)
  const [remember, setRemember] = useState(false)
  const [message, setMessage] = useState('')
  const [hasSaved, setHasSaved] = useState(false)
  const key = 'paperclip:editor:v1:' + kind
  const source = getSource()
  const text = getText()
  const loadRef = useRef(onLoad)
  loadRef.current = onLoad

  useEffect(() => {
    try { setHasSaved(localStorage.getItem(key) !== null) } catch { /* storage disabled */ }
  }, [key])
  useEffect(() => {
    if (!remember) return
    const timer = window.setTimeout(() => {
      try {
        if (new Blob([source]).size > MAX_BYTES) {
          setMessage('Draft is too large to save in this browser.')
          return
        }
        localStorage.setItem(key, source)
        setHasSaved(true)
      } catch { setMessage('This browser could not save the draft.') }
    }, 250)
    return () => window.clearTimeout(timer)
  }, [key, remember, source])

  async function importFile(file: File) {
    const sequence = ++request.current
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!(kind === 'rich' ? ['html','htm','txt','md','markdown'] : ['md','markdown','txt']).includes(ext)) {
      setMessage(kind === 'rich' ? 'Open an HTML, Markdown, or plain text file.' : 'Open a Markdown or plain text file.')
      return
    }
    if (file.size > MAX_BYTES) { setMessage('Choose a document no larger than 1 MB.'); return }
    try {
      const body = await file.text()
      if (sequence !== request.current) return
      loadRef.current(body, ext)
      setMessage('Opened ' + file.name)
    } catch {
      if (sequence === request.current) setMessage('The document could not be opened.')
    }
  }

  const firstFile = files[0]
  useEffect(() => {
    if (firstFile && firstFile !== seen.current) {
      seen.current = firstFile
      void importFile(firstFile)
    }
    // The route supplies a new File object for a new drop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstFile])

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (file) void importFile(file)
  }

  function restore() {
    if (text.trim() && !window.confirm('Replace the current document with the saved draft?')) return
    try {
      const draft = localStorage.getItem(key)
      if (draft === null) { setHasSaved(false); return }
      request.current += 1
      loadRef.current(draft, kind === 'rich' ? 'html' : 'md')
      setMessage('Saved draft restored.')
    } catch { setMessage('This browser could not read the draft.') }
  }

  function forget() {
    if (!window.confirm('Delete the saved draft from this browser? The open document will stay here.')) return
    try {
      localStorage.removeItem(key)
      setRemember(false)
      setHasSaved(false)
      setMessage('Saved draft deleted.')
    } catch { setMessage('This browser could not delete the draft.') }
  }

  return <div className="pc-editor">
    <header className="pc-editor-files">
      <div className="pc-editor-actions">
        <input ref={input} type="file" accept={kind === 'rich' ? '.txt,.html,.htm,.md,.markdown' : '.txt,.md,.markdown'} onChange={choose} hidden />
        <button type="button" onClick={() => input.current?.click()}>Open file</button>
        {exportActions}
      </div>
      <div className="pc-editor-actions">
        <label htmlFor={id}><input id={id} type="checkbox" checked={remember} onChange={event => setRemember(event.currentTarget.checked)} /> Save drafts in this browser</label>
        {hasSaved && <><button type="button" onClick={restore}>Restore draft</button><button type="button" onClick={forget}>Delete draft</button></>}
      </div>
    </header>
    {children}
    <footer className="pc-editor-footer">
      <span>{text.trim() ? text.trim().split(/\s+/u).length.toLocaleString() : 0} words · {Array.from(text).length.toLocaleString()} characters</span>
      <span role="status">{message || 'Files stay on this device.'}</span>
    </footer>
  </div>
}

function RichText({ files }: { files: File[] }) {
  const [, setRevision] = useState(0)
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } })],
    content: '',
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': 'Rich text document', 'aria-multiline': 'true', class: 'pc-editor-rich' },
      transformPastedHTML: clean,
    },
    onUpdate: () => setRevision(previous => previous + 1),
  })
  const active = useEditorState({ editor, selector: ({ editor: e }) => ({
    bold: e?.isActive('bold') ?? false, italic: e?.isActive('italic') ?? false, strike: e?.isActive('strike') ?? false,
    underline: e?.isActive('underline') ?? false, h1: e?.isActive('heading', { level: 1 }) ?? false,
    h2: e?.isActive('heading', { level: 2 }) ?? false, ul: e?.isActive('bulletList') ?? false, ol: e?.isActive('orderedList') ?? false,
    quote: e?.isActive('blockquote') ?? false, code: e?.isActive('codeBlock') ?? false,
  }) })
  if (!editor) return <p role="status">Opening editor…</p>
  const chain = () => editor.chain().focus()
  function editLink() {
    if (!editor) return
    const current = editor.getAttributes('link').href as string | undefined
    const next = window.prompt('Enter an HTTPS, HTTP, or mailto link. Leave blank to remove it.', current ?? '')
    if (next === null) return
    const url = next.trim()
    if (!url) { chain().extendMarkRange('link').unsetLink().run(); return }
    if (!/^(?:https?:\/\/|mailto:)/i.test(url)) {
      window.alert('Use an HTTPS, HTTP, or mailto link.')
      return
    }
    chain().extendMarkRange('link').setLink({ href: url }).run()
  }
  const tools: Array<[string, boolean | undefined, () => unknown]> = [
    ['Bold',active?.bold,() => chain().toggleBold().run()], ['Italic',active?.italic,() => chain().toggleItalic().run()],
    ['Underline',active?.underline,() => chain().toggleUnderline().run()], ['Strike',active?.strike,() => chain().toggleStrike().run()],
    ['H1',active?.h1,() => chain().toggleHeading({level:1}).run()], ['H2',active?.h2,() => chain().toggleHeading({level:2}).run()],
    ['Bullets',active?.ul,() => chain().toggleBulletList().run()], ['Numbered list',active?.ol,() => chain().toggleOrderedList().run()],
    ['Quote',active?.quote,() => chain().toggleBlockquote().run()], ['Code block',active?.code,() => chain().toggleCodeBlock().run()],
    ['Link',undefined,editLink], ['Undo',undefined,() => chain().undo().run()], ['Redo',undefined,() => chain().redo().run()],
  ]
  return <DocumentControls kind="rich" files={files}
    getSource={() => editor.getHTML()} getText={() => editor.getText()}
    onLoad={(source, ext) => {
      const html = ext === 'html' || ext === 'htm' ? clean(source) : ext === 'txt' ?
        source.split(/\r?\n/).map(line => '<p>' + escape(line) + '</p>').join('') : renderMarkdown(source)
      editor.commands.setContent(html)
    }}
    exportActions={<><button type="button" onClick={() => exportHtml(editor.getHTML())}>Download HTML</button>
      <button type="button" onClick={() => download('paperclip-document.txt', editor.getText(), 'text/plain;charset=utf-8')}>Download text</button></>}>
    <div className="pc-editor-format" role="group" aria-label="Text formatting">
      {tools.map(([label, pressed, action]) => <button key={label} type="button" aria-pressed={pressed} onMouseDown={event => event.preventDefault()} onClick={action}>{label}</button>)}
    </div>
    <EditorContent editor={editor} />
  </DocumentControls>
}

function Markdown({ files }: { files: File[] }) {
  const container = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const [source, setSource] = useState('')
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>('split')
  const deferred = useDeferredValue(source)
  const previewTooLarge = deferred.length > MAX_BYTES
  const html = mode === 'edit' || previewTooLarge ? '' : renderMarkdown(deferred)
  useEffect(() => {
    if (!container.current) return
    const instance = new EditorView({
      parent: container.current,
      state: EditorState.create({
        doc: '',
        extensions: [basicSetup, markdown(), EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': 'Markdown source editor', spellcheck: 'false' }),
          EditorView.updateListener.of(update => { if (update.docChanged) setSource(update.state.doc.toString()) }),
        ],
      }),
    })
    view.current = instance
    return () => { instance.destroy(); view.current = null }
  }, [])

  function wrap(prefix: string, suffix = prefix) {
    const instance = view.current
    if (!instance) return
    const { from, to } = instance.state.selection.main
    const selected = instance.state.sliceDoc(from, to) || 'text'
    instance.dispatch({
      changes: { from, to, insert: prefix + selected + suffix },
      selection: { anchor: from + prefix.length, head: from + prefix.length + selected.length },
      scrollIntoView: true,
    })
    instance.focus()
  }
  function load(source: string) {
    const instance = view.current
    if (instance) instance.dispatch({ changes: { from: 0, to: instance.state.doc.length, insert: source } })
  }
  return <DocumentControls kind="markdown" files={files} onLoad={load} getSource={() => source} getText={() => source}
    exportActions={<><button type="button" onClick={() => download('paperclip-document.md', source, 'text/markdown;charset=utf-8')}>Download Markdown</button>
      <button type="button" onClick={() => exportHtml(renderMarkdown(source))}>Download HTML</button></>}>
    <div className="pc-editor-format" role="group" aria-label="Markdown view">
      <button type="button" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>Edit</button>
      <button type="button" aria-pressed={mode === 'split'} onClick={() => setMode('split')}>Split view</button>
      <button type="button" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>Preview</button>
      {mode !== 'preview' && <div className="pc-editor-actions" role="group" aria-label="Markdown formatting">
        <button type="button" onClick={() => wrap('**')}>Bold</button>
        <button type="button" onClick={() => wrap('*')}>Italic</button>
        <button type="button" onClick={() => wrap('`')}>Code</button>
      </div>}
    </div>
    <div className="pc-editor-panes" data-mode={mode}>
      <section aria-label="Markdown source" hidden={mode === 'preview'}>
        <h3>Markdown source</h3>
        <div ref={container} />
      </section>
      <section aria-label="Markdown preview" hidden={mode === 'edit'}>
        <h3>Preview</h3>
        {html ? <div className="pc-editor-prose" dangerouslySetInnerHTML={{ __html: html }} /> :
          <p className="pc-editor-empty">{previewTooLarge ? 'Live preview is paused for this large document. The Markdown source is still editable.' : 'Your formatted text will appear here.'}</p>}
      </section>
    </div>
  </DocumentControls>
}

export default function EditorTool({ toolId, files = NO_FILES }: { toolId: string; files?: File[] }) {
  return toolId === 'markdown-editor' ? <Markdown files={files} /> : <RichText files={files} />
}
