import {createHash} from 'node:crypto'
import {readdir,readFile,mkdir,rm,writeFile} from 'node:fs/promises'
const registry=JSON.parse(await readFile('src/tools.json','utf8'))
const html=await readFile('dist/index.html','utf8')
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const configured=process.env.VITE_PUBLIC_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://'+process.env.VERCEL_PROJECT_PRODUCTION_URL : '')
let origin
if(configured){const u=new URL(configured);if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw new Error('VITE_PUBLIC_URL must be an HTTPS origin.');origin=u.origin}
const preview=Boolean(process.env.VERCEL_ENV && process.env.VERCEL_ENV!=='production')
const verification=process.env.PAPERCLIP_GOOGLE_SITE_VERIFICATION
if(verification && !/^[A-Za-z0-9_-]+$/.test(verification))throw new Error('Invalid Search Console verification token.')
const guides=JSON.parse(await readFile('src/seo/tool-guides.json','utf8'))
const jsonLd=data=>JSON.stringify(data).replace(/</g,'\\u003c')
const content=(guide)=>guide?`<section><h2>How to use this tool</h2><ol>${guide.steps.map(step=>`<li>${esc(step)}</li>`).join('')}</ol><h2>Frequently asked questions</h2>${guide.faq.map(([question,answer])=>`<details><summary>${esc(question)}</summary><p>${esc(answer)}</p></details>`).join('')}</section>`:''
const category=[...new Set(registry.map(t=>t.category))]
const routes=[
  {path:'/',title:'Local tools',description:'A private, browser-based workspace for files, documents, data and everyday tools.',links:[...category.map(c=>({path:'/categories/'+c.toLowerCase(),name:c})),...registry.filter(t=>t.featured).map(t=>({path:'/tools/'+t.id,name:t.name}))]},
  {path:'/directory',title:'Tool directory',description:'Find a local tool by category, name or file type.',links:category.map(c=>({path:'/categories/'+c.toLowerCase(),name:c}))},
  ...category.map(c=>({path:'/categories/'+c.toLowerCase(),title:c,description:'Browse local '+c.toLowerCase()+' tools in Paperclip.',links:registry.filter(t=>t.category===c).map(t=>({path:'/tools/'+t.id,name:t.name}))})),
  ...registry.map(t=>({path:'/tools/'+t.id,title:t.name,description:guides[t.id]?.summary??t.desc,guide:guides[t.id],category:t.category,tool:true,links:registry.filter(x=>x.id!==t.id&&x.category===t.category).slice(0,4).map(x=>({path:'/tools/'+x.id,name:x.name}))})),
  {path:'/privacy',title:'Privacy',description:'Work with files on your device. Paperclip does not upload your file contents.',links:[]},
  ...['recent','favorites','settings'].map(s=>({path:'/'+s,title:s[0].toUpperCase()+s.slice(1),description:'Manage your local Paperclip workspace.',noindex:true,links:[]})),
]
for(const r of routes){
 const title=esc(r.title)+' · Paperclip'
 const canonical=origin?origin+r.path:null
 const noindex=preview||r.noindex
 const crumbs=r.tool?[{name:'Paperclip',path:'/'},{name:r.category,path:'/categories/'+r.category.toLowerCase()},{name:r.title,path:r.path}]:[]
 const trail=crumbs.length?`<nav aria-label="Breadcrumb"><ol>${crumbs.map((c,i)=>i===crumbs.length-1?`<li aria-current="page">${esc(c.name)}</li>`:`<li><a href="${esc(c.path)}">${esc(c.name)}</a></li>`).join('')}</ol></nav>`:'<nav aria-label="Site"><a href="/">Paperclip</a></nav>'
 const links=r.links.map(l=>`<li><a href="${esc(l.path)}">${esc(l.name)}</a></li>`).join('')
 const fallback=`<main>${trail}<h1>${esc(r.title)}</h1><p>${esc(r.description)}</p>${content(r.guide)}${links?`${r.tool?'<h2>Related tools</h2>':''}<ul>${links}</ul>`:''}<noscript>Paperclip uses JavaScript to process files locally on your device.</noscript></main>`
 const data=r.tool?jsonLd({'@context':'https://schema.org','@graph':[{'@type':'SoftwareApplication',name:r.title,description:r.description,applicationCategory:'UtilitiesApplication',operatingSystem:'Web browser',offers:{'@type':'Offer',price:0,priceCurrency:'USD'},...(canonical?{url:canonical}:{})},...(canonical?[{'@type':'BreadcrumbList',itemListElement:crumbs.map((c,i)=>({'@type':'ListItem',position:i+1,name:c.name,item:origin+c.path}))}]:[])]}):''
 const result=html.replace(/<title>.*?<\/title>/s,()=>`<title>${title}</title>`)
  .replace(/(<meta name="description" content=")[^"]*/,(_m,prefix)=>prefix+esc(r.description))
  .replace(/(<meta property="og:title" content=")[^"]*/,(_m,prefix)=>prefix+title)
  .replace(/(<meta property="og:description" content=")[^"]*/,(_m,prefix)=>prefix+esc(r.description))
  .replace('</head>',()=>`${origin?`<meta name="paperclip-public-origin" content="${esc(origin)}">`:''}${canonical?`<link rel="canonical" href="${esc(canonical)}"><meta property="og:url" content="${esc(canonical)}">`:''}${preview?'<meta name="paperclip-preview" content="1">':''}${noindex?'<meta name="robots" content="noindex,follow">':''}${verification&&origin&&!preview&&r.path==='/'?`<meta name="google-site-verification" content="${esc(verification)}">`:''}${data?`<script id="paperclip-route-data" data-route="${esc(r.path)}" type="application/ld+json">${data}</script>`:''}</head>`)
  .replace(/<div id="root">.*?<\/div>/s,()=>`<div id="root">${fallback}</div>`)
 const dir='dist'+(r.path==='/'?'':r.path);await mkdir(dir,{recursive:true});await writeFile(dir+'/index.html',result)
}
const publicRoutes=routes.filter(r=>!r.noindex)
if(origin&&!preview)await writeFile('dist/sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${publicRoutes.map(r=>`<url><loc>${esc(origin+r.path)}</loc></url>`).join('')}</urlset>\n`)
else await rm('dist/sitemap.xml',{force:true})
await writeFile('dist/robots.txt',`User-agent: *\nAllow: /\n${origin&&!preview?`Sitemap: ${origin}/sitemap.xml\n`:''}`)
const filenames=await readdir('dist/assets')
const core=(html.match(/(?:src|href)="\/assets\/[^"]+"/g)||[]).map(m=>m.split('"')[1])
const rev=createHash('sha256').update(filenames.sort().join()+'|'+routes.map(r=>r.path).join()).digest('hex').slice(0,12)
await writeFile('dist/sw.js',`const CACHE = 'paperclip-${rev}';
const local = new Set(${JSON.stringify([...routes.flatMap(r=>r.path==='/'?['/']:[r.path,r.path+'/']),'/paperclip.svg',...filenames.map(s=>'/assets/'+s)])});
const core = ${JSON.stringify(['/', '/paperclip.svg',...core])};
self.addEventListener('install', e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(core))));
self.addEventListener('activate', e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('paperclip-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch', e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==self.location.origin||u.search||!local.has(u.pathname)) return;
 e.respondWith((async()=>{
  const c=await caches.open(CACHE);
  const found=await c.match(e.request);
  if(found&&u.pathname.startsWith('/assets/'))return found;
  try {
   const fresh=await fetch(e.request);
   if(fresh.ok && fresh.type==='basic')await c.put(e.request,fresh.clone());
   return fresh;
  } catch(err){
   if(found)return found;
   if(e.request.mode==='navigate'){const home=await c.match('/');if(home)return home;}
   throw err;
  }
 })());
});
`)
console.log(`Prerendered ${routes.length} routes${origin&&!preview?' and generated sitemap':''}.`)
