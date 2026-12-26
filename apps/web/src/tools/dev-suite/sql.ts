// A dialect-tolerant SQL lexer, used so formatting never rewrites strings, identifiers or comments.

export type SqlEscapes = 'auto' | 'standard' | 'backslash'
type Token = { kind: 'space' | 'comment' | 'quoted' | 'word' | 'punct'; text: string; line?: boolean }

export function lexSql(source: string, escapes: SqlEscapes = 'auto'): Token[] {
  const tokens: Token[] = []
  let i = 0
  const push = (kind: Token['kind'], end: number, line?: boolean) => { tokens.push({ kind, text: source.slice(i, end), line }); i = end }
  while (i < source.length) {
    const char = source[i], next = source[i + 1]
    if (/\s/.test(char)) { let end = i + 1; while (end < source.length && /\s/.test(source[end])) end++; push('space', end); continue }
    // `#` starts a MySQL comment but is a Postgres operator (#>, #-) or a T-SQL temp table; keep the line verbatim when unsure.
    if ((char === '-' && next === '-') || (char === '#' && next !== '>' && next !== '-')) {
      const end = source.indexOf('\n', i)
      push('comment', end < 0 ? source.length : end, true); continue
    }
    if (char === '/' && next === '*') {
      let depth = 1, end = i + 2
      const firstClose = source.indexOf('*/', end)
      if (firstClose < 0) throw new Error('The block comment is not closed.')
      // Postgres and SQL Server nest comments; MySQL does not. Nest only when the comment really balances.
      while (end < source.length && depth) {
        if (source.startsWith('/*', end)) { depth++; end += 2 } else if (source.startsWith('*/', end)) { depth--; end += 2 } else end++
      }
      push('comment', depth ? firstClose + 2 : end); continue
    }
    if (char === '$') {
      const tag = /^\$(?:[A-Za-z_]\w*)?\$/.exec(source.slice(i, i + 130))?.[0]
      if (tag) {
        const end = source.indexOf(tag, i + tag.length)
        if (end < 0) throw new Error('The dollar-quoted SQL string is not closed.')
        push('quoted', end + tag.length); continue
      }
    }
    const subscript = char === '[' && /[\w\]]/.test(source[i - 1] ?? '')
    if (char === "'" || char === '"' || char === '`' || (char === '[' && !subscript)) {
      const close = char === '[' ? ']' : char
      let end = i + 1, closed = false
      while (end < source.length) {
        if (source[end] === '\\' && char === "'") {
          if (escapes === 'backslash') { end += 2; continue }
          if (escapes === 'auto' && source[end + 1] === "'") throw new Error('A backslash before a quote means different things in MySQL and standard SQL. Choose how backslashes work.')
        }
        if (source[end] === close) {
          if (source[end + 1] === close) { end += 2; continue }
          end++; closed = true; break
        }
        end++
      }
      if (!closed) throw new Error('A quoted string or identifier is not closed.')
      push('quoted', end); continue
    }
    const word = /^[\p{L}\p{N}_@$]+/u.exec(source.slice(i, i + 256))?.[0]
    if (word) { push('word', i + word.length); continue }
    push('punct', i + 1)
  }
  return tokens
}

/** Drop comments and optional whitespace. Optimizer hints, MySQL version comments and `#` lines are kept. */
export function compactSql(source: string, escapes: SqlEscapes = 'auto'): string {
  let out = '', gap = false
  for (const token of lexSql(source, escapes)) {
    if (token.kind === 'space') { gap = true; continue }
    if (token.kind === 'comment') {
      // In MySQL `5--3` is arithmetic, not a comment.
      const keep = token.line ? token.text[0] === '#' || /^--[\d(]/.test(token.text) : /^\/\*[+!]/.test(token.text)
      if (!keep) { gap = true; continue }
    }
    if (gap && out && !/[\s,;(]$/.test(out) && !/^[,;)]$/.test(token.text)) out += ' '
    out += token.text + (token.line ? '\n' : '')
    gap = false
  }
  return out.trim()
}

const CLAUSES = [
  'LEFT OUTER JOIN', 'RIGHT OUTER JOIN', 'FULL OUTER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'INNER JOIN', 'CROSS JOIN', 'NATURAL JOIN',
  'UNION ALL', 'GROUP BY', 'ORDER BY', 'INSERT INTO', 'DELETE FROM', 'SELECT', 'FROM', 'WHERE', 'JOIN', 'HAVING', 'LIMIT', 'OFFSET', 'UNION',
  'INTERSECT', 'EXCEPT', 'VALUES', 'SET', 'RETURNING',
].map(clause => clause.split(' '))

export function prettySql(source: string, escapes: SqlEscapes = 'auto'): string {
  const tokens = lexSql(source.trim(), escapes)
  const significant = (from: number) => { let at = from; while (tokens[at] && (tokens[at].kind === 'space' || tokens[at].kind === 'comment')) at++; return at }
  const frames: { indent: number; block: boolean }[] = [{ indent: 0, block: true }]
  let out = '', gap = false, previous = '', between = false
  const top = () => frames[frames.length - 1]
  const breakLine = (indent: number) => { out = out.replace(/[ \n]+$/, ''); if (out) out += (previous === ';' ? '\n\n' : '\n') + '  '.repeat(indent); gap = false }
  const emit = (text: string) => {
    if (gap && out && !/[\s(]$/.test(out) && !/^[,;)]$/.test(text)) out += ' '
    out += text; gap = false
  }
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i], frame = top()
    if (token.kind === 'space') { gap = true; continue }
    if (token.kind === 'comment') {
      emit(token.text.trimEnd())
      if (token.line) { out += '\n' + '  '.repeat(frame.indent + 1); gap = false } else gap = true
      continue
    }
    if (token.kind === 'word' && previous !== '.') {
      const upper = token.text.toUpperCase()
      if (frame.block) {
        const clause = CLAUSES.find(words => {
          let at = i
          return words.every((word, index) => {
            if (index) { if (tokens[at + 1]?.kind !== 'space') return false; at += 2 }
            return tokens[at]?.kind === 'word' && tokens[at].text.toUpperCase() === word
          })
        })
        if (clause && !(upper === 'FROM' && previous === 'DISTINCT')) {
          breakLine(frame.indent)
          emit(clause.join(' '))
          i += (clause.length - 1) * 2
          previous = clause[clause.length - 1]; between = false
          continue
        }
        if ((upper === 'AND' || upper === 'OR') && !(upper === 'AND' && between)) { breakLine(frame.indent + 1); emit(token.text); previous = upper; continue }
        if (upper === 'BETWEEN') between = true
        else if (upper === 'AND') between = false
      }
      emit(token.text); previous = upper; continue
    }
    if (token.text === '(') {
      emit('(')
      const inner = tokens[significant(i + 1)]
      const block = inner?.kind === 'word' && /^(?:SELECT|WITH)$/i.test(inner.text)
      frames.push({ indent: frame.indent + (block ? 1 : 0), block })
      if (block) breakLine(frame.indent + 1)
    } else if (token.text === ')') {
      if (frames.length > 1) { const closed = frames.pop()!; if (closed.block) breakLine(top().indent) }
      emit(')')
    } else if (token.text === ',') {
      emit(',')
      if (frame.block) breakLine(frame.indent + 1); else gap = true
    } else if (token.text === ';') {
      emit(';')
      frames.length = 1
      out += '\n\n'; gap = false; between = false
    } else emit(token.text)
    previous = token.text
  }
  return out.trim()
}
