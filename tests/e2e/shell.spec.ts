import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const seen: string[] = []
  errors.set(page, seen)
  page.on('pageerror', e => seen.push(e.message))
})
test.afterEach(({ page }) => { expect(errors.get(page)).toEqual([]) })

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

for (const path of ['/', '/directory', '/categories/pdf', '/tools/json-formatter', '/pricing', '/account', '/blog', '/blog/redaction-that-holds', '/contact', '/about', '/privacy', '/support', '/settings', '/recent', '/favorites']) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${path} is accessible and fits the screen (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await page.goto(path)
      await expect(page.locator('main h1')).toHaveCount(1)
      await expect(page.locator('.workspace-loading')).toHaveCount(0)
      expect(await noOverflow(page)).toBeLessThanOrEqual(0)
      const { violations } = await new AxeBuilder({ page })
        .disableRules(['meta-viewport']) // zooming in is switched off on purpose
        .exclude('.art-contrast') // a drawing of failing contrast, hidden from assistive tech
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
      expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' | ')}`)).toEqual([])
    })
  }
}

test('search opens by keyboard, finds a tool and moves focus to it', async ({ page }) => {
  await page.goto('/')
  await page.locator('.tile').first().waitFor()
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox', { name: 'Search tools' }).fill('merge pdf')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/tools\/pdf-merge$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Merge PDF' })).toBeFocused()
})

test('search answers sums and unit conversions', async ({ page }) => {
  await page.goto('/')
  await page.locator('.tile').first().waitFor()
  await page.keyboard.press('/')
  const box = page.getByRole('combobox', { name: 'Search tools' })
  await box.fill('12*8+4')
  await expect(page.locator('.command-answer strong')).toHaveText('100')
  await box.fill('5 km to miles')
  await expect(page.locator('.command-answer strong')).toHaveText('3.106855961 mi')
})

test('directory filters live in the address and survive a reload', async ({ page }) => {
  await page.goto('/directory?q=csv')
  await expect(page.getByRole('searchbox')).toHaveValue('csv')
  const before = await page.locator('.finder-count').textContent()
  await page.getByLabel('Category').selectOption('data')
  await expect(page).toHaveURL(/category=data/)
  await expect(page.locator('.finder-count')).not.toHaveText(before!)
  const count = await page.locator('.finder-count').textContent()
  await page.reload()
  await expect(page.locator('.finder-count')).toHaveText(count!)
})

test('pinned tools persist and Erase all really erases them', async ({ page }) => {
  await page.goto('/tools/json-formatter')
  await page.getByRole('button', { name: 'Pin JSON formatter' }).click()
  await page.goto('/favorites')
  await expect(page.getByRole('link', { name: /JSON formatter/ })).toBeVisible()
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Erase all local data' }).click()
  await page.getByRole('button', { name: /Erase pins/ }).click()
  await page.reload()
  await expect(page.locator('.utility-stats strong').nth(1)).toHaveText('0')
})

test('opening a file suggests tools that accept it', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[aria-label="Open local files"]').setInputFiles({ name: 'people.csv', mimeType: 'text/csv', buffer: Buffer.from('name,age\nAda,36\n') })
  await expect(page.getByRole('heading', { name: 'What should we do with this?' })).toBeVisible()
  await page.locator('#intake-compatible-tools a').first().click()
  await expect(page).toHaveURL(/\/tools\//)
  await expect(page.locator('.intake-line')).toContainText('people.csv')
})

test('hero animation can be paused and picks a shape', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'PDF', exact: true }).first().click()
  await expect(page.locator('.hero')).toHaveAttribute('data-cat', 'pdf')
  await expect(page.getByRole('button', { name: 'Play animation' })).toBeVisible()
  await expect(page.locator('.hero-bar > a')).toHaveText('Merge PDF')
})

test('home wall filters by category', async ({ page }) => {
  await page.goto('/')
  await page.locator('.rail').getByRole('button', { name: 'Career' }).click()
  await expect(page.locator('.tile').first()).toContainText('Career')
  await page.getByRole('button', { name: 'Pinned', exact: true }).click()
  await expect(page.locator('.wall .empty-state')).toBeVisible()
})

test('contact keeps the message when the server is unreachable', async ({ page }) => {
  await page.route('**/api/feedback', r => r.abort())
  await page.goto('/contact')
  await page.getByLabel('Message').fill('The ruler is upside down')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.locator('form [role=status]')).toContainText('couldn’t be sent')
  await expect(page.getByLabel('Message')).toHaveValue('The ruler is upside down')
})

test('unknown addresses say so', async ({ page }) => {
  await page.goto('/tools/no-such-tool')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tool not found')
  await expect(page).toHaveTitle(/Tool not found/)
})

test('zooming in is blocked, zooming out is not', async ({ page }) => {
  await page.goto('/')
  await page.locator('.tile').first().waitFor()
  const blocked = await page.evaluate(() => {
    const send = (event: Event) => !document.body.dispatchEvent(event)
    const key = (key: string) => send(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }))
    const wheel = (deltaY: number, ctrlKey: boolean) => send(new WheelEvent('wheel', { deltaY, ctrlKey, bubbles: true, cancelable: true }))
    return { plus: key('+'), equals: key('='), minus: key('-'), reset: key('0'), wheelIn: wheel(-100, true), wheelOut: wheel(100, true), scroll: wheel(-100, false) }
  })
  expect(blocked).toEqual({ plus: true, equals: true, minus: false, reset: false, wheelIn: true, wheelOut: false, scroll: false })
})

test('pinching does not zoom the page', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only')
  await page.goto('/')
  await page.locator('.tile').first().waitFor()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.synthesizePinchGesture', { x: 180, y: 300, scaleFactor: 2, gestureSourceType: 'touch' })
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1)
})

test('the site still loads and refreshes when browser storage is full, and erasing leaves other sites\u2019 data alone', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await page.evaluate(() => {
    localStorage.clear()
    for (let size = 1_000_000, i = 0; size >= 1; ) {
      try { localStorage.setItem('other-site-' + i++, 'x'.repeat(size)) } catch { size = Math.floor(size / 2) }
    }
  })
  for (const path of ['/', '/tools/word-counter', '/settings']) {
    await page.goto(path)
    await page.reload()
    await expect(page.locator('h1').first()).toBeVisible()
  }
  await page.getByLabel('Appearance').selectOption('dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('alert')).toContainText('storage is full')
  await page.getByRole('button', { name: 'Erase all local data' }).click()
  await page.getByRole('button', { name: /^Erase pins/ }).click()
  expect(await page.evaluate(() => localStorage.getItem('other-site-0')?.length)).toBe(1_000_000)
  expect(errors).toEqual([])
})

test('the plain search-engine text never flashes before the app starts, but is there without JavaScript', async ({ page, browser }) => {
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/assets/*.js', async route => { await held; await route.continue() })
  await page.goto('/tools/word-counter', { waitUntil: 'commit' })
  await page.locator('.boot').waitFor()
  await expect(page.locator('.boot h1')).toBeHidden()
  release()
  await expect(page.locator('.bench')).toBeVisible()
  await expect(page.locator('.boot')).toHaveCount(0)

  const plain = await browser.newContext({ javaScriptEnabled: false })
  const reader = await plain.newPage()
  await reader.goto(new URL('/tools/word-counter', page.url()).href)
  await expect(reader.locator('h1')).toBeVisible()
  await plain.close()
})
