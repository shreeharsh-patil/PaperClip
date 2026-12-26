import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

type Tool = { id: string; engine: string }
const tools = (JSON.parse(readFileSync('apps/web/src/tools.json', 'utf8')) as Tool[]).filter(t => !t.id.startsWith('_'))
const engines = [...new Set(tools.map(t => t.engine))]

for (const engine of engines) {
  test(`every ${engine} tool opens cleanly`, async ({ page }) => {
    const mine = tools.filter(t => t.engine === engine)
    test.setTimeout(20_000 + mine.length * 4_000)
    const problems: string[] = []
    let at = ''
    page.on('pageerror', e => problems.push(`${at}: ${e.message}`))
    for (const { id } of mine) {
      at = id
      await page.goto(`/tools/${id}`)
      await expect(page.locator('.bench'), id).toBeVisible()
      await expect(page.locator('.workspace-loading'), id).toHaveCount(0)
      const state = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        crashed: Boolean(document.querySelector('.tool-crash')),
        controls: document.querySelectorAll('.bench :is(input, select, textarea, button), .bench [data-every-key]').length,
        unnamed: [...document.querySelectorAll<HTMLInputElement>('.bench :is(input:not([type=hidden]):not([hidden]), select, textarea)')]
          .filter(x => !x.labels?.length && !x.getAttribute('aria-label') && !x.getAttribute('aria-labelledby')).length,
      }))
      if (state.over > 0) problems.push(`${id}: page is ${state.over}px too wide`)
      if (state.crashed) problems.push(`${id}: crashed`)
      if (!state.controls) problems.push(`${id}: nothing to use`)
      if (state.unnamed) problems.push(`${id}: ${state.unnamed} unlabelled controls`)
    }
    expect(problems).toEqual([])
  })
}

test('word counter counts', async ({ page }) => {
  await page.goto('/tools/word-counter')
  await page.locator('.bench textarea').first().fill('one two three')
  await expect(page.locator('.bench')).toContainText(/3/)
})

test('typing over several selected lines in the code editor leaves only the new text', async ({ page }) => {
  await page.goto('/tools/json-formatter')
  const editor = page.locator('.bench .cm-content').first()
  await editor.click()
  await editor.fill('{\n  "a": 1\n}')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('7')
  await expect(editor.locator('.cm-line')).toHaveCount(1)
  await expect(editor).toHaveText('7')
  await page.keyboard.press('Control+z')
  await expect(editor.locator('.cm-line')).toHaveCount(3)
})

test('the keyboard tester receives keys the site normally uses as shortcuts', async ({ page }) => {
  await page.goto('/tools/keyboard-tester')
  await page.locator('[data-every-key]').waitFor()
  await page.keyboard.press('/')
  await expect(page.locator('.bench')).toContainText('Slash')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
