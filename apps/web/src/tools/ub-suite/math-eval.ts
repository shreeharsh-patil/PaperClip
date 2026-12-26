// CSP-safe recursive-descent math expression evaluator (no eval / new Function)

export interface EvalOptions { degrees?: boolean; ans?: number }

// Largest n whose factorial still fits in a double.
const MAX_FACTORIAL = 170
function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0) throw new Error('Factorial needs a whole number of zero or more.')
  if (n > MAX_FACTORIAL) throw new Error(`Factorial is limited to ${MAX_FACTORIAL}! here.`)
  let result = 1
  for (let i = 2; i <= n; i++) result *= i
  return result
}
function choose(n: number, r: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(r) || r < 0 || n < r) throw new Error('nCr and nPr need whole numbers with 0 ≤ r ≤ n.')
  if (n > 1e6) throw new Error('nCr and nPr are limited to n ≤ 1,000,000.')
  const k = Math.min(r, n - r)
  let result = 1
  for (let i = 1; i <= k && Number.isFinite(result); i++) result = result * (n - k + i) / i
  return Math.round(result)
}
function permute(n: number, r: number): number {
  choose(n, r)
  let result = 1
  for (let i = 0; i < r && Number.isFinite(result); i++) result *= n - i
  return result
}

const ONE_ARG: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, ln: Math.log,
  // "log" is base 10, as on every handheld scientific calculator; "ln" is natural.
  log: Math.log10, log10: Math.log10, log2: Math.log2, exp: Math.exp,
  floor: Math.floor, ceil: Math.ceil, round: Math.round,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  factorial,
}
const TWO_ARG: Record<string, (x: number, y: number) => number> = {
  pow: Math.pow,
  root: (x, n) => n % 2 !== 0 && Number.isInteger(n) && x < 0 ? -Math.pow(-x, 1 / n) : Math.pow(x, 1 / n),
  mod: (x, y) => ((x % y) + y) % y,
  ncr: choose, npr: permute,
}

export function evaluateMathExpr(raw: string, options: EvalOptions = {}): number {
  const s = raw.replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/\*\*/g, '^')
  const toRadians = options.degrees ? Math.PI / 180 : 1
  let pos = 0
  let depth = 0

  const skip = () => { while (/\s/.test(s[pos] ?? '')) pos++ }
  const peek = () => { skip(); return s[pos] ?? '' }
  const consume = () => { skip(); return s[pos++] ?? '' }

  function parseExpr(): number {
    if (++depth > 200) throw new Error('The expression is nested too deeply.')
    let left = parseTerm()
    while (peek() === '+' || peek() === '-') {
      const op = consume()
      const right = parseTerm()
      left = op === '+' ? left + right : left - right
    }
    depth--
    return left
  }

  function parseTerm(): number {
    let left = parseUnary()
    for (;;) {
      const next = peek()
      if (next === '*' || next === '/' || next === '%') {
        consume()
        const right = parseUnary()
        if (next === '*') left *= right
        else {
          if (right === 0) throw new Error('Cannot divide by zero.')
          left = next === '/' ? left / right : left % right
        }
      } else if (next === '(' || /[A-Za-z]/.test(next)) left *= parsePower() // implicit product: 2pi, 3(4 + 1)
      else return left
    }
  }

  // Unary minus binds looser than ^, so -2^2 is -4 as in standard notation.
  function parseUnary(): number {
    let sign = 1
    while (peek() === '+' || peek() === '-') if (consume() === '-') sign = -sign
    const value = parsePower()
    return sign < 0 ? -value : value
  }

  function parsePower(): number {
    let base = parsePrimary()
    while (peek() === '!') { consume(); base = factorial(base) }
    if (peek() === '^') {
      consume()
      if (++depth > 200) throw new Error('The expression is nested too deeply.')
      base = Math.pow(base, parseUnary())
      depth--
    }
    return base
  }

  function trig(name: string, x: number): number {
    const angle = x * toRadians
    const sin = Math.sin(angle), cos = Math.cos(angle)
    // Multiples of 90° are not representable in binary; remove the resulting 1e-16 residue.
    const clean = (value: number) => Math.abs(value) < 1e-15 * Math.max(1, Math.abs(angle)) && Math.abs(angle) > 1e-9 ? 0 : value
    if (name === 'sin') return clean(sin)
    if (name === 'cos') return clean(cos)
    if (clean(cos) === 0) throw new Error('tan is undefined at this angle.')
    return clean(sin) / cos
  }

  function parsePrimary(): number {
    if (peek() === '(') {
      consume()
      const val = parseExpr()
      if (consume() !== ')') throw new Error('Missing closing parenthesis.')
      return val
    }
    skip()
    const numMatch = s.slice(pos).match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/)
    if (numMatch) {
      pos += numMatch[0].length
      return Number(numMatch[0])
    }
    const idMatch = s.slice(pos).match(/^[A-Za-z_][A-Za-z0-9_.]*/)
    if (idMatch) {
      pos += idMatch[0].length
      const name = idMatch[0].replace(/^Math\./i, '').toLowerCase()
      if (name === 'pi') return Math.PI
      if (name === 'e') return Math.E
      if (name === 'ans') return options.ans ?? 0
      const known = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'min', 'max'].includes(name) || Object.hasOwn(ONE_ARG, name) || Object.hasOwn(TWO_ARG, name)
      if (!known) throw new Error(`Unknown name: ${idMatch[0]}`)
      if (consume() !== '(') throw new Error(`Expected '(' after ${idMatch[0]}.`)
      const args: number[] = [parseExpr()]
      while (peek() === ',') { consume(); args.push(parseExpr()) }
      if (consume() !== ')') throw new Error(`Missing ')' after ${idMatch[0]}(...).`)
      if (name === 'min') return Math.min(...args)
      if (name === 'max') return Math.max(...args)
      if (Object.hasOwn(TWO_ARG, name)) {
        if (args.length !== 2) throw new Error(`${idMatch[0]} needs two values, for example ${idMatch[0]}(5, 2).`)
        return TWO_ARG[name](args[0], args[1])
      }
      if (args.length !== 1) throw new Error(`${idMatch[0]} takes one value.`)
      const x = args[0]
      if (name === 'sin' || name === 'cos' || name === 'tan') return trig(name, x)
      if (name === 'asin') return Math.asin(x) / toRadians
      if (name === 'acos') return Math.acos(x) / toRadians
      if (name === 'atan') return Math.atan(x) / toRadians
      return ONE_ARG[name](x)
    }
    if (pos >= s.length) throw new Error('The expression is incomplete.')
    throw new Error(`Unexpected '${s[pos]}' at position ${pos + 1}.`)
  }

  if (!s.trim()) throw new Error('Enter a math expression.')
  if (s.length > 2000) throw new Error('Use at most 2,000 characters.')
  const result = parseExpr()
  if (peek()) throw new Error(`Unexpected '${s[pos]}' at position ${pos + 1}.`)
  if (Number.isNaN(result)) throw new Error('The result is not a real number.')
  if (!Number.isFinite(result)) throw new Error('The result is too large or undefined.')
  return result
}
