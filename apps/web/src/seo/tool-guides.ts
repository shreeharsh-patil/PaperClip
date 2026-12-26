export type ToolFaq = { question: string; answer: string }

export type ToolGuide = {
  summary: string
  steps: [string, string, string]
  fidelityNote: string
  faqs: ToolFaq[]
}

type ToolMeta = {
  id: string
  name: string
  category: string
  desc: string
  formats: string[]
}

const CUSTOM_GUIDES: Record<string, Partial<ToolGuide>> = {
  'pdf-compress': {
    summary: 'Recompresses PDF object streams locally to reduce file size for email, portals, and target limits such as 100 KB without uploading your document.',
    fidelityNote: 'Stream recompression preserves vector text and image quality. Heavily scanned PDFs with large embedded bitmaps may require lowering page resolution in PDF Studio or Image Compressor.',
    faqs: [
      { question: 'How can I compress a PDF closer to 100 KB?', answer: 'First run Compress PDF to strip redundant stream overhead. If the PDF consists of scanned images, export pages as images, resize/compress them, and rebuild with Images to PDF.' },
      { question: 'Are my PDF files uploaded to a server?', answer: 'No. Compression runs inside a local Web Worker on your device.' },
      { question: 'Does it work on password-protected PDFs?', answer: 'Unlock authorized PDFs first using Unlock PDF with your current password, then run Compress PDF.' },
    ],
  },
  'images-to-pdf': {
    summary: 'Combines JPG, PNG, and WebP images into a single multi-page PDF document directly in your browser without uploading files.',
    fidelityNote: 'Images keep their aspect ratio and are placed onto clean PDF pages in your chosen order.',
  },
  'resize-image': {
    summary: 'Resizes photos to exact pixel dimensions or target aspect ratios locally—useful for exam forms, passport uploads, and web thumbnails.',
    fidelityNote: 'Uses browser Canvas resampling; saves as PNG, JPEG or WebP.',
  },
  'cgpa-calculator': {
    summary: 'Calculates cumulative CGPA across semesters on 10.0 (Indian CBCS) or 4.0 grading scales and shows approximate percentage conversion.',
    fidelityNote: 'Standard 9.5× conversion is shown as a reference; always follow your university’s official transcript formula.',
  },
  'merge-pdf': {
    summary: 'Combines multiple PDF documents into one ordered PDF in your browser, without uploading them.',
    fidelityNote: 'Page contents and vector text remain intact across merged documents.',
  },
  'remove-metadata': {
    summary: 'Strips EXIF camera, GPS location, and software metadata from supported raster images locally before sharing.',
    fidelityNote: 'Re-encodes pixel data through a clean browser Canvas buffer so embedded EXIF/XMP blocks are not carried forward.',
  },
}

export function buildToolGuide(tool: ToolMeta): ToolGuide {
  const custom = CUSTOM_GUIDES[tool.id]
  const formatText = tool.formats.includes('*')
    ? 'any file'
    : tool.formats.length > 0
      ? tool.formats.map(f => f.toUpperCase()).join(', ')
      : 'direct text or numeric inputs'

  const summary = custom?.summary ?? `${tool.desc} It runs in your browser, so nothing you open here is uploaded.`
  const fidelityNote = custom?.fidelityNote ?? (tool.formats.length ? 'Your original file is never changed. Check the result before you delete it.' : 'Once the page has loaded, it keeps working without a connection.')
  const steps: [string, string, string] = custom?.steps ?? [
    tool.formats.length ? `Drop in or choose a file (${formatText}).` : 'Type or paste what you have.',
    'Change the settings until it looks right.',
    'Copy or save the result.',
  ]
  const faqs: ToolFaq[] = custom?.faqs ?? [
    {
      question: `Does ${tool.name} upload my files or data?`,
      answer: `No. ${tool.name} runs inside your browser tab, so what you open or type stays on your device.`,
    },
    {
      question: `What inputs are supported by ${tool.name}?`,
      answer: tool.formats.length
        ? `${tool.name} opens ${formatText}. Some formats depend on what your browser can read.`
        : 'Whatever you type or paste into it. It does not need a file.',
    },
    {
      question: `Is ${tool.name} free without creating an account?`,
      answer: `Yes. Every tool is free and needs no sign-up.`,
    },
  ]

  return { summary, steps, fidelityNote, faqs }
}

export const SEO_SHORTCUT_ROUTES: ReadonlyArray<{ from: string; to: string }> = [
  { from: '/pdf/compress', to: '/tools/pdf-compress' },
  { from: '/pdf/merge', to: '/tools/pdf-merge' },
  { from: '/pdf/split', to: '/tools/pdf-split' },
  { from: '/image/resize', to: '/tools/resize-image' },
  { from: '/image/remove-background', to: '/tools/remove-background' },
  { from: '/developer/json-formatter', to: '/tools/json-formatter' },
  { from: '/calculators/cgpa', to: '/tools/cgpa-calculator' },
  { from: '/documents/resume-builder', to: '/tools/resume-builder' },
]
