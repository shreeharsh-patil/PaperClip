// Serves the production build with its real security headers and checks that it
// loads without CSP violations, keeps working offline, and ships every page.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { chromium } from '@playwright/test'

const dist = 'apps/web/dist'
if (!existsSync(`${dist}/index.html`)) { console.error('Build first: npm run build'); process.exit(1) }
const csp = readFileSync('apps/web/public/_headers', 'utf8').match(/Content-Security-Policy: (.+)/)[1].trim()
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain' }
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\]|\.\.)+/, '')
  let file = join(dist, path)
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
  const ok = existsSync(file)
  res.writeHead(ok ? 200 : 404, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff' })
  res.end(ok ? readFileSync(file) : 'Not found')
})
await new Promise(done => server.listen(0, '127.0.0.1', done))
const base = `http://127.0.0.1:${server.address().port}`
const failures = []
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push(what) }

const options = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
const browser = await chromium.launch(options)
try {
  for (const path of ['/', '/directory', '/pricing', '/about', '/contact', '/blog', '/blog/redaction-that-holds', '/privacy', '/tools/json-formatter', '/categories/career', '/sw.js', '/robots.txt', '/theme.js']) {
    check((await fetch(base + path)).ok, `${path} is served`)
  }
  const context = await browser.newContext()
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', e => problems.push(e.message))
  page.on('console', m => { if (/Content Security Policy|Refused to/.test(m.text())) problems.push(m.text()) })
  for (const path of ['/', '/tools/json-formatter', '/tools/merge-pdf', '/tools/qr-generator', '/tools/markdown-editor']) {
    await page.goto(base + path)
    await page.waitForSelector('main h1')
    await page.waitForFunction(() => !document.querySelector('.workspace-loading'))
  }
  check(problems.length === 0, `no script or CSP errors ${problems.join(' | ')}`)

  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.goto(`${base}/tools/word-counter`)
  await page.waitForSelector('.bench textarea')
  await page.reload()
  await page.waitForSelector('.bench textarea')
  await context.setOffline(true)
  await page.reload()
  check(await page.waitForSelector('.bench textarea', { timeout: 8000 }).then(() => true, () => false), 'an opened tool reloads offline')
} finally {
  await browser.close()
  server.close()
}
if (failures.length) { console.error(`${failures.length} check(s) failed`); process.exit(1) }
