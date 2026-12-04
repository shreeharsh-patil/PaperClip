import { inspectCsv, type QualityOptions } from './quality-core'
self.onmessage = async ({data}: MessageEvent<{source:string | File;options: QualityOptions}>) => {
  try {
    let input = data.source
    if (input instanceof File) {
      if (input.size > 2 * 1024 * 1024) throw new Error('Open a UTF-8 file no larger than 2 MiB.')
      try { input = new TextDecoder('utf-8', {fatal:true}).decode(await input.arrayBuffer()) }
      catch { throw new Error('Cannot read this file as UTF-8. Export it as UTF-8 and try again.') }
    }
    self.postMessage({result:inspectCsv(input, data.options)})
  } catch (error) {
    self.postMessage({error:error instanceof Error ? error.message : 'Could not process this CSV.'})
  }
}
