import {
  Image, FileText, Braces, Code, PenLine, Palette, Files, Calculator, BriefcaseBusiness, Shield,
  AudioLines, Share2, GraduationCap, type LucideIcon,
} from 'lucide-react'
import tools from './tools.json'
import { makeIndex, rank } from './discovery'
import { createToolRoutes } from './tool-routes'

const catalog = tools.filter(t => !t.id.startsWith('_'))
const icons: Record<string, LucideIcon> = {
  Images: Image,
  PDF: FileText,
  Data: Braces,
  Developer: Code,
  Text: PenLine,
  Design: Palette,
  Career: GraduationCap,
  Files,
  Utilities: Calculator,
  Business: BriefcaseBusiness,
  Social: Share2,
  Security: Shield,
  Media: AudioLines,
}
const categoryDescriptions: Record<string, string> = {
  Images: 'Edit, convert, optimize and transform images locally.',
  PDF: 'Work with PDFs privately. Merge, split, organize, sign and convert.',
  Data: 'Explore, clean, chart and convert CSV and JSON.',
  Developer: 'Formatters, encoders, decoders, generators and references.',
  Text: 'Write, clean, count and transform text.',
  Design: 'Color, gradients, CSS, SVG and typography.',
  Career: 'Build clean, ATS-friendly resumes and career documents right in your browser.',
  Files: 'Inspect, archive, rename, compare and analyze files.',
  Utilities: 'Unit converters and everyday calculators.',
  Business: 'Invoices, receipts, quotes and the numbers behind a business.',
  Social: 'Post images, captions, hashtags and character limits for every platform.',
  Media: 'Inspect and trim audio, extract video frames, make GIFs.',
  Security: 'Generate passphrases, TOTP codes, HMACs, and redact sensitive PII.',
}
const inCategory = (tool: (typeof catalog)[number], category: string) =>
  tool.category === category || ('categories' in tool && Array.isArray(tool.categories) && tool.categories.includes(category))
const categories = Object.keys(icons).filter(c => catalog.some(t => inCategory(t, c)))
const toolsByCategory = new Map(categories.map(category => [category, catalog.filter(tool => inCategory(tool, category))]))
const slug = (s: string) => s.toLowerCase()
const index = makeIndex(catalog)
const lookup = new Map(catalog.map(t => [t.id, t] as const))

const matching = (q: string, category?: string) => rank(index, q, category)
type Tool = (typeof catalog)[number]
const toolRoutes = createToolRoutes(catalog)
const toolForRoute = toolRoutes.find
const toolPath = toolRoutes.path

const FORMAT_GROUP_LABELS: Record<string, string> = {
  pdf: 'PDF',
  png: 'Image', jpg: 'Image', jpeg: 'Image', webp: 'Image', gif: 'Image', svg: 'Image',
  csv: 'CSV', tsv: 'CSV',
  json: 'JSON', yaml: 'YAML',
  txt: 'Text', md: 'Markdown', markdown: 'Markdown', html: 'HTML', htm: 'HTML', css: 'CSS', js: 'JavaScript',
  zip: 'ZIP archive',
  wav: 'Audio', mp3: 'Audio',
}

function toolFormatGroups(tool: Tool): string[] {
  const groups = new Set<string>()
  for (const fmt of tool.formats) {
    if (fmt === '*') continue
    const label = FORMAT_GROUP_LABELS[fmt.toLowerCase()]
    if (label) groups.add(label)
  }
  return [...groups]
}

/** One line for lists and banners, so no closing full stop. */
const cardDesc = (tool: Tool) => tool.desc.replace(/\.$/, '')

const byIds = (ids: readonly string[]) => ids.flatMap(id => lookup.get(id) ?? [])

export {
  catalog, icons, categoryDescriptions, inCategory, categories, toolsByCategory, slug, lookup,
  matching, toolForRoute, toolPath, toolFormatGroups, cardDesc, byIds, type Tool,
}
