import { chartCsv, cleanCsv, openCsv, previewCsv, type ChartOptions, type Rule, type Settings } from './core'

export type Request = { source: File | string; settings: Settings } &
  ({ action: 'open' } | { action: 'clean'; rules: Rule[]; protect: boolean } | { action: 'chart'; chart: ChartOptions })
export type Result = { action: 'open'; data: ReturnType<typeof previewCsv> } |
  { action: 'clean'; data: ReturnType<typeof cleanCsv> } | { action: 'chart'; data: ReturnType<typeof chartCsv> }

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    let text = data.source
    if (text instanceof File) {
      if (text.size > 2 * 1024 * 1024) throw Error('Open a UTF-8 file no larger than 2 MiB.')
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(await text.arrayBuffer()) }
      catch { throw Error('Could not read the file as UTF-8.') }
    }
    const table = openCsv(text, data.settings)
    const result: Result = data.action === 'open' ? { action: 'open', data: previewCsv(table) } :
      data.action === 'clean' ? { action: 'clean', data: cleanCsv(table,data.rules,data.protect) } :
      { action: 'chart', data: chartCsv(table,data.chart) }
    self.postMessage({ result })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not process this file.' })
  }
}
