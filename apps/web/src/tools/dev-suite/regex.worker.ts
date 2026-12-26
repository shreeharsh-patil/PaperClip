import { runRegex, type RegexJob } from './regex-core'

self.addEventListener('message', ({ data }: MessageEvent<RegexJob & { id: number }>) => {
  try { self.postMessage({ id: data.id, output: runRegex(data) }) }
  catch (error) { self.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'Invalid regular expression.' }) }
})
self.postMessage({ ready: true })
