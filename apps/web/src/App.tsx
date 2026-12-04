import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import * as Dialog from '@radix-ui/react-dialog'
import { Paperclip, Search, House, History, Star, Settings, Image, FileText, Braces, Code, PenLine, Palette, Files, Calculator, BriefcaseBusiness, Shield, PanelLeft, Upload, X, ArrowUpRight, Command, ChevronRight, CircleHelp, AudioLines, Share2, type LucideIcon } from 'lucide-react'
import tools from './tools.json'
import { identify } from './files'
import { usePrefs } from './preferences'
import { Button } from './components/button'
const MediaTool=lazy(()=>import('./tools/media/MediaTool'))
const DataTool=lazy(()=>import('./tools/data/DataTool'))
const EditorTool=lazy(()=>import('./tools/editor/EditorTool'))
const ArchiveTool=lazy(()=>import('./tools/archive/ArchiveTool'))
const FormatterTool=lazy(()=>import('./tools/formatter/FormatterTool'))
const PdfReaderTool=lazy(()=>import('./tools/pdf-reader/PdfReaderTool'))
const ImageBatchTool=lazy(()=>import('./tools/image-batch/ImageBatchTool'))
const TextBatchTool=lazy(()=>import('./tools/text-batch/TextBatchTool'))
const DesignBatchTool=lazy(()=>import('./tools/design-batch/DesignBatchTool'))
const MathBatchTool=lazy(()=>import('./tools/math-batch/MathBatchTool'))
const AudioBatchTool=lazy(()=>import('./tools/audio-batch/AudioBatchTool'))
const DeveloperBatchTool=lazy(()=>import('./tools/developer-batch/DeveloperBatchTool'))
const DataConversionBatchTool=lazy(()=>import('./tools/data-conversion-batch/DataConversionBatchTool'))
const SocialBatchTool=lazy(()=>import('./tools/social-batch/SocialBatchTool'))
const MoreUtilitiesTool=lazy(()=>import('./tools/more-utilities/MoreUtilitiesTool'))
const SecurityBatchTool=lazy(()=>import('./tools/security-batch/SecurityBatchTool'))
const UtilityTool=lazy(()=>import('./tools/UtilityTool'))
const engines={pdf:MediaTool,image:MediaTool,editor:EditorTool,data:DataTool,formatter:FormatterTool,archive:ArchiveTool,
  'pdf-reader':PdfReaderTool,'image-batch':ImageBatchTool,'text-batch':TextBatchTool,'design-batch':DesignBatchTool,'math-batch':MathBatchTool,
  'audio-batch':AudioBatchTool,'developer-batch':DeveloperBatchTool,'data-conversion-batch':DataConversionBatchTool,'social-batch':SocialBatchTool,'more-utilities':MoreUtilitiesTool,'security-batch':SecurityBatchTool,utility:UtilityTool}
const catalog=tools.filter(t=>!t.id.startsWith('_'))
const icons:Record<string,LucideIcon>={Images:Image,PDF:FileText,Data:Braces,Developer:Code,Text:PenLine,Design:Palette,Files,Utilities:Calculator,Business:BriefcaseBusiness,Security:Shield,Media:AudioLines,Social:Share2}
const categories=Object.keys(icons).filter(c=>catalog.some(t=>t.category===c))
const slug=(s:string)=>s.toLowerCase()
const label=(s:string)=>s==='PDF'?'PDF':s
const matching=(q:string)=>catalog.filter(t=>q.trim().toLowerCase().split(/\s+/).every(s=>`${t.name} ${t.category} ${t.desc}`.toLowerCase().includes(s)))
type Tool=(typeof catalog)[number]
type LocalFile={file:File; extension:string; declaredType:string;signature:string|null}

function ToolCard({tool}:{tool:Tool}) {
  const Icon=icons[tool.category]??CircleHelp
  const starred=usePrefs(s=>s.favorites.includes(tool.id))
  const favorite=usePrefs(s=>s.favorite)
  return <article className="tool-card">
    <Link to={`/tools/${tool.id}`} className="tool-card-link">
      <span className="tool-icon"><Icon size={17}/></span>
      <div><h3>{tool.name}</h3><p className="tool-description">{tool.desc}</p></div>
      <ArrowUpRight className="tool-card-arrow" size={15} aria-hidden="true"/>
    </Link>
    <button className="star-control" type="button" aria-label={`${starred?'Remove':'Add'} ${tool.name} ${starred?'from':'to'} favorites`} aria-pressed={starred} onClick={()=>favorite(tool.id)}><Star size={16} fill={starred?'currentColor':'none'}/></button>
  </article>
}
function Grid({items}:{items:Tool[]}){return items.length?<div className="tool-grid">{items.map(tool=><ToolCard key={tool.id} tool={tool}/>)}</div>:<div className="empty-state">No tools to show yet.</div>}
function Title({title,description,eyebrow}:{title:string;description:string;eyebrow?:string}){return <header className="page-heading">{eyebrow&&<div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1><p>{description}</p></header>}
function Section({title,children,aside}:{title:string;children:ReactNode;aside?:ReactNode}){return <section className="section"><div className="section-heading"><h2>{title}</h2>{aside}</div>{children}</section>}
function usePageTitle(title:string,desc:string){const loc=useLocation();useEffect(()=>{document.title=`${title} · Paperclip`;document.querySelector('meta[name="description"]')?.setAttribute('content',desc);const canonical=document.querySelector<HTMLLinkElement>('link[rel="canonical"]');if(canonical)canonical.href=new URL(loc.pathname,import.meta.env.VITE_PUBLIC_URL||location.origin).href},[title,desc,loc.pathname])}

export default function App() {
  const [palette,setPalette]=useState(false),[query,setQuery]=useState(''),[mobile,setMobile]=useState(false),[collapsed,setCollapsed]=useState(false)
  const [files,setFiles]=useState<LocalFile[]>([]),[drag,setDrag]=useState(false),[notice,setNotice]=useState('')
  const field=useRef<HTMLInputElement>(null), searchOpener=useRef<HTMLButtonElement>(null),mobileOpener=useRef<HTMLButtonElement>(null), dragDepth=useRef(0), fileSeq=useRef(0)
  const navigate=useNavigate(), location=useLocation()
  const theme=usePrefs(s=>s.theme)
  const entries=useMemo(()=>matching(query).slice(0,35),[query])
  const staged=useMemo(()=>files.map(({file})=>file),[files])
  async function load(batch:File[]) {
    if(!batch.length)return
    if(batch.length>12){setNotice('Choose up to 12 files at a time.');return}
    const seq=++fileSeq.current
    try{
      const checked=await Promise.all(batch.map(async(file)=>({file,...await identify(file)})))
      if(seq!==fileSeq.current)return
      setFiles(checked);setNotice(`${checked.length} file${checked.length===1?'':'s'} staged in this browser tab.`)
    }catch{if(seq===fileSeq.current)setNotice('One of these files could not be read.')}
  }
  const openFiles=()=>field.current?.click()
  useEffect(()=>{
    const media=matchMedia('(prefers-color-scheme: dark)')
    const update=()=>{document.documentElement.dataset.theme=theme==='system'?(media.matches?'dark':'light'):theme}
    update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update)
  },[theme])
  useEffect(()=>{setMobile(false)},[location.pathname])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(!(e.metaKey||e.ctrlKey)||e.altKey||e.shiftKey)return
      if(e.key.toLowerCase()==='k'){e.preventDefault();setQuery('');setPalette(v=>!v)}
      if(e.key.toLowerCase()==='o'){e.preventDefault();field.current?.click()}
    }
    const paste=(e:ClipboardEvent)=>{
      const batch=Array.from(e.clipboardData?.files??[])
      if(batch.length&&!(e.target instanceof HTMLElement && e.target.closest('[contenteditable=true], .cm-editor'))){e.preventDefault();void load(batch)}
    }
    window.addEventListener('keydown',key);window.addEventListener('paste',paste)
    return()=>{window.removeEventListener('keydown',key);window.removeEventListener('paste',paste)}
  },[])
  const SidebarContent=()=> <><Link className="brand" to="/"><span className="brand-mark"><Paperclip size={21}/></span><span>Paperclip</span></Link>
    <nav className="sidebar-group" aria-label="Workspace"><div className="sidebar-heading">Workspace</div>
      {[[House,'Overview','/'],[History,'Recent','/recent'],[Star,'Favorites','/favorites']].map(([Icon,word,path])=>{const I=Icon as LucideIcon;return <NavLink end className="nav-item" key={String(path)} to={String(path)}><I size={16}/><span>{String(word)}</span></NavLink>})}
    </nav>
    <nav className="sidebar-group category-nav" aria-label="Tool categories"><div className="sidebar-heading">Tools</div>{categories.map(c=>{const Icon=icons[c];return <NavLink className="nav-item" key={c} to={`/categories/${slug(c)}`}><Icon size={16}/><span>{label(c)}</span><small>{catalog.filter(t=>t.category===c).length}</small></NavLink>})}</nav>
    <div className="sidebar-footer"><NavLink className="nav-item" to="/settings"><Settings size={16}/><span>Settings</span></NavLink></div>
  </>
  const launch=(id:string)=>{setPalette(false);navigate(`/tools/${id}`)}
  const candidates=files.length?catalog.filter(t=>t.formats.some(ext=>ext!=='*')&&files.every(f=>t.formats.includes(f.signature??f.extension)||t.formats.includes(f.extension))):[]
  return <div className={`app-shell ${collapsed?'sidebar-collapsed':''}`}
    onDragEnter={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();dragDepth.current++;setDrag(true)}}}
    onDragLeave={()=>{dragDepth.current=Math.max(0,dragDepth.current-1);if(!dragDepth.current)setDrag(false)}}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}}
    onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();dragDepth.current=0;setDrag(false);void load(Array.from(e.dataTransfer.files))}}}>
    <a className="skip-link" href="#main">Skip to content</a>
    <aside className="sidebar"><SidebarContent/></aside>
    <Dialog.Root open={mobile} onOpenChange={setMobile}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="mobile-drawer" onCloseAutoFocus={e=>{e.preventDefault();mobileOpener.current?.focus()}}><Dialog.Title className="sr-only">Navigation</Dialog.Title><Dialog.Description className="sr-only">Browse Paperclip workspaces and tools.</Dialog.Description><Dialog.Close className="drawer-close button button-ghost" aria-label="Close navigation"><X size={18}/></Dialog.Close><SidebarContent/></Dialog.Content></Dialog.Portal></Dialog.Root>
    <div className="app-main">
      <header className="topbar">
        <div className="topbar-left"><Button size="icon" variant="ghost" className="sidebar-toggle" aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} onClick={()=>setCollapsed(v=>!v)}><PanelLeft size={19}/></Button><Button size="icon" variant="ghost" ref={mobileOpener} className="mobile-toggle" aria-label="Open navigation" onClick={()=>setMobile(true)}><PanelLeft size={19}/></Button><span className="topbar-label">Workspace</span></div>
        <Button variant="secondary" ref={searchOpener} className="search-trigger" onClick={()=>{setQuery('');setPalette(true)}}><Search size={16}/><span>Search tools</span><kbd><Command size={12}/> K</kbd></Button>
        <div className="topbar-right"><span className="local-status"><i/>On this device</span><Button variant="ghost" size="icon" aria-label="Open files" onClick={openFiles}><Upload size={17}/></Button></div>
      </header>
      <main id="main" className="main-inner">
        <input type="file" multiple hidden ref={field} onChange={e=>{void load(Array.from(e.currentTarget.files??[]));e.currentTarget.value=''}} aria-label="Stage local files"/>
        {files.length>0&&<div className="staging-panel"><div><strong>{files.length===1?files[0].file.name:`${files.length} files staged`}</strong><p className="muted">{files.length===1?`${files[0].signature?.toUpperCase()??files[0].extension.toUpperCase()??'File'} · ${Math.ceil(files[0].file.size/1024)} KiB`:'Files remain in this tab only.'}</p></div><div className="button-row">{candidates.slice(0,4).map(t=><Button variant="secondary" asChild key={t.id}><Link to={`/tools/${t.id}`}>{t.name}</Link></Button>)}<Button variant="ghost" onClick={()=>{fileSeq.current++;setFiles([]);setNotice('Staged files cleared.')}}>Clear</Button></div></div>}
        <Routes>
          <Route path="/" element={<Home openFiles={openFiles}/>}/>
          <Route path="/categories/:category" element={<Category/>}/>
          <Route path="/tools/:tool" element={<Workspace files={staged} onOutput={f=>void load([f])}/>}/>
          <Route path="/recent" element={<ListPage kind="recent" files={files}/>}/>
          <Route path="/favorites" element={<ListPage kind="favorites" files={files}/>}/>
          <Route path="/settings" element={<PreferencePage/>}/>
          <Route path="/privacy" element={<Privacy/>}/>
          <Route path="*" element={<Title title="Page not found" description="Choose a working tool from Workspace or search."/>}/>
        </Routes>
      </main>
      <footer className="app-footer"><span>Paperclip</span><Link to="/privacy">Privacy</Link></footer>
    </div>
    {drag&&<div className="drop-overlay" aria-hidden="true"><Upload size={28}/>Drop files into Paperclip</div>}
    <div className="sr-only" role="status">{notice}</div>
    {!files.length&&notice&&<div className="toast-notice"><span>{notice}</span><Button variant="ghost" size="icon" aria-label="Dismiss status" onClick={()=>setNotice('')}><X size={15}/></Button></div>}
    <Dialog.Root open={palette} onOpenChange={setPalette}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="command-dialog" onCloseAutoFocus={e=>{e.preventDefault();searchOpener.current?.focus()}}>
      <Dialog.Title className="sr-only">Search tools</Dialog.Title><Dialog.Description className="sr-only">Find a tool by name or category.</Dialog.Description>
      <div className="command-search"><Search size={20}/><input placeholder="Search tools…" aria-label="Search tools" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&entries.length)launch(entries[0].id)}}/><Dialog.Close className="button button-ghost" aria-label="Close search"><X size={17}/></Dialog.Close></div>
      <ul className="command-results">{entries.map(t=><li key={t.id}><button onClick={()=>launch(t.id)}><span>{t.name}</span><small>{t.category}</small><ChevronRight size={14}/></button></li>)}</ul>{!entries.length&&<p className="empty-state">No tools match that search.</p>}
    </Dialog.Content></Dialog.Portal></Dialog.Root>
  </div>
}
function Home({openFiles}:{openFiles:()=>void}){
  usePageTitle('Local tools','A private, browser-based workspace for files, documents, data and everyday tools.')
  return <><section className="hero"><div className="hero-copy"><div className="eyebrow"><span className="eyebrow-line"/> THE LOCAL TOOLKIT</div><h1>Good tools.<br/><em>No uploads.</em></h1><p>Work with files, text, and data in one place. Everything you open stays on this device.</p></div><button className="drop-target" onClick={openFiles}><span className="drop-icon"><Upload size={23}/></span><strong>Drop something in</strong><small>or choose files to find a tool</small><span className="drop-formats">PDF · IMAGES · CSV · TEXT</span></button></section>
  <Section title="Quick tools" aside={<span className="muted strip-label">A good place to start</span>}><Grid items={catalog.filter(t=>t.featured)}/></Section>
  <Section title="Browse categories"><div className="category-grid">{categories.map(c=>{const Icon=icons[c];return <Link key={c} to={`/categories/${slug(c)}`}><Icon size={16}/><span>{c}</span><small>{catalog.filter(t=>t.category===c).length}</small></Link>})}</div></Section></>
}
function Category(){const {category}=useParams();const cat=categories.find(c=>slug(c)===category);usePageTitle(cat??'Category','Browse the available Paperclip tools in this category.');if(!cat)return <Title title="Category not found" description="Choose a category from the sidebar."/>;return <CategoryResults key={cat} category={cat}/> }
function CategoryResults({category}:{category:string}){
  const [visible,setVisible]=useState(24),[query,setQuery]=useState('')
  const filtered=matching(query).filter(t=>t.category===category)
  return <><Title title={category} description="Choose a tool to get started. Files and inputs stay on this device." eyebrow="TOOL CATEGORY"/>
    {catalog.filter(t=>t.category===category).length>12&&<div className="section button-row"><label className="field">Filter {category.toLowerCase()} tools<input type="search" maxLength={120} value={query} onChange={e=>{setQuery(e.target.value);setVisible(24)}}/></label><span className="muted" aria-live="polite">{filtered.length} tools</span></div>}
    <Grid items={filtered.slice(0,visible)}/>
    {filtered.length>visible&&<div className="section"><Button variant="secondary" onClick={()=>setVisible(n=>n+24)}>Show more tools</Button></div>}
  </>
}
function Workspace({files,onOutput}:{files:File[];onOutput:(file:File)=>void}){
  const {tool}=useParams();const item=catalog.find(x=>x.id===tool);const visit=usePrefs(s=>s.visit)
  useEffect(()=>{if(item)visit(item.id)},[item,visit])
  usePageTitle(item?.name??'Tool not found',item?.desc??'Choose another tool.')
  if(!item)return <Title title="Tool not found" description="Choose a working tool from the sidebar."/>
  const C=engines[item.engine as keyof typeof engines];
  if(!C)return <Title title="Tool not available" description="This workspace has not been enabled."/>
  const related=catalog.filter(t=>t.id!==item.id&&t.category===item.category).slice(0,3)
  return <><nav className="breadcrumb" aria-label="Breadcrumb"><Link to="/">Workspace</Link><ChevronRight size={13}/><Link to={`/categories/${slug(item.category)}`}>{item.category}</Link><ChevronRight size={13}/><span>{item.name}</span></nav><Title title={item.name} description={item.desc}/><div className="tool-panel"><Suspense fallback={<p role="status">Opening workspace…</p>}><C key={item.id} toolId={item.id} files={files} onOutput={onOutput}/></Suspense></div>{related.length>0&&<Section title="Related tools"><Grid items={related}/></Section>}</>
}
function ListPage({kind,files}:{kind:'recent'|'favorites';files:LocalFile[]}){const ids=usePrefs(s=>s[kind]);const name=kind==='recent'?'Recent':'Favorites';usePageTitle(name,'Your local workspace.');return <><Title title={name} description={kind==='recent'?'Tools you opened recently. Files are shown only while this tab is open.':'Tools you saved to reach them quickly.'}/>{kind==='recent'&&<Section title="Files in this tab">{files.length?<ul>{files.map((f,i)=><li key={i}>{f.file.name}</li>)}</ul>:<div className="empty-state">No files staged in this tab.</div>}</Section>}<Section title={kind==='recent'?'Recent tools':'Saved tools'}><Grid items={ids.flatMap(id=>{const t=catalog.find(x=>x.id===id);return t?[t]:[]})}/></Section></>}
function PreferencePage(){const pref=usePrefs();usePageTitle('Settings','Choose local preferences for your Paperclip workspace.');return <><Title title="Settings" description="Preferences are stored in this browser."/><div className="tool-panel form-stack"><label className="field">Appearance<select value={pref.theme} onChange={e=>pref.themeSet(e.target.value as typeof pref.theme)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label><label><input type="checkbox" checked={pref.remember} onChange={e=>pref.setRemember(e.target.checked)}/> Remember recent tools</label><div><Button variant="secondary" onClick={pref.clear}>Clear recent tools</Button></div></div></>}
function Privacy(){usePageTitle('Privacy','Paperclip does not upload your files.');return <><Title title="Privacy" description="The files you open stay on this device."/><div className="tool-panel form-stack"><p>File processing runs in your browser. Files staged in the universal drop area are held in memory and clear when you close or reload this tab. Preferences, favorites and optional tool history are saved locally.</p><p>The website must download its own assets. Once a tool is cached on a supported HTTPS origin, it can be reopened offline. No file contents are sent to the backend.</p><Link to="/settings">Manage local preferences</Link></div></>}
