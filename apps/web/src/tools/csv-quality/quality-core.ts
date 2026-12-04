import { detectDelimiter, parseCsv, serializeCsv, type Delimiter } from '../data/data-core'

export type Mode = 'profile' | 'missing' | 'duplicates'
export type QualityOptions = {
  mode: Mode
  header: boolean
  delimiter: Delimiter | 'auto'
  missing: 'empty' | 'whitespace' | 'markers'
  keep: 'first' | 'last'
  protect: boolean
}
export type QualityResult = {
  headings: string[]
  preview: string[][]
  rowCount: number
  columnCount: number
  matches: number
  groupCount?: number
  itemCount: number
  csv: string
}

const PREVIEW_LIMIT = 24
const PREVIEW_WIDTH = 18
const PREVIEW_TEXT = 160
const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const markers = new Set(['na', 'n/a', 'null', 'none', 'nan'])
const stat = (v: number) => String(Number(v.toPrecision(14)))
const shorten = (s: string) => s.length > PREVIEW_TEXT ? s.slice(0, PREVIEW_TEXT - 1) + '…' : s
const fraction = (n: number, total: number) => total ? stat(n * 100 / total) : '0'
function missingValue(value: string | undefined, policy: QualityOptions['missing']) {
  if (value === undefined || value === '') return true
  if (policy === 'empty') return false
  const trimmed = value.trim()
  return !trimmed || (policy === 'markers' && markers.has(trimmed.toLowerCase()))
}
function quantile(sorted: number[], percentile: number) {
  const index = (sorted.length - 1) * percentile
  const low = Math.floor(index)
  return sorted[low] + (sorted[Math.ceil(index)] - sorted[low]) * (index - low)
}
function profile(values: string[], missing: number) {
  const frequencies = new Map<string, number>()
  for (const value of values) frequencies.set(value, (frequencies.get(value) ?? 0) + 1)
  const top: [string, number][] = []
  for (const entry of frequencies) {
    const pos = top.findIndex(x => x[1] < entry[1])
    if (pos >= 0) top.splice(pos, 0, entry)
    else if (top.length < 5) top.push(entry)
    if (top.length > 5) top.pop()
  }
  const common = top.length ? JSON.stringify(top.map(([value,count]) => ({value,count}))) : ''
  const nums: number[] = []
  let booleans = 0
  for (const value of values) {
    const cleaned = value.trim()
    if (/^(true|false)$/i.test(cleaned)) booleans++
    if (numeric.test(cleaned)) {
      const number = Number(cleaned)
      if (Number.isFinite(number) && Math.abs(number) <= 1e150 && (number !== 0 || !/[1-9]/.test(cleaned.split(/[eE]/)[0]))) nums.push(number)
    }
  }
  const type = !values.length ? 'Empty' : nums.length === values.length ? 'Number' : booleans === values.length ? 'Boolean' : nums.length || booleans ? 'Mixed' : 'Text'
  const shared = [type, String(missing), String(frequencies.size)]
  if (type !== 'Number') return [...shared, '', '', '', '', '', '', '', '', common]
  nums.sort((a,b)=>a-b)
  const min = nums[0], max = nums.at(-1)!
  const scale = Math.max(Math.abs(min), Math.abs(max)) || 1
  const normalized = nums.map(value => value / scale)
  const q1 = quantile(normalized, .25), q3 = quantile(normalized, .75), iqr = q3 - q1
  let mean = 0, m2 = 0, outliers = 0
  normalized.forEach((value, i) => {
    const delta = value - mean
    mean += delta / (i + 1)
    m2 += delta * (value - mean)
    if (value < q1 - 1.5 * iqr || value > q3 + 1.5 * iqr) outliers++
  })
  const low = normalized[0], high = normalized.at(-1)!
  const width = (high - low) / 5
  const counts = width ? [0,0,0,0,0] : [nums.length]
  if (width) for (const value of normalized) counts[Math.max(0,Math.min(4,Math.floor((value - low) / width)))]++
  const distribution = counts.map((count, i) => ({
    from: Number(stat(i === 0 ? min : (low + i * width) * scale)),
    to: Number(stat(i === counts.length-1 ? max : (low + (i+1)*width) * scale)),
    count,
  }))
  return [...shared, stat(min), stat(max), stat(mean * scale), stat(quantile(normalized,.5) * scale), stat(Math.sqrt(Math.max(0,m2 / nums.length)) * scale), String(outliers), JSON.stringify(distribution), String(nums.length), common]
}

export function inspectCsv(source: string, options: QualityOptions): QualityResult {
  const delimiter = options.delimiter === 'auto' ? detectDelimiter(source) : options.delimiter
  const records = parseCsv(source, delimiter)
  if (!records.length) throw new Error('Paste a dataset or open a CSV file first.')
  const header = options.header ? records[0] : undefined
  const rows = options.header ? records.slice(1) : records
  const width = records.reduce((max, row) => Math.max(max, row.length), 0)
  const columns = Array.from({ length: width }, (_, i) => header?.[i] || 'Column ' + (i + 1))
  const rowCount = rows.length
  function result(headings: string[], output: string[][], matches: number, groups?: number): QualityResult {
    const report = options.mode !== 'duplicates'
    return {
      headings: headings.slice(0, PREVIEW_WIDTH).map(shorten),
      preview: output.slice(0, PREVIEW_LIMIT).map(row => row.slice(0, PREVIEW_WIDTH).map(shorten)),
      rowCount, columnCount: width, matches, groupCount: groups, itemCount: output.length,
      // User-provided labels are the only untrusted report fields; the
      // remaining ones are computed numbers, fixed labels, or JSON arrays.
      csv: report ? [serializeCsv([headings]), ...output.map(row => row.map((cell,i) =>
        serializeCsv([[cell]], ',', i === 1 && options.protect)).join(','))].join('\r\n')
        : serializeCsv(header ? [header, ...output] : output, ',', options.protect),
    }
  }
  if (options.mode === 'duplicates') {
    const positions = new Map<string, {first: number; last: number}>()
    const keys = rows.map((row, i) => {
      const key = JSON.stringify(row)
      const previous = positions.get(key)
      if (previous) previous.last = i
      else positions.set(key,{first:i,last:i})
      return key
    })
    const remaining = rows.filter((_row,i) => positions.get(keys[i])![options.keep] === i)
    let groups = 0
    for (const position of positions.values()) if (position.first !== position.last) groups++
    return result(columns, remaining, rowCount - remaining.length, groups)
  }
  let matches = 0
  const output = columns.map((label, index) => {
    let missing = 0, absent = 0, blank = 0
    const values: string[] = []
    for (const row of rows) {
      const value = row[index]
      if (missingValue(value, options.missing)) {
        missing++
        if (value === undefined) absent++
        else if (!value.trim()) blank++
      } else if (options.mode === 'profile') values.push(value!)
    }
    matches += missing
    const lead = [String(index + 1), label]
    return options.mode === 'missing'
      ? [...lead, String(missing), fraction(missing, rowCount), String(rowCount - missing), String(absent), String(blank), String(missing - absent - blank)]
      : [...lead, ...profile(values, missing)]
  })
  return result(options.mode === 'missing'
    ? ['Position','Column','Missing','Missing %','Present','Absent fields','Blank cells','Missing markers']
    : ['Position','Column','Type','Missing','Distinct','Min','Max','Mean','Median','Population SD','Outliers','Histogram (JSON)','Numeric count','Top values (JSON)'], output, matches)
}
