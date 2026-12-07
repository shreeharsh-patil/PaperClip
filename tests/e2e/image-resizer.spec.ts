import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

async function png(page: Page) {
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 12
    canvas.height = 8
    const context = canvas.getContext('2d')!
    context.fillStyle = '#345bd0'
    context.fillRect(0, 0, 12, 8)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  return Buffer.from(encoded, 'base64')
}

test('keeps a target typed during file inspection and exports the expected PNG', async ({ page }) => {
  await page.addInitScript(() => {
    const original = File.prototype.arrayBuffer
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    document.addEventListener('paperclip:test-release-image-read', () => release(), { once: true })
    File.prototype.arrayBuffer = async function () {
      if (this.name === 'slow-photo.png') await gate
      return original.call(this)
    }
  })
  await page.goto('/tools/resize-image')
  const resizer = page.getByRole('region', { name: 'Resize image', exact: true })
  const source = resizer.getByLabel('Choose a file')
  const width = resizer.getByRole('spinbutton', { name: 'Width (px)' })
  const height = resizer.getByRole('spinbutton', { name: 'Height (px)' })
  await source.setInputFiles({ name: 'slow-photo.png', mimeType: 'image/png', buffer: await png(page) })
  await width.fill('6')
  await page.evaluate(() => document.dispatchEvent(new Event('paperclip:test-release-image-read')))
  await expect(resizer.getByText('Stored dimensions: 12 × 8 px')).toBeVisible()
  await expect(width).toHaveValue('6')
  await expect(height).toHaveValue('')
  await resizer.getByRole('button', { name: 'Resize image', exact: true }).click()
  const link = resizer.getByRole('link', { name: 'Download slow-photo-resize.png' })
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
  const bytes = await readFile((await download.path())!)
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([6, 4])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth))
})

test('does not offer a download for a PNG with a valid header and missing pixels', async ({ page }) => {
  await page.goto('/tools/resize-image')
  const resizer = page.getByRole('region', { name: 'Resize image', exact: true })
  const buffer = (await png(page)).subarray(0, 33)
  await resizer.getByLabel('Choose a file').setInputFiles({ name: 'truncated.png', mimeType: 'image/png', buffer })
  await expect(resizer.getByText('Stored dimensions: 12 × 8 px')).toBeVisible()
  await resizer.getByRole('spinbutton', { name: 'Height (px)' }).fill('4')
  await resizer.getByRole('button', { name: 'Resize image', exact: true }).click()
  await expect(resizer.getByRole('alert')).toContainText('The browser could not decode this image.')
  await expect(resizer.getByRole('link', { name: /download/i })).toHaveCount(0)
})
