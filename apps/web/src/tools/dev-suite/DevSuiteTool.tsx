import { TextField } from '../../components/text-workspace/TextField'
import type { TextFormat } from '../../components/text-workspace/documents'
import '../utility-workbench.css'
import { useEffect, useState } from 'react'
import YAML from 'yaml'
import {
  cleanUtmUrl, convertCase, decodeBase32Text, decodeUrl, describeIpv4, describeIpv6, describeTimestamp, describeUrl, encodeBase32,
  GIT_COMMANDS, HTTP_HEADERS, parseGitHubUrl, REGEX_PATTERNS,
} from './dev-suite-core'
import { calcCidr, compareSemver, decodeHtmlEntities, HTTP_STATUSES, parseSemver } from '../dev-files-batch/dev-files-core'
import { decodeBase64Text, decodeBinary, decodeCodePoints, decodeOctal, encodeBinary, encodeCodePoints, encodeOctal } from './encodings'
import { compactCode, minifyCode } from './minify'
import { convertCurlToFetch } from './curl-converter'
import type { SqlEscapes } from './sql'
import { xmlError } from './xml'
import { attempt, CopyButton, Output } from './ui'
import {
  BrowserInfo, CidrTool, CronHelper, DiffTool, ExifTool, GitTool, HttpCodeTool, JsPlayground, JwtInspector, JwtSigner, KeyboardTester,
  KeyPairTool, MarkupPlayground, MockJsonTool, RandomTool, RegexTool, SizeTool, SqlValuesTool,
} from './DevSuitePanels'

const CASE_TOOLS = new Set([
  'camel-case', 'pascal-case', 'snake-case', 'kebab-case', 'constant-case',
  'dot-case', 'path-case', 'title-case', 'sentence-case', 'uppercase', 'lowercase',
])

const MAX_FILE = 5 * 1024 * 1024
const json = (value: unknown) => JSON.stringify(value, null, 2)

type Transform = {
  sample: string
  run: (input: string) => string
  label?: string
  format?: TextFormat
  output?: TextFormat
  file?: string
  note?: string
  /** The opposite direction, for two-way encoders. */
  reverse?: { sample: string; run: (input: string) => string }
}

function formatYaml(source: string): string {
  // Working on the document tree keeps comments, anchors, several documents and long integers.
  const documents = YAML.parseAllDocuments(source, { intAsBigInt: true })
  if ('empty' in documents) return source.trim()
  const problem = documents.flatMap(doc => doc.errors)[0]
  if (problem) throw new Error(problem.message)
  return documents.map(doc => doc.toString({ lineWidth: 0 })).join('')
}

const TRANSFORMS: Record<string, Transform> = {
  'base32-encoder': { sample: 'Hello, Paperclip', run: encodeBase32, reverse: { sample: 'JBSWY3DPFQQFAYLQMVZGG3DJOA======', run: decodeBase32Text } },
  'binary-converter': { sample: 'Hello', run: encodeBinary, reverse: { sample: '01001000 01101001', run: decodeBinary } },
  'octal-converter': { sample: 'Hello', run: encodeOctal, reverse: { sample: '110 151', run: decodeOctal } },
  'code-point-converter': { sample: 'Clip 📎', run: encodeCodePoints, reverse: { sample: 'U+0048 U+0069 U+1F4CE', run: decodeCodePoints } },
  'base64-decode': { sample: 'SGVsbG8gUGFwZXJjbGlwIQ==', run: decodeBase64Text, note: 'Accepts standard and URL-safe Base64. The result is read as UTF-8 text.' },
  'url-decoder': { sample: 'https%3A%2F%2Fexample.com%2Fhello%20world', run: input => decodeUrl(input) },
  'html-decode': { sample: '&lt;div&gt;Hello &amp;amp; welcome&lt;/div&gt;', run: decodeHtmlEntities, output: 'html', note: 'Decodes one layer. The result is shown as text and never rendered.' },
  'utm-cleaner': { sample: 'https://example.com/blog?utm_source=x&utm_medium=social&id=42#top', run: cleanUtmUrl, label: 'URL' },
  'url-parser': { sample: 'https://example.com:8443/blog?tag=a&tag=b&id=42#top', run: describeUrl, label: 'URL', output: 'json' },
  'github-url-parser': { sample: 'https://github.com/facebook/react/blob/main/packages/react/index.js#L1-L9', run: input => json(parseGitHubUrl(input)), label: 'GitHub URL', output: 'json', note: 'A branch name containing “/” cannot be told apart from a path, so only its first part is read as the ref.' },
  'ip-converter': { sample: '192.168.1.1', run: describeIpv4, label: 'IPv4 address, or its decimal, 0x hexadecimal or 0b binary number' },
  'ipv6-calculator': { sample: '2001:db8::1/64', run: input => describeIpv6(input).map(([name, value]) => `${name}: ${value}`).join('\n'), label: 'IPv6 address, with an optional prefix' },
  'subnet-calculator': {
    sample: '10.0.0.0/24', label: 'IPv4 network', note: 'Without a prefix, /24 is assumed.',
    run: input => {
      const net = calcCidr(input.includes('/') ? input : `${input.trim()}/24`)
      return `Network: ${net.network}\nBroadcast: ${net.broadcast}\nSubnet mask: ${net.mask}\nWildcard mask: ${net.wildcard}\nFirst host: ${net.firstHost}\nLast host: ${net.lastHost}\nUsable hosts: ${net.usable.toLocaleString('en-US')}`
    },
  },
  'semver-calculator': {
    sample: '1.4.2', label: 'Version',
    run: input => { const next = compareSemver(input, '0.0.0'); return `Next patch: ${next.nextPatch}\nNext minor: ${next.nextMinor}\nNext major: ${next.nextMajor}` },
  },
  'semver-parser': {
    sample: '2.0.0-rc.1+build.5', label: 'Version',
    run: input => { const v = parseSemver(input); return `Major: ${v.major}\nMinor: ${v.minor}\nPatch: ${v.patch}\nPrerelease: ${v.prerelease || 'none'}\nBuild metadata: ${v.build || 'none'}\nStable release: ${v.prerelease || v.major === 0n ? 'no' : 'yes'}` },
  },
  'regex-escape': { sample: 'Price: $5.00 (USD)?', run: input => input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), label: 'Text to match literally' },
  'yaml-formatter': { sample: 'app:   Paperclip # comments stay\nlocal: true\ntools:\n    - pdf\n    - images', run: formatYaml, label: 'YAML', file: 'formatted.yaml' },
  'xml-validator': {
    sample: '<root><item id="1">Valid XML</item></root>', format: 'xml', label: 'XML',
    run: input => { const problem = xmlError(input); if (problem) throw new Error(problem); return 'Valid XML document (well-formed). Schemas and DTD rules are not checked.' },
  },
  'unix-timestamp': { sample: '', run: describeTimestamp, label: 'Unix timestamp or date', note: 'Seconds, milliseconds, microseconds and nanoseconds are told apart by size.' },
  'curl-converter': {
    sample: `curl -X POST 'https://example.com/api' -H 'Content-Type: application/json' -d '{"name":"Ada"}'`, run: convertCurlToFetch, label: 'cURL command', output: 'javascript',
    note: 'Converts supported commands to browser fetch. Unsupported options are reported.',
  },
}

function TransformTool({ toolId, spec, incoming }: { toolId: string; spec: Transform; incoming?: string }) {
  const [reversed, setReversed] = useState(false)
  const [input, setInput] = useState(() => toolId === 'unix-timestamp' ? String(Math.floor(Date.now() / 1000)) : spec.sample)
  useEffect(() => { if (incoming !== undefined) setInput(incoming) }, [incoming])
  const direction = reversed && spec.reverse ? spec.reverse : spec
  const { value, error } = input.trim() ? attempt(() => direction.run(input)) : { value: '', error: '' }
  function swap(next: boolean) {
    setReversed(next)
    // Carry the result over so the same text can be converted back.
    setInput(value || (next ? spec.reverse!.sample : spec.sample))
  }
  return <div className="form-stack">
    {spec.reverse && <label className="field">Direction<select value={reversed ? 'decode' : 'encode'} onChange={e => swap(e.target.value === 'decode')}><option value="encode">Encode text</option><option value="decode">Decode to text</option></select></label>}
    <TextField label={spec.label ?? 'Input'} format={spec.format ?? 'text'} rows={4} value={input} onValueChange={setInput} />
    {toolId === 'unix-timestamp' && <div className="button-row"><button type="button" className="button" onClick={() => setInput(String(Math.floor(Date.now() / 1000)))}>Use current time</button></div>}
    {spec.note && <p className="muted">{spec.note}</p>}
    <Output format={spec.output ?? 'text'} rows={toolId === 'xml-validator' ? 2 : 7} value={value} error={error} fileName={spec.file} />
  </div>
}

function CaseTool({ toolId }: { toolId: string }) {
  const [input, setInput] = useState(toolId === 'title-case' || toolId === 'sentence-case' ? 'hello from paperclip. it runs in your browser.' : 'hello_world_from_paperclip')
  return <div className="form-stack">
    <TextField label="Input text" format="prose" rows={3} value={input} onValueChange={setInput} />
    <Output label={`Converted (${toolId})`} format="prose" rows={3} value={convertCase(input, toolId)} />
  </div>
}

function MinifierTool({ language, incoming }: { language: 'css' | 'html' | 'sql'; incoming?: string }) {
  const [input, setInput] = useState(language === 'css' ? '/* Card */\n.card {\n  border: 2px solid #2b2a27;\n  padding: 16px;\n}'
    : language === 'html' ? '<!-- Box -->\n<div class="box">\n  <h1>Hello</h1>\n  <p>Local tool</p>\n</div>' : "-- Active users\nSELECT id, name\nFROM users\nWHERE active = 1;")
  const [keep, setKeep] = useState(false)
  const [escapes, setEscapes] = useState<SqlEscapes>('auto')
  useEffect(() => { if (incoming !== undefined) setInput(incoming) }, [incoming])
  const { value, error } = attempt(() => keep ? minifyCode(input, language) : compactCode(input, language, escapes))
  const size = (text: string) => new TextEncoder().encode(text).length
  const before = size(input), after = size(value ?? '')
  return <div className="form-stack">
    <TextField label="Input" format={language === 'sql' ? 'text' : language} rows={6} value={input} onValueChange={setInput} />
    <label><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /> Keep comments and only shorten runs of spaces</label>
    {language === 'sql' && !keep && <label className="field">Backslashes in strings<select value={escapes} onChange={e => setEscapes(e.target.value as SqlEscapes)}><option value="auto">Ask when it matters</option><option value="standard">Ordinary characters (standard SQL)</option><option value="backslash">Escapes (MySQL, E&apos;…&apos; strings)</option></select></label>}
    {language === 'html' && !keep && <p className="muted">Text inside pre, textarea, script and style is left alone. If your CSS sets white-space: pre on other elements, keep the comments option on.</p>}
    <Output format={language === 'sql' ? 'text' : language} value={value} error={error} fileName={`minified.${language}`} />
    {!error && before > 0 && <p className="muted" role="status">{before.toLocaleString()} → {after.toLocaleString()} bytes ({Math.round((1 - after / before) * 100)}% smaller)</p>}
  </div>
}

function ReferenceTool({ toolId }: { toolId: string }) {
  const [filter, setFilter] = useState('')
  const items: [string, string, string?][] = toolId === 'regex-library' ? REGEX_PATTERNS.map(([name, pattern, about]) => [name, about, pattern])
    : toolId === 'git-commands' ? GIT_COMMANDS.map(([command, about]) => [command, about, command]) : toolId === 'http-headers-reference' ? HTTP_HEADERS : HTTP_STATUSES.map(([code, name, about]) => [`${code} ${name}`, about])
  const q = filter.trim().toLowerCase()
  const shown = items.filter(item => !q || item.some(text => text?.toLowerCase().includes(q)))
  return <div className="form-stack">
    <label className="field">Filter reference<input type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Type to filter…" /></label>
    {shown.length ? <div className="utility-stats" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))' }}>
      {shown.map(([name, about, code]) => <div key={name} style={{ alignContent: 'start' }}>
        <strong style={{ fontSize: '.88rem', overflowWrap: 'anywhere' }}>{name}</strong><span>{about}</span>
        {code && <>{code !== name && <code style={{ fontFamily: 'var(--mono)', fontSize: '.76rem', overflowWrap: 'anywhere' }}>{code}</code>}<CopyButton value={code} label="Copy" /></>}
      </div>)}
    </div> : <p role="status">Nothing matches “{filter.trim()}”.</p>}
  </div>
}

export default function DevSuiteTool({ toolId, files }: { toolId: string; files?: File[] }) {
  const file = files?.[0]
  const [text, setText] = useState<string>()
  const [fileError, setFileError] = useState('')
  const image = toolId === 'exif-viewer' || toolId === 'exif-remover'
  useEffect(() => {
    if (!file || image) return
    let current = true
    setFileError('')
    if (file.size > MAX_FILE) { setFileError('Choose a text file no larger than 5 MB.'); return }
    file.arrayBuffer().then(buffer => new TextDecoder('utf-8', { fatal: true }).decode(buffer))
      .then(value => { if (current) setText(value) }, () => { if (current) setFileError('This file is not UTF-8 text.') })
    return () => { current = false }
  }, [file, image])
  return <>
    {fileError && <p className="intake-error" role="alert">{fileError}</p>}
    {renderTool(toolId, text, file)}
  </>
}

function renderTool(toolId: string, text?: string, file?: File) {
  if (CASE_TOOLS.has(toolId)) return <CaseTool toolId={toolId} />
  if (Object.hasOwn(TRANSFORMS, toolId)) return <TransformTool toolId={toolId} spec={TRANSFORMS[toolId]} incoming={text} />
  switch (toolId) {
    case 'keyboard-tester': return <KeyboardTester />
    case 'browser-info': return <BrowserInfo inspectAgent={false} />
    case 'user-agent': return <BrowserInfo inspectAgent />
    case 'key-pair-generator':
    case 'rsa-key-generator': return <KeyPairTool ssh={false} />
    case 'ssh-key-generator': return <KeyPairTool ssh />
    case 'ip-range-to-cidr': return <CidrTool range />
    case 'cidr-splitter': return <CidrTool range={false} />
    case 'jwt-generator': return <JwtSigner />
    case 'jwt-inspect': return <JwtInspector />
    case 'exif-viewer': return <ExifTool remover={false} incoming={file} />
    case 'exif-remover': return <ExifTool remover incoming={file} />
    case 'nanoid-generator':
    case 'random-hex':
    case 'random-base64':
    case 'random-string': return <RandomTool toolId={toolId} />
    case 'regex-tester': return <RegexTool mode="test" />
    case 'regex-match-extractor': return <RegexTool mode="extract" />
    case 'regex-splitter': return <RegexTool mode="split" />
    case 'regex-library':
    case 'git-commands':
    case 'http-headers-reference':
    case 'http-status': return <ReferenceTool toolId={toolId} />
    case 'html-playground': return <MarkupPlayground withCss={false} initial={text} />
    case 'css-playground': return <MarkupPlayground withCss initial={text} />
    case 'javascript-playground': return <JsPlayground />
    case 'axios-generator':
    case 'fetch-generator':
    case 'curl-generator':
    case 'httpie-generator':
    case 'http-client': return <HttpCodeTool toolId={toolId} />
    case 'px-to-rem':
    case 'clamp-generator':
    case 'viewport-calculator':
    case 'grid-calculator':
    case 'golden-ratio': return <SizeTool toolId={toolId} />
    case 'conventional-commit':
    case 'git-branch-name':
    case 'gitignore-generator': return <GitTool toolId={toolId} />
    case 'diff-checker': return <DiffTool initial={text} />
    case 'mock-json': return <MockJsonTool />
    case 'sql-in-clause': return <SqlValuesTool insert={false} initial={text} />
    case 'sql-insert-generator': return <SqlValuesTool insert initial={text} />
    case 'cron-helper': return <CronHelper />
    case 'css-minifier': return <MinifierTool language="css" incoming={text} />
    case 'html-minifier': return <MinifierTool language="html" incoming={text} />
    case 'sql-minifier': return <MinifierTool language="sql" incoming={text} />
    default: return <p role="alert">This tool is not available.</p>
  }
}
