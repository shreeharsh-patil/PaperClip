import { decodeText } from '../data/data-core'
import { getChartColumns, processCsv, type QualityOptions } from './quality-core'
self.onmessage = async ({data}: MessageEvent<{source:string | File;options: QualityOptions; columnsOnly?: boolean}>) => {
  try {
    let input = data.source
    if (input instanceof File) {
      if (input.size > 2 * 1024 * 1024) throw new Error('Open a UTF-8 file no larger than 2 MiB.')
      input = decodeText(await input.arrayBuffer())
    }
    if (data.columnsOnly) self.postMessage({ columnInfo: getChartColumns(input, data.options) })
    else self.postMessage({result:processCsv(input, data.options)})
  } catch (error) {
    self.postMessage({error:error instanceof Error ? error.message : 'Could not process this CSV.'})
  }
}
