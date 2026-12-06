import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const dist = new URL('../apps/web/dist/', import.meta.url)
const home = await readFile(new URL('index.html', dist), 'utf8')
const assets = new Set()
for (const [tag] of home.matchAll(/<(?:script|link)\b[^>]*>/g)) {
  if (!/^<script\b/i.test(tag) && !/\brel=["'](?:modulepreload|preload|stylesheet)["']/i.test(tag)) continue
  const path = tag.match(/\b(?:src|href)=["'](\/assets\/[\w.-]+)["']/)?.[1]
  if (path) assets.add(path)
}
assert(assets.size > 0, 'The production homepage must declare built assets.')
const byType = { js: 0, css: 0, other: 0 }
for (const path of assets) {
  const data = await readFile(new URL(join('.', path.slice(1)), dist))
  const type = /\.m?js$/.test(path) ? 'js' : /\.css$/.test(path) ? 'css' : 'other'
  byType[type] += type === 'other' ? data.length : gzipSync(data, { level: 9 }).length
}
const budgets = { js: 156 * 1024, css: 15 * 1024, other: 65 * 1024 }
for (const [type, limit] of Object.entries(budgets)) {
  const measured = byType[type]
  console.log(`Homepage ${type}: ${measured} / ${limit} bytes${type === 'other' ? ' (raw)' : ' (gzip)'}`)
  assert(measured <= limit, `Homepage ${type} exceeded its startup transfer budget.`)
}
assert(byType.js > 0, 'No startup JS counted; check the built HTML or budget parser.')
assert(byType.css > 0, 'No startup CSS counted; check the built HTML or budget parser.')
