export type RegexJob = { mode: 'test' | 'extract' | 'split'; pattern: string; flags: string; input: string }
const MAX_MATCHES = 5000

/** Runs one expression. Call it in a worker: a backtracking pattern can take effectively forever. */
export function runRegex({ mode, pattern, flags, input }: RegexJob): string {
  const expression = new RegExp(pattern, flags)
  if (mode === 'split') {
    const parts = input.split(expression)
    return JSON.stringify(parts.map(part => part ?? null), null, 2)
  }
  // The tester follows the flags as written; the extractor always collects every match.
  const all = mode === 'extract' && !flags.includes('g') ? new RegExp(pattern, flags + 'g') : expression
  const matches: RegExpMatchArray[] = []
  let more = false
  if (all.global) {
    for (const match of input.matchAll(all)) {
      if (matches.length === MAX_MATCHES) { more = true; break }
      matches.push(match)
    }
  } else {
    const match = all.exec(input)
    if (match) matches.push(match)
  }
  if (!matches.length) return 'No matches.'
  const limit = more ? `\n… stopped after ${MAX_MATCHES.toLocaleString('en-US')} matches.` : ''
  if (mode === 'extract') return matches.map(match => match[0]).join('\n') + limit
  const lines = matches.map((match, index) => {
    const names = Object.entries(match.groups ?? {}).map(([name, value]) => `\n   ${name}: ${value === undefined ? '(not matched)' : JSON.stringify(value)}`)
    const groups = match.slice(1).map((value, group) => `\n   $${group + 1}: ${value === undefined ? '(not matched)' : JSON.stringify(value)}`)
    return `${index + 1}. ${JSON.stringify(match[0])} at ${match.index}–${match.index! + match[0].length}${groups.join('')}${names.join('')}`
  })
  return `${more ? 'More than ' : ''}${matches.length} match${matches.length === 1 ? '' : 'es'}\n${lines.join('\n')}${limit}`
}
