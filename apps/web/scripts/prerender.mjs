import {createHash} from 'node:crypto'
import {readdir,readFile,mkdir,writeFile} from 'node:fs/promises'
const registry=JSON.parse(await readFile('src/tools.json','utf8'))
const html=await readFile('dist/index.html','utf8')
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const configured=process.env.VITE_PUBLIC_URL
let origin
if(configured){const u=new URL(configured);if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw new Error('VITE_PUBLIC_URL must be an HTTPS origin.');origin=u.origin}
const category=[...new Set(registry.map(t=>t.category))]
const routes=[
  {path:'/',title:'Local tools',description:'A private, browser-based workspace for files, documents, data and everyday tools.',links:[...category.map(c=>({path:'/categories/'+c.toLowerCase(),name:c})),...registry.filter(t=>t.featured).map(t=>({path:'/tools/'+t.id,name:t.name}))]},
  {path:'/directory',title:'Tool directory',description:'Find a local tool by category, name or file type.',links:category.map(c=>({path:'/categories/'+c.toLowerCase(),name:c}))},
  ...category.map(c=>({path:'/categories/'+c.toLowerCase(),title:c,description:'Browse local '+c.toLowerCase()+' tools in Paperclip.',links:registry.filter(t=>t.category===c).map(t=>({path:'/tools/'+t.id,name:t.name}))})),
  ...registry.map(t=>({path:'/tools/'+t.id,title:t.name,description:t.desc,tool:true,links:registry.filter(x=>x.id!==t.id&&x.category===t.category).slice(0,4).map(x=>({path:'/tools/'+x.id,name:x.name}))})),
  {path:'/privacy',title:'Privacy',description:'Work with files on your device. Paperclip does not upload your file contents.',links:[]},
  ...['recent','favorites','settings'].map(s=>({path:'/'+s,title:s[0].toUpperCase()+s.slice(1),description:'Manage your local Paperclip workspace.',noindex:true,links:[]})),
]
for(const r of routes){
 const title=esc(r.title)+' · Paperclip'
 const canonical=origin?origin+r.path:null
 const links=r.links.map(l=>`<li><a href="${esc(l.path)}">${esc(l.name)}</a></li>`).join('')
 const fallback=`<main><nav><a href="/">Paperclip</a></nav><h1>${esc(r.title)}</h1><p>${esc(r.description)}</p>${links?`<ul>${links}</ul>`:''}<noscript>Paperclip uses JavaScript to process files locally on your device.</noscript></main>`
 const data=r.tool?JSON.stringify({'@context':'https://schema.org','@type':'SoftwareApplication',name:r.title,description:r.description,applicationCategory:'UtilitiesApplication',operatingSystem:'Web browser',offers:{'@type':'Offer',price:0,priceCurrency:'USD'},...(canonical?{url:canonical}:{})}).replace(/</g,'\\u003c'):''
 const result=html.replace(/<title>.*?<\/title>/s,`<title>${title}</title>`)
  .replace(/(<meta name="description" content=")[^"]*/, '$1'+esc(r.description))
  .replace(/(<meta property="og:title" content=")[^"]*/, '$1'+title)
  .replace(/(<meta property="og:description" content=")[^"]*/, '$1'+esc(r.description))
  .replace('</head>',`${canonical?`<link rel="canonical" href="${esc(canonical)}"><meta property="og:url" content="${esc(canonical)}">`:''}${r.noindex?'<meta name="robots" content="noindex">':''}${data?`<script type="application/ld+json">${data}</script>`:''}</head>`)
  .replace(/<div id="root">.*?<\/div>/s,`<div id="root">${fallback}</div>`)
 const dir='dist'+(r.path==='/'?'':r.path);await mkdir(dir,{recursive:true});await writeFile(dir+'/index.html',result)
}
const publicRoutes=routes.filter(r=>!r.noindex)
if(origin)await writeFile('dist/sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${publicRoutes.map(r=>`<url><loc>${esc(origin+r.path)}</loc></url>`).join('')}</urlset>\n`)
await writeFile('dist/robots.txt',`User-agent: *\nAllow: /\nDisallow: /recent\nDisallow: /favorites\nDisallow: /settings\n${origin?`Sitemap: ${origin}/sitemap.xml\n`:''}`)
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
console.log(`Prerendered ${routes.length} routes${origin?' and generated sitemap':''}.`)
