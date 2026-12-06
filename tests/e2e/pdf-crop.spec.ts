import { expect, test } from '@playwright/test'
import { PDFDocument, degrees } from 'pdf-lib'
import { readFile } from 'node:fs/promises'

test('crops one selected rotated page and exports a real PDF without uploading', async ({ page }) => {
  const original = await PDFDocument.create()
  original.addPage([200, 300]).setRotation(degrees(90))
  original.addPage([100, 200])
  const payload = Buffer.from(await original.save())
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET' && request.method() !== 'HEAD') writes.push(request.url())
  })
  await page.goto('/tools/crop-pdf')
  await expect(page.getByRole('heading', { name: 'Crop PDF', exact: true })).toBeVisible()
  await page.getByLabel('Choose a file').setInputFiles({ name: 'test.pdf', mimeType: 'application/pdf', buffer: payload })
  await page.getByLabel('Pages', { exact: true }).fill('1')
  await page.getByLabel('Top margin').fill('10')
  await page.getByRole('button', { name: 'Crop PDF', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download test-cropped.pdf' }).click()
  const saved = await download
  const filePath = await saved.path()
  expect(filePath).not.toBeNull()
  const output = await PDFDocument.load(await readFile(filePath!))
  expect(output.getPage(0).getCropBox()).toEqual({ x: 10, y: 0, width: 190, height: 300 })
  expect(output.getPage(1).getCropBox()).toEqual({ x: 0, y: 0, width: 100, height: 200 })
  expect(writes).toEqual([])
})
