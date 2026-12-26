import { TextField } from '../../components/text-workspace/TextField'
import DocumentPreview from '../../components/text-workspace/DocumentPreview'
import '../utility-workbench.css'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Shuffle } from 'lucide-react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { decodeText } from '../data/data-core'
import { diffText } from '../text-batch/text-core'
import { formatSocialCaption } from '../studio-extras/extras-core'
import DesignTools from './DesignTools'
import { errorText, Grid, OutputActions, Problem } from './shared'
import SocialImage from './SocialImage'
import SvgTools from './SvgTools'
import {
  collapseSpaces, duplicateWords, extractMarkdownLinks, extractNumbers, extractPhones, FANCY_STYLES, generateMarkdownToc, graphemes,
  removeEmptyLines, repeatedPhrases, shuffleLines, SOCIAL_PRESETS, sortLines, straightenQuotes, textStats, transformFancyText, trimLines, uniqueLines, type SortOrder,
} from './tds-core'
import { htmlToMarkdown, stripHtml } from './tds-html'

const FANCY_TOOLS = new Set([
  'bold-text-generator', 'italic-text-generator', 'cursive-text-generator', 'bubble-text',
  'small-caps-text', 'strikethrough-text', 'upside-down-text', 'fancy-to-plain-text',
])
const DESIGN_TOOLS = new Set([
  'css-blob-generator', 'css-button-generator', 'css-noise-generator', 'dpi-calculator',
  'font-inspector', 'font-pairing', 'neo-brutalism-generator', 'spacing-calculator', 'text-shadow-generator', 'type-scale',
])
const COUNTERS = new Set(['character-counter', 'line-counter', 'sentence-counter', 'paragraph-counter', 'text-analyzer'])
const LIMIT = 1024 * 1024

const sampleHtml = '<h1>Paperclip</h1>\n<p>Local <strong>browser</strong> tools &amp; <a href="https://example.com">docs</a>.</p>\n<ul><li>Private</li><li>Fast</li></ul>'
const samples: Record<string, string> = {
  'html-to-markdown': sampleHtml, 'strip-html-tags': sampleHtml,
  'extract-numbers': 'Order #4281 total $1,199.50, change -3.5. Call 800-555-0123.',
  'extract-phone-numbers': 'Order #4281 total $199.50. Call +1-415-555-0199, +44 20 7946 0958 or 800-555-0123.',
  'smart-quotes': '“Paperclip” — it’s fast & local…',
  'fancy-to-plain-text': '𝐏𝐚𝐩𝐞𝐫𝐜𝐥𝐢𝐩 𝓇𝓊𝓃𝓈 Ⓛⓞⓒⓐⓛⓛⓨ, déjà vu included.',
  'sort-lines': 'Page 10\nPage 2\nappendix\nCover', 'shuffle-lines': 'Ada\nGrace\nKatherine\nMargaret\nRadia',
  'remove-duplicate-lines': 'apple\nbanana\nApple\napple\ncherry', 'remove-empty-lines': 'First\n\nSecond\n   \nThird',
  'remove-extra-spaces': 'Too   many    spaces  \n\tand a tab.', 'trim-whitespace': '   padded line\n\tindented line   ',
  'markdown-formatter': '#   Paperclip\n* First item\n* Second   item\n\n\n\nName | Qty\n--|--\nClips | 12',
  'repeated-phrase-finder': 'The tools run in your browser. All tools run in your browser, so files stay on this device. Files stay on this device by design.',
}
const plainSample = 'Paperclip runs locally in your browser.\nPaperclip runs locally in your browser.\nFast, private, zero uploads.'
const markdownSample = '# Paperclip\n\n## Features\n\nVisit [Paperclip](https://example.com) for local tools.\n\n### Privacy\n\nZero uploads.'

export default function TextDesignSocialSuiteTool({ toolId, files }: { toolId: string; files?: File[] }) {
  if (SOCIAL_PRESETS[toolId]) return <SocialImage toolId={toolId} files={files} />
  if (toolId.startsWith('svg-')) return <SvgTools toolId={toolId} files={files} />
  if (DESIGN_TOOLS.has(toolId)) return <DesignTools toolId={toolId} files={files} />
  return <TextTool toolId={toolId} files={files} />
}

type TextResult = { out?: string; summary?: string; empty?: string; error?: string }
function TextTool({ toolId, files }: { toolId: string; files?: File[] }) {
  const markdown = toolId.startsWith('markdown-')
  const html = toolId === 'html-to-markdown' || toolId === 'strip-html-tags'
  const [text, setText] = useState(samples[toolId] ?? (markdown ? markdownSample : plainSample))
  const [textB, setTextB] = useState('# Paperclip\n\n## Features\n\nZero uploads.')
  const [fileError, setFileError] = useState('')
  const [order, setOrder] = useState<SortOrder>('az')
  const [caseOption, setCaseOption] = useState(false)
  const [seed, setSeed] = useState(0)
  const [formatted, setFormatted] = useState<TextResult & { source?: string }>({})

  async function open(file: File) {
    try {
      if (file.size > LIMIT) throw new Error('Choose a text file no larger than 1 MiB.')
      setText(decodeText(await file.arrayBuffer())); setFileError('')
    } catch (reason) { setFileError(errorText(reason, 'Could not read this file.')) }
  }
  const incoming = files?.[0]
  useEffect(() => { if (incoming) void open(incoming) }, [incoming])

  // Prettier is large, so it loads only for this tool.
  useEffect(() => {
    if (toolId !== 'markdown-formatter') return
    let active = true
    const timer = window.setTimeout(() => void (async () => {
      try {
        const [prettier, plugin] = await Promise.all([import('prettier/standalone'), import('prettier/plugins/markdown')])
        const out = await prettier.format(text, { parser: 'markdown', plugins: [plugin.default ?? plugin], embeddedLanguageFormatting: 'off' })
        if (active) setFormatted({ out, source: text })
      } catch (reason) { if (active) setFormatted({ error: errorText(reason, 'The formatter could not load. Reload the page and try again.'), source: text }) }
    })(), 200)
    return () => { active = false; window.clearTimeout(timer) }
  }, [text, toolId])

  const result = useMemo((): TextResult => {
    const found = (items: string[], empty: string): TextResult => items.length ? { out: items.join('\n'), summary: `${items.length.toLocaleString()} found` } : { empty }
    const ranked = (items: [string, number][], empty: string) => found(items.slice(0, 2000).map(([value, count]) => `${value}: ${count}×`), empty)
    const removed = (out: string, before = text): TextResult => ({ out, summary: `${(before.split(/\r\n|\r|\n/).length - (out ? out.split('\n').length : 0)).toLocaleString()} lines removed` })
    if (!text && toolId !== 'markdown-diff') return {}
    try {
      switch (toolId) {
        case 'duplicate-word-finder': return ranked(duplicateWords(text), 'No word appears more than once.')
        case 'repeated-phrase-finder': return ranked(repeatedPhrases(text), 'No phrase of two or more words is repeated.')
        case 'extract-numbers': return found(extractNumbers(text), 'No numbers found.')
        case 'extract-phone-numbers': return found(extractPhones(text), 'No phone numbers found.')
        case 'html-to-markdown': return { out: htmlToMarkdown(text), empty: 'This HTML has no visible content.' }
        case 'strip-html-tags': return { out: stripHtml(text), empty: 'This HTML has no visible text.' }
        case 'markdown-toc': return { out: generateMarkdownToc(text), empty: 'No Markdown headings found.' }
        case 'markdown-link-extractor': return found(extractMarkdownLinks(text), 'No Markdown links found.')
        case 'markdown-to-html': return { out: DOMPurify.sanitize(marked.parse(text, { async: false })) }
        case 'markdown-diff': { const { output, summary } = diffText(text, textB); return { out: output, summary } }
        case 'remove-duplicate-lines': return removed(uniqueLines(text, caseOption))
        case 'remove-empty-lines': return removed(removeEmptyLines(text))
        case 'remove-extra-spaces': return { out: collapseSpaces(text) }
        case 'trim-whitespace': return { out: trimLines(text) }
        case 'sort-lines': return { out: sortLines(text, order, caseOption) }
        case 'shuffle-lines': return { out: shuffleLines(text) }
        case 'smart-quotes': return { out: straightenQuotes(text) }
        case 'line-break-formatter': return { out: formatSocialCaption(text), summary: `${graphemes(text).length.toLocaleString()} characters` }
        default: return FANCY_TOOLS.has(toolId) ? { out: transformFancyText(text, toolId) } : {}
      }
    } catch (reason) { return { error: errorText(reason, 'This text could not be processed.') } }
    // Changing the seed draws a new shuffle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolId, text, textB, order, caseOption, seed])

  const input = <>
    <label className="field">Open text file (optional)<input type="file" accept={html ? '.html,.htm,.txt,text/html' : '.txt,.md,.markdown,.csv,.log,text/plain,text/markdown'} onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (file) void open(file)
    }} /></label>
    <TextField label={toolId === 'markdown-diff' ? 'Original Markdown' : html ? 'HTML input' : markdown ? 'Markdown input' : 'Input text'} format={html ? 'html' : markdown ? 'markdown' : 'prose'} rows={6} value={text} onValueChange={value => { setText(value); setFileError('') }} />
    <Problem>{fileError}</Problem>
  </>
  const stats = useMemo(() => COUNTERS.has(toolId) ? textStats(text) : null, [toolId, text])
  if (stats) {
    const cards: [string, string | number][] = toolId === 'character-counter' ? [['Characters', stats.characters], ['Without spaces', stats.withoutSpaces], ['Words', stats.words], ['UTF-8 bytes', stats.bytes], ['Lines', stats.lines]]
      : toolId === 'line-counter' ? [['Lines', stats.lines], ['Lines with text', stats.filledLines], ['Empty lines', stats.lines - stats.filledLines], ['Words', stats.words], ['Characters', stats.characters]]
        : toolId === 'sentence-counter' ? [['Sentences', stats.sentences], ['Words', stats.words], ['Words per sentence', stats.sentences ? (stats.words / stats.sentences).toFixed(1) : 0], ['Paragraphs', stats.paragraphs]]
          : toolId === 'paragraph-counter' ? [['Paragraphs', stats.paragraphs], ['Sentences', stats.sentences], ['Words', stats.words], ['Lines', stats.lines]]
            : [['Characters', stats.characters], ['Without spaces', stats.withoutSpaces], ['Words', stats.words], ['Unique words', stats.uniqueWords], ['Average word length', stats.averageWordLength],
              ['Sentences', stats.sentences], ['Paragraphs', stats.paragraphs], ['Lines', stats.lines], ['Reading time', stats.readLabel]]
    return <div className="form-stack">
      {input}
      <div className="utility-stats" role="status">{cards.map(([label, value]) => <div key={label}><span>{label}</span><strong>{typeof value === 'number' ? value.toLocaleString() : value}</strong></div>)}</div>
      {toolId === 'text-analyzer' && duplicateWords(text).length > 0 && <p className="muted">Most used: {duplicateWords(text).slice(0, 8).map(([word, count]) => `${word} (${count})`).join(', ')}</p>}
      {(toolId === 'character-counter' || toolId === 'text-analyzer') && <p className="muted">An emoji or accented letter counts as one character, however it is encoded.</p>}
      {toolId === 'paragraph-counter' && <p className="muted">Paragraphs are separated by at least one blank line.</p>}
    </div>
  }
  if (toolId === 'fancy-text-generator') return <div className="form-stack">
    {input}
    {text && FANCY_STYLES.map(([style, label]) => <div key={style}>
      <TextField label={label} format="prose" readOnly rows={2} style={{ minHeight: '3.5rem' }} value={transformFancyText(text, style)} />
      <OutputActions value={transformFancyText(text, style)} />
    </div>)}
    <p className="muted">These are look-alike Unicode symbols. Screen readers may skip or misread them, so avoid them for important text.</p>
  </div>
  if (toolId === 'markdown-preview') return <div className="form-stack">{input}<DocumentPreview label="Markdown preview" format="markdown" value={text} /></div>

  let options: ReactNode = null
  if (toolId === 'markdown-diff') options = <TextField label="Changed Markdown" format="markdown" rows={6} value={textB} onValueChange={setTextB} />
  else if (toolId === 'sort-lines') options = <Grid>
    <label className="field">Order<select value={order} onChange={e => setOrder(e.target.value as SortOrder)}><option value="az">A to Z (numbers in order)</option><option value="za">Z to A</option><option value="short">Shortest first</option><option value="long">Longest first</option></select></label>
    <label><input type="checkbox" checked={caseOption} onChange={e => setCaseOption(e.target.checked)} /> Separate upper and lower case</label>
  </Grid>
  else if (toolId === 'remove-duplicate-lines') options = <label><input type="checkbox" checked={caseOption} onChange={e => setCaseOption(e.target.checked)} /> Ignore case and surrounding spaces</label>
  else if (toolId === 'shuffle-lines') options = <div className="button-row"><button type="button" className="button" onClick={() => setSeed(value => value + 1)}><Shuffle size={15} aria-hidden /> Shuffle again</button></div>

  const formatter = toolId === 'markdown-formatter'
  const { out = '', summary, empty, error }: TextResult = formatter ? (formatted.source === text ? formatted : { empty: 'Formatting…' }) : result
  const outputFormat = toolId === 'html-to-markdown' || toolId === 'markdown-toc' || formatter ? 'markdown' : toolId === 'markdown-to-html' ? 'html' : toolId === 'markdown-diff' ? 'text' : 'prose'
  return (
    <div className="form-stack">
      {input}
      {options}
      <Problem>{error}</Problem>
      {!error && (out ? <>
        <TextField label={toolId === 'markdown-to-html' ? 'HTML output' : 'Output'} format={outputFormat} readOnly rows={6} value={out} />
        {summary && <p className="muted" role="status">{summary}</p>}
        <OutputActions value={out} filename={`${toolId}.${outputFormat === 'markdown' ? 'md' : outputFormat === 'html' ? 'html' : 'txt'}`} />
      </> : <p className="muted" role="status">{(text && empty) || (text ? 'Nothing left after this step.' : 'Add some text to begin.')}</p>)}
      {FANCY_TOOLS.has(toolId) && toolId !== 'fancy-to-plain-text' && <p className="muted">These are look-alike Unicode symbols. Screen readers may skip or misread them, so avoid them for important text.</p>}
      {toolId === 'line-break-formatter' && <p className="muted">Blank lines are filled with an invisible character (U+2800) so apps that collapse them keep the spacing.</p>}
    </div>
  )
}
