import { formatSource, type FormatLanguage } from './format'

type Request = { source: string; language: FormatLanguage; tabWidth: 2 | 4 }
self.addEventListener('message', async ({ data }: MessageEvent<Request>) => {
  try {
    const output = await formatSource(data.source, data.language, data.tabWidth)
    self.postMessage({ output })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The document could not be formatted.'
    self.postMessage({ error: message.slice(0, 1200) })
  }
})
