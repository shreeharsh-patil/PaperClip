import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'

const root=new URL('../apps/web/',import.meta.url)
const script=fileURLToPath(new URL('scripts/prerender.mjs',root))

async function build(t,env){
  const cwd=await mkdtemp(join(tmpdir(),'paperclip-seo-'))
  t.after(()=>rm(cwd,{force:true,recursive:true}))
  await mkdir(join(cwd,'src/seo'),{recursive:true})
  await mkdir(join(cwd,'dist/assets'),{recursive:true})
  for(const [input,output] of [['src/tools.json','src/tools.json'],['src/seo/tool-guides.json','src/seo/tool-guides.json'],['index.html','dist/index.html']]){
    await writeFile(join(cwd,output),await readFile(new URL(input,root)))
  }
  const run=spawnSync(process.execPath,[script],{cwd,env:{...env},encoding:'utf8'})
  assert.equal(run.status,0,run.stderr)
  return path=>readFile(join(cwd,'dist',path),'utf8')
}

test('production prerenders discoverable working tools and private workspace routes',async t=>{
  const read=await build(t,{VITE_PUBLIC_URL:'https://canonical.example',VERCEL_PROJECT_PRODUCTION_URL:'fallback.example',VERCEL_ENV:'production',PAPERCLIP_GOOGLE_SITE_VERIFICATION:'site-token_123'})
  const page=await read('tools/merge-pdf/index.html')
  assert.match(page,/<link rel="canonical" href="https:\/\/canonical\.example\/tools\/merge-pdf">/)
  assert.match(page,/<meta property="og:url" content="https:\/\/canonical\.example\/tools\/merge-pdf">/)
  assert.match(page,/<nav aria-label="Breadcrumb">/)
  assert.match(page,/How to use this tool/)
  assert.match(page,/Does this shrink the PDFs\?/)
  const graph=JSON.parse(page.match(/<script id="paperclip-route-data"[^>]+>(.*?)<\/script>/s)[1])['@graph']
  assert.ok(graph.some(item=>item['@type']==='BreadcrumbList'&&item.itemListElement.length===3))
  assert.doesNotMatch(page,/google-site-verification/)
  assert.match(await read('index.html'),/google-site-verification/)
  assert.match(await read('settings/index.html'),/noindex,follow/)
  const sitemap=await read('sitemap.xml')
  assert.match(sitemap,/https:\/\/canonical\.example\/tools\/merge-pdf/)
  assert.doesNotMatch(sitemap,/\/settings|\/recent|\/favorites/)
})

test('preview builds preserve production canonical but are not indexed',async t=>{
  const read=await build(t,{VERCEL_PROJECT_PRODUCTION_URL:'production.example',VERCEL_ENV:'preview'})
  const page=await read('tools/merge-pdf/index.html')
  assert.match(page,/href="https:\/\/production\.example\/tools\/merge-pdf"/)
  assert.match(page,/noindex,follow/)
  assert.match(page,/paperclip-preview/)
  await assert.rejects(()=>read('sitemap.xml'),{code:'ENOENT'})
})
