import { EditorView } from '@codemirror/view'

// Chrome leaves a stray blank line when typing replaces several selected lines, so do that edit here.
// Brackets and quotes are left alone: they wrap the selection.
export const replaceLines = EditorView.domEventHandlers({
  beforeinput(event, editor) {
    const { doc, selection: { main } } = editor.state
    if (event.inputType !== 'insertText' || event.isComposing || !event.data || /[([{'"`]/.test(event.data)) return false
    if (editor.state.readOnly || editor.state.selection.ranges.length > 1 || doc.lineAt(main.from).number === doc.lineAt(main.to).number) return false
    event.preventDefault()
    editor.dispatch(editor.state.replaceSelection(event.data), { userEvent: 'input.type', scrollIntoView: true })
    return true
  },
})
