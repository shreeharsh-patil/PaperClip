import { test,expect,type Page,type Download } from '@playwright/test'
import { readFile } from 'node:fs/promises'

async function fixture(page:Page,kind:'rotate'|'bg') {
  const png=await page.evaluate(kind=>{
    const c=document.createElement('canvas')
    c.width=kind==='rotate'?2:7;c.height=kind==='rotate'?3:7
    const ctx=c.getContext('2d')!
    if(kind==='rotate'){
      const colors=['#ff0000','#00ff00','#0000ff','#ffffff','#00ffff','#ffff00']
      colors.forEach((color,i)=>{ctx.fillStyle=color;ctx.fillRect(i%2,Math.floor(i/2),1,1)})
    }else{
      ctx.fillStyle='#ffffff';ctx.fillRect(0,0,7,7)
      ctx.fillStyle='#c72817';ctx.fillRect(2,2,3,3)
      ctx.fillStyle='#ffffff';ctx.fillRect(3,3,1,1)
    }
    return c.toDataURL().split(',')[1]
  },kind)
  return {name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}
}
async function inspect(page:Page,dl:Download,points:number[][]) {
  const bytes=await readFile((await dl.path())!)
  return page.evaluate(async ({base64,points})=>{
    const f=new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'})
    const img=await createImageBitmap(f);const c=document.createElement('canvas')
    c.width=img.width;c.height=img.height
    const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0);img.close()
    return {size:[c.width,c.height],pixels:points.map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data))}
  },{base64:bytes.toString('base64'),points})
}

test('rotates, mirrors and straightens a real PNG in the worker',async({page})=>{
  await page.goto('/tools/image-rotate')
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'Choose image',exact:true}).click()])
  await chooser.setFiles(await fixture(page,'rotate'))
  await expect(page.getByRole('button',{name:'Replace image',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Right 90°'}).click()
  await page.getByLabel('Flip horizontally').check()
  await page.getByRole('button',{name:'Apply transform'}).click()
  await expect(page.getByRole('img',{name:'Transformed image'})).toBeVisible()
  const [dl]=await Promise.all([page.waitForEvent('download'),page.getByRole('link',{name:'Download PNG'}).click()])
  expect(await inspect(page,dl,[[0,0],[1,0],[2,0],[0,1]])).toEqual({size:[3,2],pixels:[[255,0,0,255],[0,0,255,255],[0,255,255,255],[0,255,0,255]]})
  await page.getByLabel('Rotation angle (degrees)').fill('45')
  await expect(page.getByRole('link',{name:'Download PNG'})).toHaveCount(0)
  await page.getByRole('button',{name:'Apply transform'}).click()
  await expect(page.getByText('4 × 4 px',{exact:true})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth))
})

test('cutout exports a transparent edge without removing enclosed colors and can hand off the PNG',async({page})=>{
  await page.goto('/tools/remove-background')
  await page.getByLabel('Choose an image').setInputFiles(await fixture(page,'bg'))
  await page.getByRole('button',{name:'Remove background'}).click()
  await expect(page.getByText(/40 pixels removed/)).toBeVisible()
  const [dl]=await Promise.all([page.waitForEvent('download'),page.getByRole('link',{name:'Download PNG'}).click()])
  expect(await inspect(page,dl,[[0,0],[2,2],[3,3],[6,6]])).toEqual({size:[7,7],pixels:[[0,0,0,0],[199,40,23,255],[255,255,255,255],[0,0,0,0]]})
  await page.getByRole('button',{name:'Open in another tool'}).click()
  await expect(page.locator('.staging-panel')).toContainText('fixture-transparent.png')
  await expect(page.getByRole('link',{name:'Download PNG'})).toBeVisible()
})

test('rejects unsupported content, even when it has an image extension',async({page})=>{
  await page.goto('/tools/remove-background')
  await page.getByLabel('Choose an image').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('not a real PNG')})
  await page.getByRole('button',{name:'Remove background'}).click()
  await expect(page.getByRole('alert')).toContainText('valid PNG, JPEG or WebP')
  await expect(page.getByRole('link',{name:'Download PNG'})).toHaveCount(0)
})
