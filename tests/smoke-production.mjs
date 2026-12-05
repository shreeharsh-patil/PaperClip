import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve,extname } from 'node:path'
import { chromium } from 'playwright'
import { PDFDocument, rgb } from 'pdf-lib'

const dist=resolve('apps/web/dist')
const headers=(await readFile(resolve(dist,'_headers'),'utf8')).split('\n').slice(1,5).filter(x=>x.includes(': ')).map(x=>x.trim().split(/: (.*)/s).slice(0,2))
const ext={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.xml':'application/xml','.svg':'image/svg+xml','.woff2':'font/woff2'}
const server=createServer(async (req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname)
    const rel=pathname.replace(/^\/+/, '').replace(/\/$/,'')
    const path=resolve(dist,extname(rel)?rel:rel+'/index.html'.replace(/^\//,rel?'/':''))
    if(!path.startsWith(dist+'/')){res.writeHead(404);res.end();return}
    const contents=await readFile(path)
    for(const [k,v] of headers)res.setHeader(k,v)
    res.setHeader('Content-Type',ext[extname(path)]??'application/octet-stream')
    res.end(contents)
  }catch{res.writeHead(404);res.end()}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
  const staticHtml=await (await fetch(origin+'/tools/word-counter')).text()
  assert.match(staticHtml,/<h1>Word counter<\/h1>/)
  assert.match(staticHtml,/<title>Word counter · Paperclip<\/title>/)
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})
  const ctx=await browser.newContext()
  const p=await ctx.newPage()
  const errors=[]
  const external=[]
  p.on('request',r=>{if(!r.url().startsWith(origin)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))external.push(r.url())})
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto(origin)
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000})
  await p.goto(origin+'/tools/pdf-viewer')
  const pdf=await PDFDocument.create()
  pdf.addPage([80,64]).drawRectangle({x:0,y:0,width:80,height:64,color:rgb(0,0.5,1)})
  await p.getByLabel('Choose a PDF').setInputFiles({name:'smoke.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())})
  await p.waitForFunction(()=>document.querySelector('canvas[aria-label="Rendered PDF page 1"]')?.getAttribute('width')==='80')
  await p.goto(origin+'/tools/csv-analyzer')
  await p.getByRole('button',{name:'Load example'}).click()
  await p.getByLabel('Count as missing').selectOption('markers')
  await p.getByRole('button',{name:'Analyze columns'}).click()
  await p.getByRole('cell',{name:'Number',exact:true}).waitFor()
  const renderChart=async()=>{
    await p.goto(origin+'/tools/csv-chart')
    await p.getByRole('button',{name:'Load example'}).click()
    await p.getByRole('button',{name:'Build chart'}).click()
    await p.waitForFunction(()=>document.querySelector('.csv-chart-image')?.naturalWidth===720)
    const download=p.waitForEvent('download')
    await p.getByRole('button',{name:'Download SVG chart'}).click()
    assert.match(await readFile(await (await download).path(),'utf8'),/<svg.*Revenue by Region/)
  }
  await renderChart()
  const fixture = await p.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=3;canvas.height=3
    const context=canvas.getContext('2d')
    context.fillStyle='#ffffff';context.fillRect(0,0,3,3)
    context.fillStyle='#0048d8';context.fillRect(1,1,1,1)
    return canvas.toDataURL().split(',')[1]
  })
  const renderCutout=async()=>{
    await p.goto(origin+'/tools/remove-background')
    await p.getByLabel('Choose an image').setInputFiles({name:'smoke.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')})
    await p.getByRole('button',{name:'Remove background',exact:true}).click()
    await p.getByText(/8 pixels removed/).waitFor()
    await p.getByRole('link',{name:'Download PNG'}).waitFor()
  }
  const renderScreenshot=async()=>{
    await p.goto(origin+'/tools/screenshot-studio')
    await p.getByLabel('Choose a screenshot').setInputFiles({name:'smoke.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')})
    await p.getByText('101 × 133 PX',{exact:true}).waitFor()
    await p.getByRole('button',{name:'Prepare PNG'}).click()
    const download=p.waitForEvent('download')
    await p.getByRole('link',{name:'Download PNG'}).click()
    const png=await readFile(await (await download).path())
    assert.equal(png.readUInt32BE(16),101)
    assert.equal(png.readUInt32BE(20),133)
  }
  await renderScreenshot()
  await renderCutout()
  await p.goto(origin+'/tools/word-counter')
  await p.getByLabel('Input text').fill('online first')
  await ctx.setOffline(true)
  await p.reload()
  await p.getByLabel('Input text').fill('offline words still count')
  const result=await p.getByRole('status').filter({hasText:'Words'}).innerText()
  assert.match(result,/4\s*Words/)
  await p.goto(origin+'/tools/csv-analyzer')
  await p.getByRole('button',{name:'Load example'}).click()
  await p.getByLabel('Count as missing').selectOption('markers')
  await p.getByRole('button',{name:'Analyze columns'}).click()
  await p.getByRole('cell',{name:'Number',exact:true}).waitFor()
  await renderCutout()
  await renderChart()
  await renderScreenshot()
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('Production HTML, CSP-safe PDF, CSV and raster workers, service-worker control, and cached offline tools verified.')
}finally{
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
