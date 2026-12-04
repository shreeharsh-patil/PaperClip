import { test,expect } from '@playwright/test'
import { PDFDocument,degrees } from 'pdf-lib'
import { readFile } from 'node:fs/promises'

test('PDF Studio exports organized pages with independent rotation and baked visible notes',async({page})=>{
  const first=await PDFDocument.create()
  first.addPage([200,350]).drawText('FIRST')
  first.addPage([350,450]).drawText('KEEP')
  const second=await PDFDocument.create()
  const p=second.addPage([470,620])
  p.drawText('SECOND');p.setRotation(degrees(90))
  await page.goto('/')
  await page.locator('input[aria-label="Stage local files"]').setInputFiles([
    {name:'first.pdf',mimeType:'application/pdf',buffer:Buffer.from(await first.save())},
    {name:'second.pdf',mimeType:'application/pdf',buffer:Buffer.from(await second.save())},
  ])
  await page.getByRole('region',{name:'File intake'}).getByRole('link',{name:'PDF Studio',exact:true}).click()
  const workspace=page.getByRole('region',{name:'PDF Studio workspace'})
  const order=workspace.getByRole('list',{name:'Output page order'})
  await expect(order.getByRole('listitem')).toHaveCount(3)
  await workspace.getByRole('button',{name:'Delete page',exact:true}).click()
  await workspace.getByRole('button',{name:/second.pdf/}).click()
  await workspace.getByRole('button',{name:'Move up',exact:true}).click()
  await workspace.getByRole('button',{name:'Duplicate page',exact:true}).click()
  await workspace.getByRole('button',{name:'Rotate 90°',exact:true}).click()
  await workspace.getByLabel('Text to place').fill('PAPERCLIP FIXTURE')
  await workspace.getByRole('button',{name:'Apply text',exact:true}).click()
  await expect(workspace.getByRole('img',{name:'Preview of output page 2'})).toBeVisible()
  await expect(page.evaluate(()=>document.documentElement.scrollWidth)).resolves.toBeLessThanOrEqual(await page.evaluate(()=>innerWidth))
  await workspace.getByRole('button',{name:'Export PDF',exact:true}).click()
  const download=page.waitForEvent('download')
  await workspace.getByRole('link',{name:'Download organized PDF'}).click()
  const output=await readFile((await (await download).path())!)
  const inspected=await PDFDocument.load(output)
  expect(inspected.getPages().map(p=>[p.getWidth(),p.getRotation().angle])).toEqual([[470,90],[470,180],[350,0]])
  // Reopen the exported bytes through the existing reader, not the Studio state.
  await page.goto('/tools/pdf-viewer')
  await page.getByLabel('Choose a PDF').setInputFiles({name:'result.pdf',mimeType:'application/pdf',buffer:output})
  await page.getByLabel('Find text').fill('PAPERCLIP FIXTURE')
  await page.getByRole('button',{name:'Find',exact:true}).click()
  await expect(page.getByRole('button',{name:'Page 2',exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Page 1',exact:true})).toHaveCount(0)
})
