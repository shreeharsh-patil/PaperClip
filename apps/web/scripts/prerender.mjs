import { createHash } from 'node:crypto'
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises'
import { createToolRoutes } from '../src/tool-routes.ts'
import { buildToolGuide, SEO_SHORTCUT_ROUTES } from '../src/seo/tool-guides.ts'
import { NOTES } from '../src/notes.ts'

const registry = JSON.parse(await readFile('src/tools.json', 'utf8'))
const toolRoutes = createToolRoutes(registry)
const html = await readFile('dist/index.html', 'utf8')
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const configured = process.env.VITE_PUBLIC_URL
const gscCode = process.env.VITE_GSC_VERIFICATION?.trim()
let origin
if (configured) {
  const u = new URL(configured)
  if (u.protocol !== 'https:' || u.pathname !== '/' || u.search || u.hash || u.username || u.password) {
    throw new Error('VITE_PUBLIC_URL must be an HTTPS origin.')
  }
  origin = u.origin
}

const category = [...new Set(registry.map(t => t.category))]
const shortcutTargets = new Map(SEO_SHORTCUT_ROUTES.map(r => [r.to.replace('/tools/', ''), r.from]))

const routes = [
  {
    path: '/',
    title: `Paperclip: ${registry.length} browser tools`,
    rawTitle: true,
    description: `${registry.length} free tools for PDFs, images, documents, data and code. They run in your browser, so files stay on your device.`,
    links: [...category.map(c => ({ path: '/categories/' + c.toLowerCase(), name: c })), ...registry.filter(t => t.featured).map(t => ({ path: toolRoutes.path(t), name: t.name }))],
    home: true,
  },
  {
    path: '/directory',
    title: 'Tool directory',
    description: `Browse all ${registry.length} local browser tools in Paperclip by category, name, or file type.`,
    links: category.map(c => ({ path: '/categories/' + c.toLowerCase(), name: c })),
  },
  {
    path: '/pricing',
    title: 'Pricing — Free, Pro & Business',
    description: 'Every tool is free and needs no account. See what the paid Pro and Business plans add.',
    links: [{ path: '/directory', name: 'Browse tools' }, { path: '/privacy', name: 'Privacy' }],
  },
  {
    path: '/support',
    title: 'Support Paperclip',
    description: 'Support independent, privacy-first browser utilities.',
    links: [{ path: '/directory', name: 'Browse tools' }, { path: '/pricing', name: 'Pricing' }],
  },
  ...category.map(c => ({
    path: '/categories/' + c.toLowerCase(),
    title: `${c} Tools`,
    description: `Browse local ${c.toLowerCase()} tools in Paperclip. Processed directly in your browser with zero uploads.`,
    links: registry.filter(t => t.category === c).map(t => ({ path: toolRoutes.path(t), name: t.name })),
  })),
  ...registry.flatMap(t => {
    const paths = [...new Set(['/tools/' + t.id, toolRoutes.path(t), ...(shortcutTargets.get(t.id) ? [shortcutTargets.get(t.id)] : [])])]
    const guide = buildToolGuide(t)
    return paths.map(path => ({
      path,
      canonicalPath: toolRoutes.path(t),
      title: t.name,
      category: t.category,
      description: t.desc,
      tool: true,
      guide,
      links: registry.filter(x => x.id !== t.id && x.category === t.category).slice(0, 4).map(x => ({ path: toolRoutes.path(x), name: x.name })),
    }))
  }),
  {
    path: '/privacy',
    title: 'Privacy & Zero-Upload Architecture',
    description: 'Work with files on your device. Paperclip processes files locally and does not upload document contents.',
    links: [{ path: '/directory', name: 'Browse tools' }],
  },
  {
    path: '/about',
    title: 'About',
    description: `Paperclip is a collection of ${registry.length} small file, data and text tools that run in your browser.`,
    links: [{ path: '/directory', name: 'All tools' }, { path: '/pricing', name: 'Pricing' }],
  },
  {
    path: '/contact',
    title: 'Contact',
    description: 'Report a bug, ask for a tool or ask a question.',
    links: [{ path: '/directory', name: 'All tools' }],
  },
  {
    path: '/blog',
    title: 'Blog',
    description: 'Short, practical notes on files, formats and privacy.',
    links: NOTES.map(n => ({ path: '/blog/' + n.slug, name: n.title })),
  },
  ...NOTES.map(n => ({
    path: '/blog/' + n.slug,
    title: n.title,
    description: n.summary,
    article: n.body,
    links: n.tools.flatMap(id => registry.filter(t => t.id === id)).map(t => ({ path: toolRoutes.path(t), name: t.name })),
  })),
  ...['recent', 'favorites', 'settings', 'account', 'admin'].map(s => ({
    path: '/' + s,
    title: s[0].toUpperCase() + s.slice(1),
    description: 'Manage your Paperclip workspace.',
    noindex: true,
    links: [],
  })),
]

for (const r of routes) {
  const title = r.rawTitle ? esc(r.title) : esc(r.title) + ' · Paperclip'
  const canonical = origin ? origin + (r.canonicalPath ?? r.path) : null
  const links = r.links.map(l => `<li><a href="${esc(l.path)}">${esc(l.name)}</a></li>`).join('')
  const guideHtml = r.guide
    ? `<section><p>${esc(r.guide.summary)}</p><ol>${r.guide.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol><p>${esc(r.guide.fidelityNote)}</p>${r.guide.faqs.map(f => `<details><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`).join('')}</section>`
    : ''
  const fallback = `<main><nav aria-label="Breadcrumb"><a href="/">Paperclip</a>${r.category ? ` / <a href="/categories/${esc(r.category.toLowerCase())}">${esc(r.category)}</a>` : ''}</nav><h1>${esc(r.title)}</h1><p>${esc(r.description)}</p>${guideHtml}${(r.article ?? []).map(b => `${b.heading ? `<h2>${esc(b.heading)}</h2>` : ''}<p>${esc(b.text)}</p>`).join('')}${links ? `<ul>${links}</ul>` : ''}<noscript>Paperclip uses JavaScript to process files locally on your device.</noscript></main>`

  const schemas = []
  if (r.home && origin) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Paperclip',
      url: origin,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${origin}/directory?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    })
  }
  if (r.tool) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: r.title,
      description: r.description,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web browser',
      offers: { '@type': 'Offer', price: 0, priceCurrency: 'INR' },
      ...(canonical ? { url: canonical } : {}),
    })
    if (origin && r.category) {
      schemas.push({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: origin + '/' },
          { '@type': 'ListItem', position: 2, name: r.category, item: origin + '/categories/' + r.category.toLowerCase() },
          { '@type': 'ListItem', position: 3, name: r.title, item: canonical },
        ],
      })
    }
    if (r.guide?.faqs?.length) {
      schemas.push({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: r.guide.faqs.map(f => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: { '@type': 'Answer', text: f.answer },
        })),
      })
    }
  }

  const ldScripts = schemas.map(s => `<script type="application/ld+json">${JSON.stringify(s).replace(/</g, '\\u003c')}</script>`).join('')
  const gscMeta = gscCode ? `<meta name="google-site-verification" content="${esc(gscCode)}">` : ''
  const result = html
    .replace(/<title>.*?<\/title>/s, `<title>${title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, '$1' + esc(r.description))
    .replace(/(<meta property="og:title" content=")[^"]*/, '$1' + title)
    .replace(/(<meta property="og:description" content=")[^"]*/, '$1' + esc(r.description))
    .replace('</head>', `${canonical ? `<link rel="canonical" href="${esc(canonical)}"><meta property="og:url" content="${esc(canonical)}">` : ''}${gscMeta}${r.noindex ? '<meta name="robots" content="noindex">' : ''}${ldScripts}</head>`)
    .replace(/<div id="root">.*?<\/div><\/div>/s, `<div id="root"><div class="boot">${fallback}</div></div>`)

  const dir = 'dist' + (r.path === '/' ? '' : r.path)
  await mkdir(dir, { recursive: true })
  await writeFile(dir + '/index.html', result)
}

const publicRoutes = routes.filter(r => !r.noindex && (!r.canonicalPath || r.path === r.canonicalPath))
if (origin) {
  await writeFile('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${publicRoutes.map(r => `<url><loc>${esc(origin + r.path)}</loc></url>`).join('')}</urlset>\n`)
}
await writeFile('dist/robots.txt', `User-agent: *\nAllow: /\nDisallow: /recent\nDisallow: /favorites\nDisallow: /settings\nDisallow: /account\nDisallow: /admin\n${origin ? `Sitemap: ${origin}/sitemap.xml\n` : ''}`)

const filenames = await readdir('dist/assets')
const core = (html.match(/(?:src|href)="\/assets\/[^"]+"/g) || []).map(m => m.split('"')[1])
const manifest = JSON.parse(await readFile('dist/.vite/manifest.json', 'utf8'))
const textWorkspaceAssets = new Set()
const visited = new Set()
function collectWorkspaceAssets(key) {
  if (visited.has(key)) return
  visited.add(key)
  const chunk = manifest[key]
  if (!chunk) throw new Error('Missing text workspace asset in Vite manifest: ' + key)
  for (const file of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) {
    textWorkspaceAssets.add('/' + file)
  }
  for (const dependency of chunk.imports ?? []) collectWorkspaceAssets(dependency)
}
for (const component of ['TextDialogBody', 'SourceEditor', 'RichTextComposer']) {
  collectWorkspaceAssets('src/components/text-workspace/' + component + '.tsx')
}
const rev = createHash('sha256').update(filenames.sort().join() + '|' + routes.map(r => r.path).join()).digest('hex').slice(0, 12)
await writeFile('dist/sw.js', `const CACHE = 'paperclip-${rev}';
const local = new Set(${JSON.stringify([...routes.flatMap(r => r.path === '/' ? ['/'] : [r.path, r.path + '/']), '/paperclip.svg', '/theme.js', ...filenames.map(s => '/assets/' + s)])});
const core = ${JSON.stringify([...new Set(['/', '/paperclip.svg', '/theme.js', ...core, ...textWorkspaceAssets])])};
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
console.log(`Prerendered ${routes.length} routes${origin ? ' and generated sitemap' : ''}.`)
