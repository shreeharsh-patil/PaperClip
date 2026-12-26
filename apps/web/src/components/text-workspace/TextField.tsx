import { lazy, Suspense, useEffect, useId, useRef, useState, type ComponentPropsWithRef, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Expand } from 'lucide-react'
import type { TextDraft, TextFormat } from './documents'
import './text-workspace.css'

const TextDialogBody = lazy(() => import('./TextDialogBody'))
export function TextWorkspaceAction({ name, value, format = 'text', onApply, onStyledChange, maxLength, disabled = false }: {
  name: string
  value: string
  format?: TextFormat
  onApply?: (value: string) => void
  onStyledChange?: (html: string | undefined) => void
  maxLength?: number
  disabled?: boolean
}) {
  const [session, setSession] = useState<{ draft: TextDraft; format: TextFormat }>()
  const savedStyle = useRef<TextDraft | undefined>(undefined)
  const readOnly = !onApply
  useEffect(() => {
    if (savedStyle.current?.value !== value) savedStyle.current = undefined
  }, [value])

  function openChanged(open: boolean) {
    if (!open) {
      setSession(undefined)
      return
    }
    const draft = format === 'prose' && savedStyle.current?.value === value ? savedStyle.current : { value }
    setSession({ draft, format })
  }

  return (
    <Dialog.Root open={!!session} onOpenChange={openChanged}>
      <Dialog.Trigger type="button" className="pc-text-launch"
        aria-label={(readOnly ? 'Open viewer for ' : 'Expand editor for ') + name}
        data-text-workspace-trigger="" disabled={disabled || (readOnly && !value)}>
        <Expand size={14} aria-hidden="true" /> {readOnly ? 'View' : 'Expand'}
      </Dialog.Trigger>
      {session && (
        <Dialog.Portal>
          <Dialog.Overlay className="pc-text-overlay" />
          <Dialog.Content className="pc-text-dialog">
            <header className="pc-text-dialog-header">
              <div>
                <Dialog.Title>{name}</Dialog.Title>
                <Dialog.Description>{readOnly ? 'Read the result in a larger workspace.' : 'Apply your edits to update the tool.'}</Dialog.Description>
              </div>
              <Dialog.Close type="button" className="button button-ghost">Close</Dialog.Close>
            </header>
            <Suspense fallback={<p className="pc-document-empty" role="status">Opening workspace…</p>}>
              <TextDialogBody name={name} initial={session.draft} format={session.format}
                value={value} maxLength={maxLength} readOnly={readOnly} keepsFormatting={!!onStyledChange}
                changedElsewhere={value !== session.draft.value || format !== session.format}
                onApply={draft => {
                  savedStyle.current = draft.styledHtml ? draft : undefined
                  onStyledChange?.(draft.styledHtml)
                  if (draft.value !== value) onApply?.(draft.value)
                  setSession(undefined)
                }} />
            </Suspense>
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  )
}

type TextFieldProps = Omit<ComponentPropsWithRef<'textarea'>, 'children' | 'onChange' | 'defaultValue' | 'value'> & {
  value: string
  label?: ReactNode
  workspaceName?: string
  fieldClassName?: string
  format?: TextFormat
  onValueChange?: (value: string) => void
  onStyledChange?: (html: string | undefined) => void
}

export function TextField({ label, workspaceName, fieldClassName, format, id, value, onValueChange, onStyledChange, readOnly,
  disabled, maxLength, ...textareaProps }: TextFieldProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const name = workspaceName ?? (typeof label === 'string' ? label : textareaProps['aria-label']) ?? 'text'
  const launch = <TextWorkspaceAction name={name} value={value} format={format} maxLength={maxLength}
    disabled={disabled} onApply={readOnly ? undefined : onValueChange} onStyledChange={onStyledChange} />

  return (
    <div className={['pc-text-field', label && 'field', fieldClassName].filter(Boolean).join(' ')}>
      {label && <div className="pc-text-field-heading"><label htmlFor={inputId}>{label}</label>{launch}</div>}
      <textarea {...textareaProps} id={inputId} value={value} readOnly={readOnly} disabled={disabled} maxLength={maxLength}
        onChange={onValueChange ? event => {
          onStyledChange?.(undefined)
          onValueChange(event.currentTarget.value)
        } : undefined} />
      {!label && <div className="pc-text-field-action">{launch}</div>}
    </div>
  )
}
