import { compactSql, type SqlEscapes } from './sql'

/** Remove comments and optional whitespace without changing what the code means. */
export function compactCode(source: string, language: 'css' | 'html' | 'sql', escapes: SqlEscapes = 'auto'): string {
  return language === 'sql' ? compactSql(source, escapes) : language === 'html' ? minifyHtml(source, true).trim() : compactCss(source)
}

function compactCss(source: string): string {
  let out = '', gap = false, index = 0, escaped = false
  const emit = (text: string, escape = false) => {
    if (gap && out) {
      const before = escaped ? '\\' : out[out.length - 1]
      // An empty custom property (`--x: ;`) needs its space in older browsers.
      const optional = /[{};,(]/.test(before) || (before === ':' && !/[;}]/.test(text[0])) || /[{};,)]/.test(text[0])
      if (!optional || (before === ':' && /[;}]/.test(text[0]))) out += ' '
    }
    if (text === '}' && !escaped && out.endsWith(';')) out = out.slice(0, -1)
    out += text; gap = false; escaped = escape
  }
  while (index < source.length) {
    const char = source[index]
    if (/\s/.test(char)) { gap = true; index++; continue }
    if (char === '/' && source[index + 1] === '*') {
      const end = source.indexOf('*/', index + 2)
      if (end < 0) throw new Error('The block comment is not closed.')
      if (source[index + 2] === '!') emit(source.slice(index, end + 2))
      // `a/**/b` is two tokens; an empty comment keeps them apart without adding a combinator.
      else if (!gap && /[^\s{};:,()>]/.test(out.slice(-1)) && /[^\s{};:,()>]/.test(source[end + 2] ?? ' ')) out += '/**/'
      index = end + 2; continue
    }
    if (char === '"' || char === "'") {
      let end = index + 1
      while (end < source.length && source[end] !== char) end += source[end] === '\\' ? 2 : 1
      if (end >= source.length) throw new Error('A quoted string or identifier is not closed.')
      emit(source.slice(index, end + 1)); index = end + 1; continue
    }
    if (char === '\\') {
      const escape = /^\\(?:[\da-fA-F]{1,6}\s?|[^])/.exec(source.slice(index, index + 9))?.[0]
      if (!escape) throw new Error('The CSS ends with an incomplete escape.')
      emit(escape, true); index += escape.length; continue
    }
    const url = /^url\(\s*(?!["'\s])/i.test(source.slice(index, index + 64)) && !/[\w-]/.test(source[index - 1] ?? '')
    if (url) {
      let end = index
      while (end < source.length && source[end] !== ')') end += source[end] === '\\' ? 2 : 1
      if (end >= source.length) throw new Error('A url() value is not closed.')
      emit(source.slice(index, end + 1)); index = end + 1; continue
    }
    emit(char); index++
  }
  return out
}

/** Conservatively reduce whitespace without changing quoted text or comments. */
export function minifyCode(source: string, language: 'css' | 'html' | 'sql'): string {
  if (language === 'html') return minifyHtml(source)
  let result = '', index = 0
  while (index < source.length) {
    const char = source[index]
    if ((char === '/' && source[index + 1] === '*') || (language === 'sql' && ((char === '-' && source[index + 1] === '-') || char === '#'))) {
      const line = char !== '/'
      const end = line ? source.indexOf('\n', index + 2) : source.indexOf('*/', index + 2)
      if (!line && end < 0) throw new Error('The block comment is not closed.')
      const stop = end < 0 ? source.length : end + (line ? 1 : 2)
      result += source.slice(index, stop); index = stop; continue
    }
    if (language === 'sql' && char === '$') {
      const tag = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(source.slice(index))?.[0]
      if (tag) {
        const end = source.indexOf(tag, index + tag.length)
        if (end < 0) throw new Error('The dollar-quoted SQL string is not closed.')
        result += source.slice(index, end + tag.length); index = end + tag.length; continue
      }
    }
    if (char === '"' || char === "'" || (language === 'sql' && (char === '`' || char === '['))) {
      const closing = char === '[' ? ']' : char
      const start = index++
      let closed = false
      while (index < source.length) {
        if (source[index] === '\\' && char !== '[') { index += 2; continue }
        if (source[index] === closing) {
          if (language === 'sql' && source[index + 1] === closing) { index += 2; continue }
          index++; closed = true; break
        }
        index++
      }
      if (!closed) throw new Error('A quoted string or identifier is not closed.')
      result += source.slice(start, index); continue
    }
    if (language === 'css' && char === '\\') throw new Error('CSS escapes outside quoted strings are not supported by this minifier.')
    if (/[ \t\r\n\f]/.test(char)) {
      while (index < source.length && /[ \t\r\n\f]/.test(source[index])) index++
      if (result && index < source.length && !/[ \t\r\n\f]$/.test(result)) result += ' '
      continue
    }
    result += char
    index++
  }
  return result
}

function minifyHtml(source: string, compact = false): string {
  let result = '', index = 0, rawTag = '', pre = 0
  const text = (value: string) => {
    if (!compact || pre) { result += value; return }
    const collapsed = value.replace(/[ \t\r\n\f]+/g, ' ')
    // Tags and comments end in ">", so a trailing space can only be text.
    result += result.endsWith(' ') ? collapsed.replace(/^ /, '') : collapsed
  }
  while (index < source.length) {
    if (rawTag) {
      const match = new RegExp(`</${rawTag}\\s*>`, 'i').exec(source.slice(index))
      if (!match || match.index === undefined) { result += source.slice(index); break }
      const end = index + match.index + match[0].length
      result += source.slice(index, end); index = end; rawTag = ''; continue
    }
    const open = source.indexOf('<', index)
    if (open < 0) { text(source.slice(index)); break }
    text(source.slice(index, open))
    if (source.startsWith('<!--', open)) {
      const end = source.indexOf('-->', open + 4)
      if (end < 0) throw new Error('The HTML comment is not closed.')
      // Conditional comments are read by Outlook and old Internet Explorer.
      if (!compact || /^<!--(?:\[if|<!)/.test(source.slice(open, open + 8))) result += source.slice(open, end + 3)
      index = end + 3; continue
    }
    if (!/^<\/?[A-Za-z!]/.test(source.slice(open, open + 3))) { result += '<'; index = open + 1; continue }
    let end = open + 1, quote = ''
    for (; end < source.length; end++) {
      const char = source[end]
      if (quote) { if (char === quote) quote = '' }
      else if ((char === '"' || char === "'") && startsValue(source, end)) quote = char
      else if (char === '>') break
    }
    if (end >= source.length) throw new Error('An HTML tag is not closed.')
    const tag = source.slice(open, end + 1)
    let packed = '', inQuote = ''
    for (let i = 0; i < tag.length; i++) {
      const char = tag[i]
      if (inQuote) { packed += char; if (char === inQuote) inQuote = ''; continue }
      if ((char === '"' || char === "'") && startsValue(tag, i)) { inQuote = char; packed += char; continue }
      if (/[ \t\r\n\f]/.test(char)) {
        packed += ' '
        while (i + 1 < tag.length && /[ \t\r\n\f]/.test(tag[i + 1])) i++
      } else packed += char
    }
    if (compact) packed = packed.replace(/ >$/, '>')
    result += packed
    if (/^<pre[\s/>]/i.test(tag)) pre++
    else if (/^<\/pre[\s>]/i.test(tag)) pre = Math.max(0, pre - 1)
    const opening = /^<(script|style|textarea|title|xmp|iframe|noembed|noframes)(?:\s|\/|>)/i.exec(tag)
    if (opening) rawTag = opening[1]
    index = end + 1
  }
  return result
}

/** A quote only opens an attribute value after `=` (or in a doctype); elsewhere it is an ordinary character. */
function startsValue(source: string, index: number): boolean {
  let before = index - 1
  while (before >= 0 && /\s/.test(source[before])) before--
  if (source[before] === '=') return true
  const open = source.lastIndexOf('<', index)
  return source[open + 1] === '!'
}
