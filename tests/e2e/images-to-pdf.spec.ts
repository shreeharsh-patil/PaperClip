import { test, expect } from '@playwright/test'
import { PDFDocument, PDFName } from 'pdf-lib'
import { readFile } from 'node:fs/promises'

test('Images to PDF creates ordered landscape and portrait pages from local images',async({page})=>{
  await page.goto('/')
  const images=await page.evaluate(()=>{
    return ([[120,60,'png'],[60,120,'jpeg'],[95,95,'webp']] as const).map(([w,h,format])=>{
      const c=document.createElement('canvas');c.width=w;c.height=h
      const ctx=c.getContext('2d')!;ctx.fillStyle=w>h?'#164cb0':'#ef7824';ctx.fillRect(0,0,w,h)
      return {format,bytes:c.toDataURL('image/'+format).split(',')[1]}
    })
  })
  await page.locator('input[aria-label="Stage local files"]').setInputFiles(images.map((image,i)=>({name:`sample-${i}.${image.format}`,mimeType:'image/'+image.format,buffer:Buffer.from(image.bytes,'base64')})))
  await page.getByRole('region',{name:'File intake'}).getByRole('link',{name:'Images to PDF',exact:true}).click()
  const panel=page.getByRole('region',{name:'Images to PDF workspace'})
  await panel.getByLabel('Paper size').selectOption('Letter')
  await panel.getByRole('button',{name:'Move image 2 up'}).click()
  await panel.getByRole('button',{name:'Create PDF'}).click()
  const download=page.waitForEvent('download')
  await panel.getByRole('link',{name:'Download PDF'}).click()
  const output=await PDFDocument.load(await readFile((await (await download).path())!))
  const pages=output.getPages()
  expect(pages.map(p=>[p.getWidth(),p.getHeight()])).toEqual([[612,792],[792,612],[612,792]])
  for(const p of pages) expect(p.node.Resources()?.lookup(PDFName.XObject)).toBeTruthy()
  await expect(page.evaluate(()=>document.documentElement.scrollWidth)).resolves.toBeLessThanOrEqual(await page.evaluate(()=>innerWidth))
})
