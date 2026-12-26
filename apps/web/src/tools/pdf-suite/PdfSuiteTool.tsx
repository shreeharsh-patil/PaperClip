import '../utility-workbench.css'
import { lazy } from 'react'

const PdfEditorTool = lazy(() => import('./PdfEditorTool'))
const PdfRedactTool = lazy(() => import('./PdfRedactTool'))
const PdfSecurityPanel = lazy(() => import('./PdfSecurityPanel'))
const PdfCreatePanel = lazy(() => import('./PdfCreatePanel'))
const PdfInspectPanel = lazy(() => import('./PdfInspectPanel'))
const PdfRenderPanel = lazy(() => import('./PdfRenderPanel'))
const PdfTransformPanel = lazy(() => import('./PdfTransformPanel'))

const PANELS = [
  [PdfEditorTool, ['pdf-editor', 'pdf-organizer', 'pdf-annotate', 'pdf-sign']],
  [PdfRedactTool, ['pdf-redact']],
  [PdfSecurityPanel, ['pdf-protect', 'pdf-unlock', 'pdf-change-password', 'pdf-restrict', 'pdf-compress']],
  [PdfCreatePanel, ['text-to-pdf', 'markdown-to-pdf', 'html-to-pdf', 'docx-to-pdf', 'pptx-to-pdf', 'excel-to-pdf']],
  [PdfInspectPanel, ['pdf-inspector', 'pdf-page-counter', 'pdf-page-dimensions', 'pdf-version', 'pdf-size-analyzer', 'pdf-structure', 'pdf-fonts', 'pdf-color-space', 'pdf-attachments', 'pdf-word-counter', 'pdf-compare']],
  [PdfRenderPanel, ['pdf-to-jpg', 'pdf-to-png', 'pdf-to-webp', 'pdf-screenshot', 'pdf-to-html', 'pdf-presentation', 'pdf-to-word', 'pdf-to-excel', 'pdf-to-powerpoint', 'pdf-ocr']],
] as const

export default function PdfSuiteTool({ toolId, files, onOutput }: { toolId: string; files?: File[]; onOutput?: (file: File) => void }) {
  const Panel = PANELS.find(([, ids]) => (ids as readonly string[]).includes(toolId))?.[0] ?? PdfTransformPanel
  return <Panel key={toolId} toolId={toolId} files={files} onOutput={onOutput} />
}
