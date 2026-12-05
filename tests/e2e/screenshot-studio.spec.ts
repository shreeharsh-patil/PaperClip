import {test,expect,type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'

async function fixture(page:Page){
 const png=await page.evaluate(()=>{
   const c=document.createElement('canvas');c.width=120;c.height=60
   const g=c.getContext('2d')!;g.fillStyle='#d62d24';g.fillRect(0,0,60,60);g.fillStyle='#1572ab';g.fillRect(60,0,60,60)
   return c.toDataURL().split(',')[1]
 })
 return {name:'two-colors.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}
}
test('composes actual transparent and solid pixels, exports PNG, and stages it locally',async({page,baseURL})=>{
 const outside:string[]=[]
 page.on('request',r=>{if(!r.url().startsWith(baseURL!+'/')&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))outside.push(r.url())})
 await page.goto('/tools/screenshot-studio')
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'Choose screenshot'}).click()])
 await chooser.setFiles(await fixture(page))
 await expect(page.getByText('218 × 190 PX')).toBeVisible()
 await page.getByLabel('Frame',{exact:true}).selectOption('image')
 await page.getByLabel('Background',{exact:true}).selectOption('transparent')
 await page.getByRole('slider',{name:'Shadow'}).fill('0')
 await page.getByRole('slider',{name:'Corner radius'}).fill('0')
 await page.getByRole('slider',{name:'Padding'}).fill('10')
 await expect(page.getByText('140 × 80 PX')).toBeVisible()
 await page.getByRole('button',{name:'Prepare PNG'}).click()
 const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('link',{name:'Download PNG'}).click()])
 expect(download.suggestedFilename()).toBe('two-colors-framed.png')
 const bytes=await readFile((await download.path())!)
 const decoded=await page.evaluate(async base64=>{
   const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}))
   const c=document.createElement('canvas');c.width=img.width;c.height=img.height
   const g=c.getContext('2d')!;g.drawImage(img,0,0);img.close()
   return {size:[c.width,c.height],pixels:[[0,0],[10,12],[129,60],[130,60]].map(([x,y])=>Array.from(g.getImageData(x,y,1,1).data))}
 },bytes.toString('base64'))
 expect(decoded).toEqual({size:[140,80],pixels:[[0,0,0,0],[214,45,36,255],[21,114,171,255],[0,0,0,0]]})
 await page.getByRole('button',{name:'Use in another tool'}).click()
 await expect(page.locator('.staging-panel')).toContainText('two-colors-framed.png')
 expect(outside).toEqual([])
})

test('supports custom dimensions, recovery and keyboard-friendly controls',async({page,isMobile})=>{
 if(isMobile)await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
 await page.goto('/tools/screenshot-studio')
 await page.getByLabel('Choose a screenshot').setInputFiles({name:'wrong.png',mimeType:'image/png',buffer:Buffer.from('not a png')})
 await expect(page.getByRole('alert')).toContainText('valid PNG')
 await page.getByLabel('Choose a screenshot').setInputFiles(await fixture(page))
 await page.getByLabel('Canvas size').selectOption('custom')
 await page.getByLabel('Width (px)').fill('90')
 await expect(page.getByRole('alert')).toContainText('Reduce padding')
 await expect(page.getByRole('button',{name:'Prepare PNG'})).toBeDisabled()
 await page.getByLabel('Width (px)').fill('2048')
 await page.getByLabel('Height (px)').fill('1200')
 await expect(page.getByText('2048 × 1200 PX')).toBeVisible()
 await expect(page.getByRole('img',{name:'Framed screenshot preview'})).toBeVisible()
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth))
 const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()
 expect(results.violations.map(v=>({id:v.id,nodes:v.nodes.map(x=>x.target)}))).toEqual([])
 await page.getByRole('button',{name:'Reset',exact:true}).click()
 await expect(page.getByText('218 × 190 PX')).toBeVisible()
 await page.getByRole('button',{name:'Clear screenshot'}).click()
 await expect(page.getByRole('button',{name:'Prepare PNG'})).toBeDisabled()
})
