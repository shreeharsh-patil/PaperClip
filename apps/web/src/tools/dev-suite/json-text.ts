// JSON helpers that keep number literals exactly as written (JavaScript numbers round past 2^53).

const TOKEN = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
const MARK = '\u0000num:'

/** Re-indent (or, with indent 0, compact) valid JSON without touching any string or number token. */
export function formatJsonText(source: string, indent = 2): string {
  JSON.parse(source)
  const newline = (depth: number) => indent ? '\n' + ' '.repeat(indent * depth) : ''
  let out = '', depth = 0
  const tokens = source.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token === '{' || token === '[') {
      if (tokens[i + 1] === '}' || tokens[i + 1] === ']') { out += token + tokens[++i]; continue }
      out += token + newline(++depth)
    } else if (token === '}' || token === ']') out += newline(--depth) + token
    else if (token === ',') out += token + newline(depth)
    else if (token === ':') out += indent ? ': ' : ':'
    else out += token
  }
  return out
}

/** Parse JSON, holding numbers JavaScript cannot represent exactly as marked strings. */
export function parseJsonLossless(source: string): unknown {
  JSON.parse(source)
  return JSON.parse(source.replace(TOKEN, token => token[0] === '"' || String(Number(token)) === token ? token : JSON.stringify(MARK + token)))
}

export function stringifyJsonLossless(value: unknown, indent = 2): string {
  return JSON.stringify(value, null, indent).replace(/"\\u0000num:([^"]+)"/g, '$1')
}

/** The literal text for a scalar from parseJsonLossless. */
export function losslessText(value: unknown): string {
  return typeof value === 'string' && value.startsWith(MARK) ? value.slice(MARK.length) : String(value)
}

export function losslessNumber(value: unknown): unknown {
  return typeof value === 'string' && value.startsWith(MARK) ? Number(value.slice(MARK.length)) : value
}
