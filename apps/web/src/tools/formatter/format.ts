export type FormatLanguage = 'json' | 'html' | 'css' | 'javascript'
export const FORMATTER_MAX_BYTES = 512 * 1024

export async function formatSource(source: string, language: FormatLanguage, tabWidth: 2 | 4) {
  if (!source.trim()) throw new Error('Enter some source to format.')
  if (new TextEncoder().encode(source).byteLength > FORMATTER_MAX_BYTES) throw new Error('Choose a document no larger than 512 KB.')
  const prettier = await import('prettier/standalone')
  const options = { tabWidth, useTabs: false, endOfLine: 'lf' as const, printWidth: 100 }
  switch (language) {
    case 'json': {
      JSON.parse(source)
      const [babel, estree] = await Promise.all([import('prettier/plugins/babel'), import('prettier/plugins/estree')])
      const formatted = await prettier.format(source, { ...options, parser: 'json', plugins: [babel.default, estree.default] })
      // Prettier rewrites numbers (1.10 becomes 1.1), so put each one back exactly as it was written.
      const token = /"(?:\\.|[^"\\])*"|-?\d[\d.eE+-]*/g
      const numbers = (source.match(token) ?? []).filter(item => item[0] !== '"')
      let next = 0
      return formatted.replace(token, item => item[0] === '"' ? item : numbers[next++] ?? item)
    }
    case 'javascript': {
      const [babel, estree] = await Promise.all([import('prettier/plugins/babel'), import('prettier/plugins/estree')])
      return prettier.format(source, { ...options, parser: 'babel', plugins: [babel.default, estree.default] })
    }
    case 'html': {
      const html = await import('prettier/plugins/html')
      return prettier.format(source, { ...options, parser: 'html', plugins: [html.default], embeddedLanguageFormatting: 'off' })
    }
    case 'css': {
      const css = await import('prettier/plugins/postcss')
      return prettier.format(source, { ...options, parser: 'css', plugins: [css.default] })
    }
  }
}
