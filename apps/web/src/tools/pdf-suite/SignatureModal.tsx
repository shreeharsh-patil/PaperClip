import { useCallback, useEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Eraser, PenLine, Type, Undo2, Upload, X } from 'lucide-react'
import {
  INK_SWATCHES,
  SIGNATURE_STYLES,
  cropCanvasInk,
  loadImageCached,
  removeLightBackground,
  renderTypedSignature,
  type SignatureStyle,
} from './pdf-editor-core'

export type CreatedSignature = {
  dataUrl: string
  ratio: number
  kind: 'draw' | 'type' | 'upload'
  label: string
}

type Tab = 'draw' | 'type' | 'upload'
type Props = {
  open: boolean
  purpose: 'signature' | 'initials' | 'stamp'
  initialName?: string
  onOpenChange: (open: boolean) => void
  onSave: (sig: CreatedSignature) => void
}

const PAD_WIDTH = 900
const PAD_HEIGHT = 280

export default function SignatureModal({ open, purpose, initialName = '', onOpenChange, onSave }: Props) {
  const defaultTab: Tab = purpose === 'stamp' ? 'upload' : 'draw'
  const [tab, setTab] = useState<Tab>(defaultTab)
  const [color, setColor] = useState<string>('#152b84')
  const [strokeWidth, setStrokeWidth] = useState<number>(4.5)
  const [strokes, setStrokes] = useState<Array<Array<{ x: number; y: number }>>>([])
  const [typedText, setTypedText] = useState(initialName)
  const [styleId, setStyleId] = useState<SignatureStyle>('script')
  const [uploadRaw, setUploadRaw] = useState<{ dataUrl: string; img: HTMLImageElement } | null>(null)
  const [removeBg, setRemoveBg] = useState(true)
  const [threshold, setThreshold] = useState(215)
  const [uploadPreview, setUploadPreview] = useState<{ dataUrl: string; ratio: number } | null>(null)
  const [draggingFile, setDraggingFile] = useState(false)
  const [error, setError] = useState('')

  const padRef = useRef<HTMLCanvasElement>(null)
  const activeStroke = useRef<Array<{ x: number; y: number }> | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setTab(purpose === 'stamp' ? 'upload' : 'draw')
    setError('')
    if (initialName && !typedText) setTypedText(initialName)
  }, [open, purpose]) // eslint-disable-line react-hooks/exhaustive-deps

  const redrawPad = useCallback((list: Array<Array<{ x: number; y: number }>>, strokeColor: string, width: number) => {
    const canvas = padRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.strokeStyle = strokeColor
    ctx.lineWidth = width * 1.4
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const stroke of list) {
      if (!stroke.length) continue
      ctx.beginPath()
      ctx.moveTo(stroke[0].x, stroke[0].y)
      if (stroke.length === 1) {
        ctx.lineTo(stroke[0].x + 0.5, stroke[0].y + 0.5)
      } else {
        for (let i = 1; i < stroke.length; i++) {
          const prev = stroke[i - 1]
          const curr = stroke[i]
          const midX = (prev.x + curr.x) / 2
          const midY = (prev.y + curr.y) / 2
          ctx.quadraticCurveTo(prev.x, prev.y, midX, midY)
        }
        const last = stroke.at(-1)!
        ctx.lineTo(last.x, last.y)
      }
      ctx.stroke()
    }
  }, [])

  useEffect(() => {
    if (open && tab === 'draw') {
      const frame = requestAnimationFrame(() => redrawPad(strokes, color, strokeWidth))
      return () => cancelAnimationFrame(frame)
    }
  }, [open, tab, strokes, color, strokeWidth, redrawPad])

  useEffect(() => {
    if (!uploadRaw) { setUploadPreview(null); return }
    if (removeBg) {
      setUploadPreview(removeLightBackground(uploadRaw.img, threshold))
    } else {
      setUploadPreview({
        dataUrl: uploadRaw.dataUrl,
        ratio: uploadRaw.img.naturalWidth / Math.max(1, uploadRaw.img.naturalHeight),
      })
    }
  }, [uploadRaw, removeBg, threshold])

  function padPoint(event: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: (event.clientX - rect.left) * (event.currentTarget.width / Math.max(1, rect.width)),
      y: (event.clientY - rect.top) * (event.currentTarget.height / Math.max(1, rect.height)),
    }
  }

  function onPadDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    const pt = padPoint(event)
    activeStroke.current = [pt]
    redrawPad([...strokes, activeStroke.current], color, strokeWidth)
    setError('')
  }

  function onPadMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!activeStroke.current) return
    const pt = padPoint(event)
    activeStroke.current.push(pt)
    redrawPad([...strokes, activeStroke.current], color, strokeWidth)
  }

  function onPadUp() {
    if (!activeStroke.current) return
    const finished = activeStroke.current
    activeStroke.current = null
    setStrokes(prev => [...prev, finished])
  }

  async function handleUploadFile(file: File | undefined) {
    if (!file) return
    setError('')
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Choose a PNG, JPEG, or WebP image.')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Choose an image smaller than 10 MiB.')
      return
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read image.'))
        reader.onerror = () => reject(new Error('Could not read image.'))
        reader.readAsDataURL(file)
      })
      const img = await loadImageCached(dataUrl)
      setUploadRaw({ dataUrl, img })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open that image.')
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDraggingFile(false)
    void handleUploadFile(event.dataTransfer.files?.[0])
  }

  function applySignature() {
    setError('')
    try {
      if (tab === 'draw') {
        if (!padRef.current || !strokes.length) throw new Error('Draw your signature first.')
        redrawPad(strokes, color, strokeWidth)
        const { dataUrl, ratio } = cropCanvasInk(padRef.current, 14)
        onSave({ dataUrl, ratio, kind: 'draw', label: purposeLabel })
      } else if (tab === 'type') {
        const { dataUrl, ratio } = renderTypedSignature(typedText, styleId, color)
        onSave({ dataUrl, ratio, kind: 'type', label: typedText.trim() })
      } else {
        if (!uploadPreview) throw new Error('Choose an image first.')
        onSave({ dataUrl: uploadPreview.dataUrl, ratio: uploadPreview.ratio, kind: 'upload', label: purposeLabel })
      }
      onOpenChange(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the signature.')
    }
  }

  const purposeLabel = purpose === 'initials' ? 'Initials' : purpose === 'stamp' ? 'Stamp' : 'Signature'
  const title = purpose === 'initials' ? 'Create your initials' : purpose === 'stamp' ? 'Add a stamp or seal' : 'Create your signature'

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="jk-sig-overlay" />
        <Dialog.Content className="jk-sig-dialog">
          <header className="jk-sig-header">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description>
                {purpose === 'stamp'
                  ? 'Upload a transparent PNG or a photo of a stamp. Processed locally in your browser.'
                  : 'Draw, type, or upload an image. Once created, click any PDF page to place and resize it.'}
              </Dialog.Description>
            </div>
            <Dialog.Close type="button" className="jk-sig-close" aria-label="Close">
              <X size={18} />
            </Dialog.Close>
          </header>

          <div className="jk-sig-tabs" role="tablist" aria-label={`${purposeLabel} method`}>
            {purpose !== 'stamp' && (
              <>
                <button type="button" role="tab" aria-selected={tab === 'draw'} onClick={() => { setTab('draw'); setError('') }}>
                  <PenLine size={15} /> Draw
                </button>
                <button type="button" role="tab" aria-selected={tab === 'type'} onClick={() => { setTab('type'); setError('') }}>
                  <Type size={15} /> Type
                </button>
              </>
            )}
            <button type="button" role="tab" aria-selected={tab === 'upload'} onClick={() => { setTab('upload'); setError('') }}>
              <Upload size={15} /> Upload image
            </button>
          </div>

          <div className="jk-sig-body">
            {tab === 'draw' && (
              <div className="jk-sig-pane">
                <div className="jk-sig-pad-wrap">
                  <canvas
                    ref={padRef}
                    width={PAD_WIDTH}
                    height={PAD_HEIGHT}
                    className="jk-sig-pad"
                    aria-label={`${purposeLabel} drawing pad`}
                    onPointerDown={onPadDown}
                    onPointerMove={onPadMove}
                    onPointerUp={onPadUp}
                    onPointerCancel={onPadUp}
                  />
                  <span className="jk-sig-baseline" aria-hidden="true" />
                  {!strokes.length && <span className="jk-sig-pad-hint" aria-hidden="true">Draw your {purpose === 'initials' ? 'initials' : 'signature'} here</span>}
                </div>
                <div className="jk-sig-controls">
                  <div className="jk-sig-swatches" role="group" aria-label="Ink color">
                    <span>Ink</span>
                    {INK_SWATCHES.map(swatch => (
                      <button
                        key={swatch}
                        type="button"
                        className="jk-color-swatch"
                        style={{ backgroundColor: swatch }}
                        aria-label={`Color ${swatch}`}
                        aria-pressed={color.toLowerCase() === swatch.toLowerCase()}
                        onClick={() => setColor(swatch)}
                      />
                    ))}
                    <label className="jk-color-custom" aria-label="Custom ink color">
                      <input type="color" aria-label="Custom ink color" value={color} onChange={e => setColor(e.currentTarget.value)} />
                    </label>
                  </div>
                  <label className="jk-sig-slider">
                    <span>Thickness</span>
                    <input type="range" min={2} max={10} step={0.5} value={strokeWidth} onChange={e => setStrokeWidth(Number(e.currentTarget.value))} />
                  </label>
                  <div className="jk-sig-pad-actions">
                    <button type="button" disabled={!strokes.length} onClick={() => setStrokes(s => s.slice(0, -1))}>
                      <Undo2 size={14} /> Undo
                    </button>
                    <button type="button" disabled={!strokes.length} onClick={() => { setStrokes([]); setError('') }}>
                      <Eraser size={14} /> Clear
                    </button>
                  </div>
                </div>
              </div>
            )}

            {tab === 'type' && (
              <div className="jk-sig-pane">
                <label className="jk-sig-text-field">
                  {purpose === 'initials' ? 'Your initials' : 'Your full name'}
                  <input
                    type="text"
                    value={typedText}
                    maxLength={purpose === 'initials' ? 8 : 64}
                    placeholder={purpose === 'initials' ? 'e.g. JD' : 'e.g. Jordan Patel'}
                    autoFocus
                    onChange={e => { setTypedText(e.currentTarget.value); setError('') }}
                    onKeyDown={e => { if (e.key === 'Enter') applySignature() }}
                  />
                </label>
                <div className="jk-sig-style-grid" role="radiogroup" aria-label="Signature style">
                  {SIGNATURE_STYLES.map(style => (
                    <button
                      key={style.id}
                      type="button"
                      role="radio"
                      aria-checked={styleId === style.id}
                      className="jk-sig-style-card"
                      onClick={() => setStyleId(style.id)}
                    >
                      <span
                        className="jk-sig-style-sample"
                        style={{
                          fontFamily: style.fontCss,
                          fontStyle: style.italic ? 'italic' : 'normal',
                          fontWeight: style.weight ?? 400,
                          color,
                        }}
                      >
                        {typedText.trim() || (purpose === 'initials' ? 'JP' : 'Jordan Patel')}
                      </span>
                      <small>{style.label}</small>
                    </button>
                  ))}
                </div>
                <div className="jk-sig-swatches" role="group" aria-label="Ink color">
                  <span>Ink</span>
                  {INK_SWATCHES.map(swatch => (
                    <button
                      key={swatch}
                      type="button"
                      className="jk-color-swatch"
                      style={{ backgroundColor: swatch }}
                      aria-label={`Color ${swatch}`}
                      aria-pressed={color.toLowerCase() === swatch.toLowerCase()}
                      onClick={() => setColor(swatch)}
                    />
                  ))}
                  <label className="jk-color-custom" aria-label="Custom ink color">
                    <input type="color" aria-label="Custom ink color" value={color} onChange={e => setColor(e.currentTarget.value)} />
                  </label>
                </div>
              </div>
            )}

            {tab === 'upload' && (
              <div className="jk-sig-pane">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label={`Upload ${purposeLabel.toLowerCase()} image`}
                  className="jk-pdf-file-input"
                  onChange={e => { void handleUploadFile(e.currentTarget.files?.[0]); e.currentTarget.value = '' }}
                />
                <div
                  className={`jk-sig-drop${draggingFile ? ' is-over' : ''}`}
                  onDragOver={e => { e.preventDefault(); setDraggingFile(true) }}
                  onDragLeave={() => setDraggingFile(false)}
                  onDrop={onDrop}
                >
                  {uploadPreview ? (
                    <img src={uploadPreview.dataUrl} alt={`${purposeLabel} preview`} className="jk-sig-upload-preview" />
                  ) : (
                    <>
                      <Upload size={22} />
                      <p>Drop a PNG, JPEG, or WebP image here</p>
                    </>
                  )}
                  <button type="button" onClick={() => fileInputRef.current?.click()}>
                    {uploadPreview ? 'Replace image' : 'Choose image'}
                  </button>
                </div>
                {uploadRaw && (
                  <div className="jk-sig-controls">
                    <label className="jk-sig-check">
                      <input type="checkbox" checked={removeBg} onChange={e => setRemoveBg(e.currentTarget.checked)} />
                      Remove white paper background
                    </label>
                    {removeBg && (
                      <label className="jk-sig-slider">
                        <span>Sensitivity</span>
                        <input type="range" min={130} max={250} value={threshold} onChange={e => setThreshold(Number(e.currentTarget.value))} />
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}

            {error && <p className="jk-pdf-error" role="alert">{error}</p>}
          </div>

          <footer className="jk-sig-footer">
            <button type="button" className="subtle" onClick={() => onOpenChange(false)}>Cancel</button>
            <button type="button" className="jk-pdf-export" onClick={applySignature}>
              Use {purposeLabel.toLowerCase()}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
