import { detectDelimiter, parseCsv, serializeCsv, type Delimiter } from '../data/data-core'

export type Mode = 'profile' | 'missing' | 'duplicates' | 'clean' | 'chart'
export type QualityOptions = {
  mode: Mode
  header: boolean
  delimiter: Delimiter | 'auto'
  missing: 'empty' | 'whitespace' | 'markers'
  keep: 'first' | 'last'
  protect: boolean
  trimCells: boolean
  dropBlankRows: boolean
  dropBlankColumns: boolean
  normalizeHeadings: boolean
  removeDuplicates: boolean
  renameColumn: number
  renameHeadings: string[]
  splitColumn: number
  splitSeparator: string
  convertColumn: number
  convertType: 'number' | 'date' | 'boolean'
  chartCategory: number
  chartValue: number
  chartType: 'bar' | 'line' | 'histogram' | 'scatter' | 'pie'
  chartAggregation: 'sum' | 'average'
}
export type ChartData = { labels: string[]; values: number[]; category: string; metric: string; type: 'bar' | 'line' | 'histogram' | 'scatter' | 'pie'; xValues?: number[] }
export type QualityResult = {
  headings: string[]
  preview: string[][]
  rowCount: number
  columnCount: number
  matches: number
  groupCount?: number
  itemCount: number
  csv: string
  chart?: ChartData
  columns?: string[]
  valueColumns?: number[]
  duplicatesRemoved?: number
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

function normalizeHeading(value: string, index: number, used: Set<string>) {
  const base = (value.trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_-]/gu, '') || `column_${index + 1}`)
  let name = base
  let suffix = 2
  while (used.has(name.toLocaleLowerCase())) name = `${base}_${suffix++}`
  used.add(name.toLocaleLowerCase())
  return name
}

function hasValidIsoCalendarDate(value: string) {
  const date = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ]|$)/.exec(value)
  if (!date) return true
  const year = Number(date[1]), month = Number(date[2]), day = Number(date[3])
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1]
}

/** Thousands separators must sit in real groups; "1,5" is a decimal comma, not fifteen. */
function normalizeNumber(value: string) {
  if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(value)) return value.replaceAll(',', '')
  return numeric.test(value) ? value : undefined
}

/**
 * Convert to ISO without letting the browser's time zone move a calendar date.
 * Date.parse accepts almost any text ending in a number and rolls 02/30 into
 * March, so require a recognisable date and check the parts survived.
 */
function normalizeDate(value: string) {
  if (!hasValidIsoCalendarDate(value)) return undefined
  const iso = /^\d{4}-\d{2}-\d{2}/.test(value)
  const slashed = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)/.exec(value) ?? /^\d{4}[/.](\d{1,2})[/.](\d{1,2})(?!\d)/.exec(value)
  const named = /(?:^|[^a-z])(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i.test(value) && /(?:^|\D)\d{4}(?!\d)/.test(value)
  if (!iso && !slashed && !named) return undefined
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return undefined
  if (slashed && (date.getMonth() + 1 !== Number(slashed[1]) || date.getDate() !== Number(slashed[2]))) return undefined
  if (named) {
    const day = /(?:^|\D)(\d{1,2})(?:st|nd|rd|th)?(?![\d:])/.exec(value)
    if (day && !/\d:\d/.test(value) && date.getDate() !== Number(day[1])) return undefined
  }
  const zoned = iso ? !/[T ]\d/i.test(value) || /(?:z|[+-]\d{2}:?\d{2})$/i.test(value) : /(?:gmt|utc|z|[+-]\d{4})\)?$/i.test(value)
  if (zoned) return date.toISOString()
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds())).toISOString()
}

export function cleanCsv(source: string, options: QualityOptions): QualityResult {
  const delimiter = options.delimiter === 'auto' ? detectDelimiter(source) : options.delimiter
  const records = parseCsv(source, delimiter)
  if (!records.length) throw new Error('Paste a dataset or open a CSV file first.')
  let width = records.reduce((max, row) => Math.max(max, row.length), 0)
  const sourceHeadings = options.header
    ? Array.from({ length: width }, (_, i) => records[0]?.[i] ?? '')
    : Array.from({ length: width }, (_, i) => `Column ${i + 1}`)
  let headings = options.trimCells ? sourceHeadings.map(heading => heading.trim()) : [...sourceHeadings]
  if (width * (records.length - (options.header ? 1 : 0)) > 300_000) throw new Error('This table is too large to clean after filling missing fields. Try fewer rows or columns.')
  let rows = (options.header ? records.slice(1) : records).map(row => Array.from({ length: width }, (_, i) => row[i] ?? ''))
  const initialRowCount = rows.length
  const normalize = (row: string[]) => row.map(cell => options.trimCells ? cell.trim() : cell)
  rows = rows.map(normalize)
  let droppedRows = 0
  if (options.dropBlankRows) {
    const kept = rows.filter(row => row.some(cell => cell.trim() !== ''))
    droppedRows = rows.length - kept.length
    rows = kept
  }
  if (options.header && options.renameHeadings[options.renameColumn]?.trim()) {
    headings[options.renameColumn] = options.renameHeadings[options.renameColumn].trim()
  }

  if (options.convertColumn >= 0) {
    if (options.convertColumn >= width) throw new Error('Choose a column that exists in the current dataset.')
    rows = rows.map((row, rowIndex) => {
      const value = row[options.convertColumn] ?? ''
      const trimmed = value.trim()
      if (!trimmed) return row
      let converted: string
      if (options.convertType === 'number') {
        const normalized = normalizeNumber(trimmed)
        if (normalized === undefined || !Number.isFinite(Number(normalized))) throw new Error(`Row ${rowIndex + 1} in ${sourceHeadings[options.convertColumn]} is not a valid number.`)
        // Keep the user's original digits: a Number round-trip can silently
        // change identifiers and decimal values beyond floating-point precision.
        converted = normalized
      } else if (options.convertType === 'date') {
        const date = normalizeDate(trimmed)
        if (date === undefined) throw new Error(`Row ${rowIndex + 1} in ${sourceHeadings[options.convertColumn]} is not a valid date.`)
        converted = date
      } else {
        const value = trimmed.toLocaleLowerCase()
        const bool = value === 'true' || value === 'yes' || value === '1' ? 'true'
          : value === 'false' || value === 'no' || value === '0' ? 'false' : ''
        if (!bool) throw new Error(`Row ${rowIndex + 1} in ${sourceHeadings[options.convertColumn]} is not a recognizable boolean.`)
        converted = bool
      }
      const next = [...row]
      next[options.convertColumn] = converted
      return next
    })
  }

  if (options.splitColumn >= 0) {
    if (options.splitColumn >= width) throw new Error('Choose a column that exists in the current dataset.')
    if (!options.splitSeparator) throw new Error('Enter a separator before splitting a column.')
    const parts = rows.map(row => (row[options.splitColumn] ?? '').split(options.splitSeparator))
    const count = parts.reduce((largest, values) => Math.max(largest, values.length), 1)
    if (width + count - 1 > 512) throw new Error('Splitting would create more than 512 columns. Choose a different separator.')
    if ((width + count - 1) * rows.length > 300_000) throw new Error('Splitting would create too many cells. Try fewer rows or a different separator.')
    if (count > 1) {
      rows = rows.map((row, rowIndex) => [...row.slice(0, options.splitColumn), ...Array.from({ length: count }, (_, i) => parts[rowIndex][i] ?? ''), ...row.slice(options.splitColumn + 1)])
      const base = headings[options.splitColumn] || `Column ${options.splitColumn + 1}`
      headings = [...headings.slice(0, options.splitColumn), ...Array.from({ length: count }, (_, i) => `${base}_${i + 1}`), ...headings.slice(options.splitColumn + 1)]
      width += count - 1
    }
  }

  let duplicatesRemoved = 0
  if (options.removeDuplicates) {
    const seen = new Set<string>()
    rows = rows.filter(row => {
      const key = JSON.stringify(row)
      if (seen.has(key)) { duplicatesRemoved++; return false }
      seen.add(key)
      return true
    })
  }

  let indices = Array.from({ length: width }, (_, i) => i)
  if (options.dropBlankColumns) indices = indices.filter(i => (options.header && (headings[i] ?? '').trim() !== '') || rows.some(row => (row[i] ?? '').trim() !== ''))
  let cleanHeadings = indices.map(i => headings[i] ?? '')
  if (options.normalizeHeadings && options.header) {
    const used = new Set<string>()
    cleanHeadings = cleanHeadings.map((heading, i) => normalizeHeading(heading, i, used))
  }
  const cleanRows = rows.map(row => indices.map(i => row[i] ?? ''))
  const output = options.header ? [cleanHeadings, ...cleanRows] : cleanRows
  const csv = serializeCsv(output, delimiter, options.protect)
  return {
    headings: (options.header ? cleanHeadings : indices.map((_i, i) => `Column ${i + 1}`)).slice(0, PREVIEW_WIDTH).map(shorten),
    preview: cleanRows.slice(0, PREVIEW_LIMIT).map(row => row.slice(0, PREVIEW_WIDTH).map(shorten)),
    rowCount: initialRowCount,
    columnCount: indices.length,
    matches: droppedRows,
    groupCount: width - indices.length,
    itemCount: cleanRows.length,
    csv,
    columns: sourceHeadings,
    duplicatesRemoved,
  }
}

function chartColumnsFromRecords(records: string[][], header: boolean) {
  const width = records.reduce((max, row) => Math.max(max, row.length), 0)
  const columns = header
    ? Array.from({ length: width }, (_, i) => records[0]?.[i] || `Column ${i + 1}`)
    : Array.from({ length: width }, (_, i) => `Column ${i + 1}`)
  const rows = header ? records.slice(1) : records
  const found = new Uint8Array(width), valid = new Uint8Array(width).fill(1)
  for (const row of rows) for (let column = 0; column < row.length; column++) {
    const value = row[column].trim()
    if (!value || markers.has(value.toLowerCase())) continue
    found[column] = 1
    if (!numeric.test(value) || !Number.isFinite(Number(value))) valid[column] = 0
  }
  const valueColumns = Array.from({ length: width }, (_, column) => column).filter(column => found[column] && valid[column])
  return { columns, valueColumns }
}

export function getChartColumns(source: string, options: Pick<QualityOptions, 'delimiter' | 'header'>) {
  const delimiter = options.delimiter === 'auto' ? detectDelimiter(source) : options.delimiter
  const records = parseCsv(source, delimiter)
  if (!records.length) throw new Error('Paste a dataset or open a CSV file first.')
  return chartColumnsFromRecords(records, options.header)
}

export function chartCsv(source: string, options: QualityOptions): QualityResult {
  const delimiter = options.delimiter === 'auto' ? detectDelimiter(source) : options.delimiter
  const records = parseCsv(source, delimiter)
  if (!records.length) throw new Error('Paste a dataset or open a CSV file first.')
  const width = records.reduce((max, row) => Math.max(max, row.length), 0)
  const { columns: headings, valueColumns } = chartColumnsFromRecords(records, options.header)
  const rows = options.header ? records.slice(1) : records
  const categoryIndex = Math.max(0, Math.min(width - 1, options.chartCategory))
  const valueIndex = options.chartValue
  if (options.chartType === 'histogram') {
    if (valueIndex < 0 || !valueColumns.includes(valueIndex)) throw new Error('Choose a numeric value column for the histogram.')
    const values = rows.flatMap(row => {
      const raw = (row[valueIndex] ?? '').trim()
      const value = Number(raw)
      return raw && !markers.has(raw.toLowerCase()) && numeric.test(raw) && Number.isFinite(value) ? [value] : []
    })
    if (!values.length) throw new Error('The selected column has no numeric values to plot.')
    const { low, high } = values.reduce((range, value) => ({ low: Math.min(range.low, value), high: Math.max(range.high, value) }), { low: values[0], high: values[0] })
    const binCount = low === high ? 1 : Math.min(20, Math.max(5, Math.ceil(Math.log2(values.length) + 1)))
    // Work in a normalized range so high - low cannot overflow for two
    // individually finite numbers near opposite ends of the numeric range.
    const scale = Math.max(Math.abs(low), Math.abs(high)) || 1
    const scaledLow = low / scale, scaledHigh = high / scale
    const binWidth = (scaledHigh - scaledLow) / binCount || 1
    const counts = Array.from({ length: binCount }, () => 0)
    values.forEach(value => counts[Math.min(binCount - 1, Math.max(0, Math.floor((value / scale - scaledLow) / binWidth)))]++)
    const labels = counts.map((_count, i) => low === high ? stat(low) : `${stat(i === 0 ? low : (scaledLow + i * binWidth) * scale)}–${stat(i === binCount - 1 ? high : (scaledLow + (i + 1) * binWidth) * scale)}`)
    const column = headings[valueIndex]
    const chart: ChartData = { labels, values: counts, category: column, metric: 'Rows', type: 'histogram' }
    const csv = serializeCsv([[column, 'Rows'], ...labels.map((label, i) => [label, String(counts[i])])], ',', true)
    return { headings: [column, 'Rows'], preview: labels.map((label, i) => [label, String(counts[i])]), rowCount: rows.length, columnCount: width, matches: values.length, groupCount: binCount, itemCount: binCount, csv, chart, columns: headings, valueColumns }
  }
  if (options.chartType === 'scatter') {
    if (valueIndex < 0 || !valueColumns.includes(categoryIndex) || !valueColumns.includes(valueIndex)) throw new Error('Choose numeric columns for both the X and Y axes.')
    const points = rows.flatMap((row, index) => {
      const rawX = (row[categoryIndex] ?? '').trim(), rawY = (row[valueIndex] ?? '').trim()
      const x = Number(rawX), y = Number(rawY)
      return rawX && rawY && !markers.has(rawX.toLowerCase()) && !markers.has(rawY.toLowerCase()) && numeric.test(rawX) && numeric.test(rawY) && Number.isFinite(x) && Number.isFinite(y) ? [{ row: index + 1, x, y }] : []
    })
    if (!points.length) throw new Error('The selected columns have no numeric pairs to plot.')
    const plotted = points.length > 5000 ? Array.from({ length: 5000 }, (_unused, i) => points[Math.floor(i * points.length / 5000)]) : points
    const xLabel = headings[categoryIndex], yLabel = headings[valueIndex]
    const chart: ChartData = { labels: plotted.map(point => `Row ${point.row}`), xValues: plotted.map(point => point.x), values: plotted.map(point => point.y), category: xLabel, metric: yLabel, type: 'scatter' }
    const csv = serializeCsv([["Row", xLabel, yLabel], ...points.map(point => [String(point.row), stat(point.x), stat(point.y)])], ',', true)
    const preview = plotted.slice(0, PREVIEW_LIMIT).map(point => [`Row ${point.row}`, stat(point.x), stat(point.y)])
    return { headings: ['Row', xLabel, yLabel].map(shorten), preview: preview.map(row => row.map(shorten)), rowCount: rows.length, columnCount: width, matches: points.length, itemCount: plotted.length, csv, chart, columns: headings, valueColumns }
  }
  const groups = new Map<string, { total: number; mean: number; count: number }>()
  let usable = 0
  for (const row of rows) {
    const label = (row[categoryIndex] ?? '').trim()
    if (!label) continue
    let amount = 1
    if (valueIndex >= 0) {
      const raw = (row[valueIndex] ?? '').trim()
      if (!raw || !numeric.test(raw)) continue
      amount = Number(raw)
      if (!Number.isFinite(amount)) continue
    }
    const group = groups.get(label) ?? { total: 0, mean: 0, count: 0 }
    group.mean = group.mean * (group.count / (group.count + 1)) + amount / (group.count + 1)
    group.total += amount
    group.count += 1
    groups.set(label, group)
    usable += 1
  }
  if (!groups.size) throw new Error('No chartable rows. Choose a category column with values and, for sum or average, a numeric value column.')
  const entries = [...groups.entries()]
  const visible = entries.slice(0, 18)
  if (entries.length > visible.length) {
    const other = entries.slice(18).reduce((acc, [, group]) => {
      const count = acc.count + group.count
      return { total: acc.total + group.total, count, mean: acc.mean * (acc.count / count) + group.mean * (group.count / count) }
    }, { total: 0, mean: 0, count: 0 })
    visible.push(['Other', other])
  }
  const labels = visible.map(([label]) => label)
  const totals = visible.map(([, group]) => valueIndex < 0 ? group.count : options.chartAggregation === 'average' ? group.mean : group.total)
  // Hide binary rounding noise such as 0.30000000000000004 in labels and exports.
  const values = totals.map(value => Number(value.toPrecision(14)))
  if (values.some(value => !Number.isFinite(value))) throw new Error('A chart total is too large to represent. Try using averages or smaller values.')
  const category = headings[categoryIndex]
  const metric = valueIndex < 0 ? 'Rows' : `${options.chartAggregation === 'average' ? 'Average' : 'Sum'} of ${headings[valueIndex] ?? `Column ${valueIndex + 1}`}`
  if (options.chartType === 'pie' && (values.some(value => value < 0) || values.every(value => value === 0))) throw new Error('Pie charts need positive category totals. Use a count, sum, or average column with non-negative values.')
  const chart: ChartData = { labels, values, category, metric, type: options.chartType }
  const csv = serializeCsv([[category, metric], ...labels.map((label, i) => [label, String(Number(values[i].toPrecision(14)))])], ',', true)
  const preview = labels.map((label, i) => [label, String(Number(values[i].toPrecision(14)))])
  return {
    headings: [category, metric].map(shorten), preview: preview.slice(0, PREVIEW_LIMIT).map(row => row.map(shorten)),
    rowCount: rows.length, columnCount: width, matches: usable, groupCount: groups.size, itemCount: labels.length, csv, chart,
    columns: headings, valueColumns,
  }
}

export function processCsv(source: string, options: QualityOptions): QualityResult {
  if (options.mode === 'clean') return cleanCsv(source, options)
  if (options.mode === 'chart') return chartCsv(source, options)
  return inspectCsv(source, options)
}
