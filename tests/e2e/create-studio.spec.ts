import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

test('Create studio tools persist drafts, update live previews, and compute new formulas', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))

  // 1. Word Editor: title, entity-safe content, reload persistence
  await page.goto('/tools/word-editor')
  await page.getByLabel('Document title').fill('Q4 Launch Brief')
  await page.getByRole('button', { name: 'Markdown', exact: true }).click()
  await page.getByRole('textbox', { name: 'Document content (Markdown supported)' }).fill('R&D & "Launch" `<alpha>` ready.')
  await expect(page.locator('.pc-doc-preview')).toContainText('Q4 Launch Brief')
  await expect(page.locator('.pc-doc-preview')).toContainText('R&D & "Launch" <alpha> ready.')
  await expect(page.locator('.pc-doc-stats')).toContainText('8 words')
  await page.reload()
  await expect(page.getByLabel('Document title')).toHaveValue('Q4 Launch Brief')
  await page.getByRole('button', { name: 'Reset sample' }).click()
  await expect(page.getByLabel('Document title')).toHaveValue('Paperclip Document')

  // 2. Spreadsheet Editor: IF (lazy) + draft persistence
  await page.goto('/tools/spreadsheet-editor')
  const formulaBar = page.getByLabel(/Formula bar for/)
  await formulaBar.fill('=IF(1>2, 1/0, 42)')
  await expect(page.locator('.pc-sheet-eval')).toContainText('42')
  await page.getByLabel('Workbook file name').fill('budget-test')
  await page.reload()
  await expect(page.getByLabel('Workbook file name')).toHaveValue('budget-test')
  await page.getByRole('button', { name: 'Reset sample' }).click()

  // 3. Presentation Editor: live slide edit & Create nav
  await page.goto('/tools/presentation-editor')
  await page.getByLabel('Slide title').fill('Paperclip Keynote')
  await expect(page.locator('.pc-slide-preview')).toContainText('Paperclip Keynote')

  // 4. Document Templates: category filter & card load
  await page.goto('/tools/document-templates')
  await expect(page.locator('.pc-tpl-card').first()).toBeVisible()

  // 5. Letter Generator: live paper preview
  await page.goto('/tools/letter-generator')
  await page.getByLabel('Subject').fill('Welcome aboard')
  await expect(page.locator('.pc-letter-paper')).toContainText('Welcome aboard')

  // 6. Invoice Generator: live sandboxed iframe preview + draft persistence + axe check
  await page.goto('/tools/invoice-generator')
  await page.getByLabel('Invoice number').fill('INV-2026-99')
  await expect(page.locator('iframe.pc-doc-frame')).toHaveAttribute('sandbox', '')
  const invSrc = await page.locator('iframe.pc-doc-frame').getAttribute('srcdoc')
  expect(invSrc).toContain('INV-2026-99')
  await page.reload()
  await expect(page.getByLabel('Invoice number')).toHaveValue('INV-2026-99')
  const invAxe = await new AxeBuilder({ page }).disableRules(['meta-viewport']).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(invAxe.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' | ')}`)).toEqual([])

  // 7. Resume Builder: template switcher, accent color, live preview + persistence + axe check
  await page.goto('/tools/resume-builder')
  await page.getByRole('button', { name: 'Modern', exact: true }).click()
  await page.getByRole('button', { name: 'Cobalt', exact: true }).click()
  await page.getByLabel('Full name').fill('Maya Lin')
  const resSrc = await page.locator('iframe.pc-doc-frame').getAttribute('srcdoc')
  expect(resSrc).toContain('Maya Lin')
  expect(resSrc).toContain('#1746d1')
  await page.reload()
  await expect(page.getByLabel('Full name')).toHaveValue('Maya Lin')
  const resAxe = await new AxeBuilder({ page }).disableRules(['meta-viewport']).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(resAxe.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' | ')}`)).toEqual([])

  // 8. Document Scanner: live preview & page reorder
  await page.goto('/tools/document-scanner')
  const png1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAACXBIWXMAAAsTAAALEwEAmpwYAAAAEklEQVR42mP8z8AARAwMDAwMABQAAQFR1dQ5AAAAAElFTkSuQmCC', 'base64')
  await page.getByLabel('Choose document photo(s)').setInputFiles([
    { name: 'page-a.png', mimeType: 'image/png', buffer: png1 },
    { name: 'page-b.png', mimeType: 'image/png', buffer: png1 },
  ])
  await expect(page.locator('.pc-scan-list li')).toHaveCount(2)
  await expect(page.locator('img[alt*="Live scan preview"]')).toBeVisible()
  await page.getByRole('button', { name: 'Move page 2 up' }).click()
  await expect(page.locator('.pc-scan-list li').first()).toContainText('page-b.png')

  // 9. Markdown Editor: inline confirmation instead of blocking window.confirm
  await page.goto('/tools/markdown-editor')
  await page.getByLabel('Save drafts in this browser').check()
  const mdEditor = page.locator('.bench textarea, .bench .cm-content').first()
  await mdEditor.click()
  await page.keyboard.type('Draft line')
  await expect(page.getByRole('button', { name: 'Delete draft' })).toBeVisible()
  await page.getByRole('button', { name: 'Delete draft' }).click()
  await expect(page.getByText('Delete saved draft?')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Delete draft' })).toBeVisible()

  expect(errors).toEqual([])
})
