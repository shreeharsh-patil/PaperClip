import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import * as Dialog from '@radix-ui/react-dialog'
import { Search, House, History, Star, Settings, Image, FileText, Braces, Code, PenLine, Palette, Files, Calculator, BriefcaseBusiness, Shield, PanelLeft, Upload, X, ArrowUpRight, ArrowRight, Command, ChevronRight, CircleHelp, AudioLines, Share2, Menu, type LucideIcon } from 'lucide-react'
import tools from './tools.json'
import { ToolGuide, getToolGuide } from './seo/ToolGuide'
import { usePrefs } from './preferences'
import { Button } from './components/button'
import { makeIndex,rank } from './discovery'
import { acceptsIntake,clipboardFiles,clipboardTextFile,editableTarget,inspectIntakeFile,MAX_INTAKE_FILES,readClipboardIntake,suggestIntake,type IntakeFile } from './intake'
import './intake.css'
import { LazyMotion, m, useReducedMotion } from 'motion/react'
const loadMotion=()=>import('./motion-features').then(x=>x.default)
const MediaTool=lazy(()=>import('./tools/media/MediaTool'))
const DataTool=lazy(()=>import('./tools/data/DataTool'))
const CsvWorkbench=lazy(()=>import('./tools/csv-workbench/CsvWorkbench'))
const CsvQualityTool=lazy(()=>import('./tools/csv-quality/CsvQualityTool'))
const EditorTool=lazy(()=>import('./tools/editor/EditorTool'))
const ArchiveTool=lazy(()=>import('./tools/archive/ArchiveTool'))
const FormatterTool=lazy(()=>import('./tools/formatter/FormatterTool'))
const PdfReaderTool=lazy(()=>import('./tools/pdf-reader/PdfReaderTool'))
const ImagesToPdfTool=lazy(()=>import('./tools/images-to-pdf/ImagesToPdfTool'))
const PdfNumberTool=lazy(()=>import('./tools/pdf-number/PdfNumberTool'))
const PdfStudioTool=lazy(()=>import('./tools/pdf-studio/PdfStudioTool'))
const ImageBatchTool=lazy(()=>import('./tools/image-batch/ImageBatchTool'))
const ScreenshotStudio=lazy(()=>import('./tools/screenshot-studio/ScreenshotStudio'))
const RasterWorkbench=lazy(()=>import('./tools/raster-workbench/RasterWorkbench'))
const TextBatchTool=lazy(()=>import('./tools/text-batch/TextBatchTool'))
const DesignBatchTool=lazy(()=>import('./tools/design-batch/DesignBatchTool'))
const GpaCalculator=lazy(()=>import('./tools/grade-calculators/GpaCalculator'))
const MathBatchTool=lazy(()=>import('./tools/math-batch/MathBatchTool'))
const AudioBatchTool=lazy(()=>import('./tools/audio-batch/AudioBatchTool'))
const DeveloperBatchTool=lazy(()=>import('./tools/developer-batch/DeveloperBatchTool'))
const DataConversionBatchTool=lazy(()=>import('./tools/data-conversion-batch/DataConversionBatchTool'))
const SocialBatchTool=lazy(()=>import('./tools/social-batch/SocialBatchTool'))
const MoreUtilitiesTool=lazy(()=>import('./tools/more-utilities/MoreUtilitiesTool'))
const SecurityBatchTool=lazy(()=>import('./tools/security-batch/SecurityBatchTool'))
const UtilityTool=lazy(()=>import('./tools/UtilityTool'))
const engines={pdf:MediaTool,image:MediaTool,editor:EditorTool,data:DataTool,'csv-quality':CsvQualityTool,'csv-workbench':CsvWorkbench,formatter:FormatterTool,archive:ArchiveTool,
  'pdf-reader':PdfReaderTool,'pdf-studio':PdfStudioTool,'pdf-number':PdfNumberTool,'images-to-pdf':ImagesToPdfTool,'image-batch':ImageBatchTool,'raster-workbench':RasterWorkbench,'screenshot-studio':ScreenshotStudio,'text-batch':TextBatchTool,'design-batch':DesignBatchTool,'math-batch':MathBatchTool,'grade-calculator':GpaCalculator,
  'audio-batch':AudioBatchTool,'developer-batch':DeveloperBatchTool,'data-conversion-batch':DataConversionBatchTool,'social-batch':SocialBatchTool,'more-utilities':MoreUtilitiesTool,'security-batch':SecurityBatchTool,utility:UtilityTool}
const catalog=tools.filter(t=>!t.id.startsWith('_'))
const icons:Record<string,LucideIcon>={Images:Image,PDF:FileText,Data:Braces,Developer:Code,Text:PenLine,Design:Palette,Files,Utilities:Calculator,Business:BriefcaseBusiness,Security:Shield,Media:AudioLines,Social:Share2}
const categories=Object.keys(icons).filter(c=>catalog.some(t=>t.category===c))
const slug=(s:string)=>s.toLowerCase()
const index=makeIndex(catalog)
const lookup=new Map(catalog.map(t=>[t.id,t] as const))
const matching=(q:string,category?:string)=>rank(index,q,category)
type Tool=(typeof catalog)[number]
const NO_INTAKE:File[]=[]
const formatLabel=(f:IntakeFile)=>f.detectedFormat?f.detectedFormat.toUpperCase():'Unknown type'
const displaySize=(n:number)=>n>=1024*1024?((n/(1024*1024)).toFixed(1)+' MiB'):n>=1024?Math.ceil(n/1024)+' KiB':n+' B'

function Favorite({tool}:{tool:Tool}) {
  const starred=usePrefs(s=>s.favorites.includes(tool.id))
  const favorite=usePrefs(s=>s.favorite)
  return <button className="index-star" type="button" aria-label={`${starred?'Remove':'Add'} ${tool.name} ${starred?'from':'to'} favorites`} aria-pressed={starred} onClick={()=>favorite(tool.id)}><Star size={16} fill={starred?'currentColor':'none'}/></button>
}
function IndexRow({tool,number}:{tool:Tool;number:number}) {
  const Icon=icons[tool.category]??CircleHelp
  return <li className="index-row">
    <Link to={`/tools/${tool.id}`} className="index-row-link">
      <span className="index-row-no" aria-hidden="true">{String(number).padStart(2,'0')}</span>
      <span className="index-row-icon"><Icon size={16} aria-hidden="true"/></span>
      <span className="index-row-main"><strong>{tool.name}</strong><span>{tool.desc}</span></span>
      <span className="index-row-meta">{tool.category}</span>
      <ArrowUpRight className="index-arrow" size={15} aria-hidden="true"/>
    </Link>
    <Favorite tool={tool}/>
  </li>
}
function Grid({items}:{items:Tool[]}){return items.length?<ol className="index-rows">{items.map((tool,i)=><IndexRow key={tool.id} tool={tool} number={i+1}/>)}</ol>:<div className="empty-state">No tools to show yet.</div>}
function IndexSection({title,number,children,aside}:{title:string;number:string;children:ReactNode;aside?:ReactNode}) {
 return <section className="index-section"><div className="index-section-head"><span className="index-tag" aria-hidden="true">{number}</span><h2>{title}</h2>{aside}</div>{children}</section>
}
function Title({title,description,eyebrow}:{title:string;description:string;eyebrow?:string}){return <header className="page-heading">{eyebrow&&<div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1><p>{description}</p></header>}
function Section({title,children,aside}:{title:string;children:ReactNode;aside?:ReactNode}){return <section className="section"><div className="section-heading"><h2>{title}</h2>{aside}</div>{children}</section>}
function usePageTitle(title:string,desc:string){
  const {pathname}=useLocation()
  useEffect(()=>{
    const fullTitle=`${title} · Paperclip`
    document.title=fullTitle
    document.querySelector('meta[name="description"]')?.setAttribute('content',desc)
    document.querySelector('meta[property="og:title"]')?.setAttribute('content',fullTitle)
    document.querySelector('meta[property="og:description"]')?.setAttribute('content',desc)
    const path=pathname.replace(/\/+$/,'')||'/'
    const origin=document.querySelector<HTMLMetaElement>('meta[name="paperclip-public-origin"]')?.content
    const canonical=document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if(canonical&&origin)canonical.href=new URL(path,origin).href
    const ogUrl=document.querySelector<HTMLMetaElement>('meta[property="og:url"]')
    if(ogUrl&&canonical)ogUrl.content=canonical.href
    const noindex=!!document.querySelector('meta[name="paperclip-preview"]')||['/recent','/favorites','/settings'].includes(path)||title==='Tool not found'
    const robots=document.querySelector<HTMLMetaElement>('meta[name="robots"]')
    if(noindex){
      const tag=robots??document.createElement('meta')
      tag.name='robots'
      tag.content='noindex,follow'
      if(!robots)document.head.append(tag)
    }else robots?.remove()
    const structured=document.querySelector<HTMLScriptElement>('#paperclip-route-data')
    if(structured&&structured.dataset.route!==path)structured.remove()
  },[title,desc,pathname])
}

export default function App() {
  const [palette,setPalette]=useState(false),[query,setQuery]=useState(''),[active,setActive]=useState(0),[mobile,setMobile]=useState(false),[collapsed,setCollapsed]=useState(false)
  const [files,setFiles]=useState<IntakeFile[]>([]),[recentFiles,setRecentFiles]=useState<IntakeFile[]>([]),[drag,setDrag]=useState(false),[notice,setNotice]=useState('')
  const [intakeError,setIntakeError]=useState(''),[heldSource,holdSource]=useState<{path:string;input:File[]}|null>(null)
  const [showAllCompatible,setShowAllCompatible]=useState(false)
  useEffect(()=>setShowAllCompatible(false),[files])
  const addToIntake=useRef(false),intakeHeading=useRef<HTMLHeadingElement>(null),focusIntake=useRef(false),serial=useRef(0)
  const intakeHistoryAllowed=usePrefs(s=>s.remember)
  const field=useRef<HTMLInputElement>(null), searchOpener=useRef<HTMLButtonElement>(null),returnFocus=useRef<HTMLElement|null>(null),selectionNavigated=useRef(false),mobileOpener=useRef<HTMLButtonElement>(null), phoneMenu=useRef<HTMLButtonElement>(null), phoneSearch=useRef<HTMLButtonElement>(null), navReturn=useRef<HTMLElement|null>(null), dragDepth=useRef(0), fileSeq=useRef(0)
  const navigate=useNavigate(), location=useLocation()
  const theme=usePrefs(s=>s.theme)
  const recents=usePrefs(s=>s.recent)
  const entries=useMemo(()=>{const found=matching(query);if(!query.trim()){const top=recents.flatMap(id=>lookup.get(id)??[]);return Array.from(new Map([...top,...found].map(t=>[t.id,t])).values()).slice(0,20)}return found.slice(0,30)},[query,recents])
  const activeEntry=entries[active]
  const selectQuery=(value:string)=>{setQuery(value);setActive(0)}
  const openSearch=()=>{returnFocus.current=document.activeElement instanceof HTMLElement&&document.activeElement!==document.body?document.activeElement:null;selectionNavigated.current=false;selectQuery('');setPalette(true)}
  const openNavigation=()=>{navReturn.current=document.activeElement instanceof HTMLElement&&document.activeElement!==document.body?document.activeElement:null;setMobile(true)}
  const visibleTrigger=(phone:HTMLElement|null,desktop:HTMLElement|null)=>phone?.getClientRects().length?phone:desktop
  const staged=useMemo(()=>files.map(({file})=>file),[files])
  const activeTool=location.pathname.startsWith('/tools/')?lookup.get(location.pathname.slice(7)):undefined
  const activeAccepts=Boolean(activeTool&&acceptsIntake(activeTool,files))
  const workspaceFiles=heldSource?.path===location.pathname?heldSource.input:activeAccepts?staged:NO_INTAKE
  const candidates=useMemo(()=>suggestIntake(catalog,files),[files])
  const load=useCallback(async(batch:File[],options:{append?:boolean;preview?:string;handoff?:boolean}={})=>{
    if(!batch.length)return
    const prev=options.append?files:[]
    if(prev.length+batch.length>MAX_INTAKE_FILES){setIntakeError(`Keep up to ${MAX_INTAKE_FILES} staged files. Remove a file before adding more.`);return}
    const seq=++fileSeq.current
    setIntakeError('')
    try{
      const checked=await Promise.all(batch.map((file,i)=>inspectIntakeFile(file,++serial.current,i===0?options.preview:undefined)))
      if(seq!==fileSeq.current)return
      if(options.handoff)holdSource({path:location.pathname,input:workspaceFiles})
      else holdSource(null)
      focusIntake.current=true
      const next=[...prev,...checked]
      setFiles(next);setNotice(`${next.length} file${next.length===1?'':'s'} ready in this tab.`)
      if(intakeHistoryAllowed)setRecentFiles(old=>[...checked,...old].slice(0,MAX_INTAKE_FILES))
    }catch{if(seq===fileSeq.current)setIntakeError('One of these files could not be read.')}
  },[files,intakeHistoryAllowed,location.pathname,workspaceFiles])
  const openFiles=(append=false)=>{addToIntake.current=append;field.current?.click()}
  const pasteFromClipboard=async()=>{
    const seq=++fileSeq.current
    setIntakeError('')
    try{
      const pasted=await readClipboardIntake()
      if(seq!==fileSeq.current)return
      if(!pasted.files.length){setIntakeError('No supported image or text found on the clipboard.');return}
      void load(pasted.files,{preview:pasted.preview})
    }catch(error){
      if(seq===fileSeq.current)setIntakeError(error instanceof Error&&error.message.includes('MiB')?error.message:'Clipboard access was not available. Press Ctrl+V or ⌘V outside an editor to paste.')
    }
  }
  const reopen=(file:IntakeFile)=>{fileSeq.current++;focusIntake.current=true;holdSource(null);setIntakeError('');setFiles([file]);setNotice('File reopened in this tab.')}
  useEffect(()=>{if(!intakeHistoryAllowed)setRecentFiles([])},[intakeHistoryAllowed])
  useEffect(()=>{if(heldSource&&heldSource.path!==location.pathname)holdSource(null)},[heldSource,location.pathname])
  useEffect(()=>{
    if(focusIntake.current&&intakeHeading.current){
      focusIntake.current=false;intakeHeading.current.focus({preventScroll:true});intakeHeading.current.scrollIntoView({block:'nearest'})
    }
  },[files])
  useEffect(()=>{
    const media=matchMedia('(prefers-color-scheme: dark)')
    const update=()=>{document.documentElement.dataset.theme=theme==='system'?(media.matches?'dark':'light'):theme}
    update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update)
  },[theme])
  useEffect(()=>{setMobile(false);window.scrollTo(0,0)},[location.pathname])
  useEffect(()=>{
    if(!selectionNavigated.current||palette||!location.pathname.startsWith('/tools/'))return
    let attempts=0,frame=0
    const focusWorkspace=()=>{
      const heading=document.querySelector<HTMLElement>('.workspace-header h1')
      // Wait for Radix's closing focus scope to release the underlying route.
      if(heading&&!document.querySelector('[data-paperclip-search]')){
        heading.focus({preventScroll:true})
        if(document.activeElement===heading)return
      }
      if(++attempts<60)frame=requestAnimationFrame(focusWorkspace)
    }
    frame=requestAnimationFrame(focusWorkspace)
    return()=>cancelAnimationFrame(frame)
  },[location.key,location.pathname,palette])
  useEffect(()=>{if(palette&&activeEntry)document.getElementById('search-option-'+activeEntry.id)?.scrollIntoView({block:'nearest'})},[activeEntry,palette])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(!(e.metaKey||e.ctrlKey)||e.altKey||e.shiftKey)return
      if(e.key.toLowerCase()==='k'){e.preventDefault();if(document.querySelector('[data-paperclip-search]'))setPalette(false);else openSearch()}
      if(e.key.toLowerCase()==='o'){e.preventDefault();field.current?.click()}
    }
    window.addEventListener('keydown',key)
    return()=>window.removeEventListener('keydown',key)
  },[])
  useEffect(()=>{
    const paste=(e:ClipboardEvent)=>{
      if(e.defaultPrevented||!e.clipboardData||editableTarget(e.target)||document.querySelector('[role="dialog"]'))return
      const batch=clipboardFiles(e.clipboardData)
      if(batch.length){e.preventDefault();void load(batch);return}
      // Do not hijack ordinary editor/utility pastes. The landing intake
      // is the only place where an unaddressed text paste stages a new file.
      if(location.pathname!=='/')return
      try{
        const text=e.clipboardData.getData('text/plain')
        const file=clipboardTextFile(text)
        if(file){e.preventDefault();void load([file],{preview:text.slice(0,180)})}
      }catch(e){setIntakeError(e instanceof Error?e.message:'Could not stage the pasted text.')}
    }
    window.addEventListener('paste',paste)
    return()=>window.removeEventListener('paste',paste)
  },[load,location.pathname])
  const SidebarContent=()=> <><Link className="brand" to="/"><span className="brand-mark"><img src="/paperclip.svg" alt="" width={34} height={34}/></span><span className="brand-name">Paperclip<span className="brand-register" aria-hidden="true">.</span></span></Link>
    <nav className="sidebar-group" aria-label="Workspace"><div className="sidebar-heading">Workspace</div>
      {[[House,'Overview','/'],[Files,'Tool directory','/directory'],[History,'Recent','/recent'],[Star,'Favorites','/favorites']].map(([Icon,word,path])=>{const I=Icon as LucideIcon;return <NavLink end className="nav-item" key={String(path)} to={String(path)}><I size={16}/><span>{String(word)}</span></NavLink>})}
    </nav>
    <nav className="sidebar-group category-nav" aria-label="Tool categories"><div className="sidebar-heading">Tools</div>{categories.map(c=>{const Icon=icons[c];return <NavLink className="nav-item" key={c} to={`/categories/${slug(c)}`}><Icon size={16}/><span>{c}</span><small>{catalog.filter(t=>t.category===c).length}</small></NavLink>})}</nav>
    <div className="sidebar-footer"><NavLink className="nav-item" to="/settings"><Settings size={16}/><span>Settings</span></NavLink></div>
  </>
  const launch=(id:string)=>{selectionNavigated.current=true;setPalette(false);navigate(`/tools/${id}`)}
  return <div className={`app-shell ${collapsed?'sidebar-collapsed':''}`}
    onDragEnter={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();dragDepth.current++;setDrag(true)}}}
    onDragLeave={()=>{dragDepth.current=Math.max(0,dragDepth.current-1);if(!dragDepth.current)setDrag(false)}}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}}
    onDrop={e=>{dragDepth.current=0;setDrag(false);if(e.defaultPrevented)return;const batch=Array.from(e.dataTransfer.files);if(batch.length){e.preventDefault();void load(batch)}}}>
    <a className="skip-link" href="#main">Skip to content</a>
    <nav className="phone-navbar" aria-label="Phone navigation">
      <NavLink end to="/"><House size={19} aria-hidden="true"/><span>Home</span></NavLink>
      <NavLink to="/directory" className={location.pathname.startsWith('/categories/')||location.pathname.startsWith('/tools/')?'phone-context-active':undefined}><Files size={19} aria-hidden="true"/><span>Tools</span></NavLink>
      <button type="button" ref={phoneSearch} className="phone-search" aria-label="Search tools" aria-haspopup="dialog" aria-expanded={palette} onClick={openSearch}><Search size={19} aria-hidden="true"/><span>Search</span></button>
      <NavLink to="/favorites"><Star size={19} aria-hidden="true"/><span>Favorites</span></NavLink>
      <button type="button" ref={phoneMenu} aria-label="Open navigation menu" aria-haspopup="dialog" aria-expanded={mobile} onClick={openNavigation}><Menu size={19} aria-hidden="true"/><span>Menu</span></button>
    </nav>
    <aside className="sidebar"><SidebarContent/></aside>
    <Dialog.Root open={mobile} onOpenChange={setMobile}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="mobile-drawer" onCloseAutoFocus={e=>{e.preventDefault();(navReturn.current??visibleTrigger(phoneMenu.current,mobileOpener.current))?.focus()}}><Dialog.Title className="sr-only">Navigation</Dialog.Title><Dialog.Description className="sr-only">Browse Paperclip workspaces and tools.</Dialog.Description><Dialog.Close className="drawer-close button button-ghost" aria-label="Close navigation"><X size={18}/></Dialog.Close><SidebarContent/></Dialog.Content></Dialog.Portal></Dialog.Root>
    <div className="app-main">
      <header className="topbar">
        <div className="topbar-left"><Button size="icon" variant="ghost" className="sidebar-toggle" aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} onClick={()=>setCollapsed(v=>!v)}><PanelLeft size={19}/></Button><Button size="icon" variant="ghost" ref={mobileOpener} className="mobile-toggle" aria-label="Open navigation" onClick={openNavigation}><PanelLeft size={19}/></Button><Link className="topbar-mobile-brand" to="/" aria-label="Paperclip home"><img src="/paperclip.svg" width="28" height="28" alt=""/><span className="phone-brand-word">Paperclip<span aria-hidden="true">.</span></span></Link><span className="topbar-label">Paperclip<span aria-hidden="true"> / </span>Workbench</span></div>
        <Button variant="secondary" ref={searchOpener} className="search-trigger" onClick={openSearch}><Search size={16}/><span>Search tools</span><kbd><Command size={12}/> K</kbd></Button>
        <div className="topbar-right"><span className="local-status"><i/>On this device</span><Button variant="ghost" size="icon" aria-label="Open files" onClick={()=>openFiles()}><Upload size={17}/></Button></div>
      </header>
      <main id="main" className="main-inner">
        <input type="file" multiple hidden ref={field} onChange={e=>{void load(Array.from(e.currentTarget.files??[]),{append:addToIntake.current});e.currentTarget.value=''}} aria-label="Stage local files"/>
        {intakeError&&<p className="intake-error" role="alert">{intakeError}</p>}
        {files.length>0&&<section className="staging-panel intake-panel" aria-label="File intake">
          <header className="intake-header"><div><span className="index-label">LOCAL FILE INTAKE</span>
            <h2 ref={intakeHeading} tabIndex={-1}>{files.length===1?'File ready':`${files.length} files ready`}</h2>
            <p className="muted">These files are in this tab only. Nothing is uploaded.</p></div>
            <div className="button-row"><Button variant="secondary" onClick={()=>openFiles(true)}><Upload size={15} aria-hidden="true"/> Add files</Button><Button variant="ghost" onClick={()=>{fileSeq.current++;setFiles([]);setIntakeError('');setNotice('Staged files cleared.')}}>Clear intake</Button></div></header>
          <ul className="intake-files">{files.map(f=><li key={f.id}><FileText size={18} aria-hidden="true"/><div className="intake-file-name"><strong>{f.file.name}</strong><small>{formatLabel(f)} · {displaySize(f.file.size)}{f.detection==='signature'?' · detected from contents':''}</small></div><Button type="button" variant="ghost" size="icon" aria-label={`Remove ${f.file.name}`} onClick={()=>{fileSeq.current++;setFiles(s=>s.filter(x=>x.id!==f.id));setIntakeError('')}}><X size={16} aria-hidden="true"/></Button></li>)}</ul>
          {files.length===1&&files[0].preview&&<pre className="intake-preview" aria-label="Pasted text preview">{files[0].preview}</pre>}
          {activeTool&&!activeAccepts&&<p className="muted">This workspace doesn’t accept the staged selection. Open it in a compatible tool below.</p>}
          <div className="intake-suggestions"><span className="index-label">OPEN WITH</span><div className="button-row" id="intake-compatible-tools">
            {candidates.slice(0,showAllCompatible?undefined:5).map((t,i)=><Button variant={i===0?'default':'secondary'} asChild key={t.id}><Link to={`/tools/${t.id}`}>{t.name}{i===0&&<ArrowRight size={15} aria-hidden="true"/>}</Link></Button>)}
          </div>{candidates.length>5&&<Button type="button" variant="ghost" aria-controls="intake-compatible-tools" aria-expanded={showAllCompatible} onClick={()=>setShowAllCompatible(v=>!v)}>{showAllCompatible?'Show fewer tools':'Show more compatible tools'}</Button>}</div>
        </section>}
        <Routes>
          <Route path="/" element={<Home openFiles={()=>openFiles()} openSearch={openSearch} paste={()=>void pasteFromClipboard()}/>}/>
          <Route path="/directory" element={<CategoryResults/>}/>
          <Route path="/categories/:category" element={<Category/>}/>
          <Route path="/tools/:tool" element={<Workspace files={workspaceFiles} onOutput={f=>void load([f],{handoff:true})}/>}/>
          <Route path="/recent" element={<ListPage kind="recent" files={recentFiles} reopen={reopen} clearFiles={()=>setRecentFiles([])}/>}/>
          <Route path="/favorites" element={<ListPage kind="favorites"/>}/>
          <Route path="/settings" element={<PreferencePage/>}/>
          <Route path="/privacy" element={<Privacy/>}/>
          <Route path="*" element={<Title title="Page not found" description="Choose a working tool from Workspace or search."/>}/>
        </Routes>
      </main>
      <footer className="app-footer"><span>Paperclip / browser-local workbench</span><Link to="/directory">Directory</Link><Link to="/privacy">Privacy</Link></footer>
    </div>
    {drag&&<div className="drop-overlay" aria-hidden="true"><Upload size={28}/>Drop files into Paperclip</div>}
    <div className="sr-only" role="status">{notice}</div>
    {!files.length&&notice&&<div className="toast-notice"><span>{notice}</span><Button variant="ghost" size="icon" aria-label="Dismiss status" onClick={()=>setNotice('')}><X size={15}/></Button></div>}
    <Dialog.Root open={palette} onOpenChange={setPalette}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content data-paperclip-search className="command-dialog" onCloseAutoFocus={e=>{e.preventDefault();if(!selectionNavigated.current)(returnFocus.current??visibleTrigger(phoneSearch.current,searchOpener.current))?.focus()}}>
      <Dialog.Title className="sr-only">Search tools</Dialog.Title><Dialog.Description className="sr-only">Find a tool. Use up and down arrows and press Enter to open.</Dialog.Description>
      <div className="command-search"><Search size={20}/><input placeholder="Find a tool…" aria-label="Search tools" role="combobox" aria-expanded="true" aria-controls="paperclip-search-results" aria-autocomplete="list" aria-activedescendant={activeEntry?'search-option-'+activeEntry.id:undefined} value={query} onChange={e=>selectQuery(e.target.value)} onKeyDown={e=>{
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(entries.length)setActive(v=>(v+(e.key==='ArrowDown'?1:-1)+entries.length)%entries.length)}
        if(e.key==='Enter'&&activeEntry){e.preventDefault();launch(activeEntry.id)}
      }}/><Dialog.Close className="button button-ghost" aria-label="Close search"><X size={17}/></Dialog.Close></div>
      <div className="command-register"><span>{query.trim()?'MATCHING TOOLS':'TOOLS / QUICK ACCESS'}</span><span>↑ ↓ Navigate · ↵ Open</span></div>
      <ul className="command-results" id="paperclip-search-results" role="listbox" aria-label="Matching tools">{entries.map((t,i)=><li key={t.id} id={'search-option-'+t.id} role="option" aria-selected={i===active} onMouseDown={e=>e.preventDefault()} onClick={()=>launch(t.id)}><span>{t.name}</span><small>{t.category}</small><ChevronRight size={14}/></li>)}</ul>{!entries.length&&<p className="empty-state">No tools match that search. Try a file type or an action.</p>}
    </Dialog.Content></Dialog.Portal></Dialog.Root>
  </div>
}
function ScanArt() {
 return <svg className="scan-art" viewBox="0 0 240 124" fill="none" aria-hidden="true">
  <path d="M120 3v118M26 63h188" stroke="currentColor" strokeWidth=".7" strokeDasharray="2 4" opacity=".46"/>
  <path d="M28 42h42m-29 8h20m109-3h40m-29 8h17M31 78h38m102 0h43m-34 9h18" stroke="currentColor" strokeWidth=".8" opacity=".45"/>
  <path d="M77 34 152 23 166 93 90 102Z" fill="var(--scan-paper,#f2ead9)" stroke="currentColor"/>
  <path d="m90 23 73 8-6 72-73-8z" fill="var(--scan-paper,#fffaf0)" stroke="currentColor" strokeWidth="1.1"/>
  <path d="m97 37 55 6m-56 1 52 6m-53 2 20 2m-22 12 52 6m-53 2 38 4m-39 4 42 4" stroke="currentColor" opacity=".40"/>
  <path d="M110 81 143 46a8 8 0 0 0-11-11l-31 31a11 11 0 0 0 16 16l26-26a5 5 0 0 0-7-7l-25 25" stroke="var(--scan-accent,#2344c8)" strokeWidth="3.1" strokeLinecap="square" strokeLinejoin="round"/>
  <path d="m61 24 7 7m-7 0 7-7m108 64 7 7m-7 0 7-7" stroke="var(--scan-red,#d75028)" strokeWidth="1.2"/>
  <path d="M54 100h16m-8-5v10m111-81h16m-8-5v10" stroke="currentColor" opacity=".45"/>
 </svg>
}
function Home({openFiles,openSearch,paste}:{openFiles:()=>void;openSearch:()=>void;paste:()=>void}){
  usePageTitle('Local tools','A private, browser-based workspace for files, documents, data and everyday tools.')
  const favorites=usePrefs(s=>s.favorites)
  const recent=usePrefs(s=>s.recent)
  const personal=favorites.length?favorites:recent
  const shortcuts=personal.slice(0,4).flatMap(id=>lookup.get(id)??[])
  return <>
    <section className="index-hero">
      <div className="hero-copy"><p className="index-label"><span className="register-dot"/> PAPERCLIP <span aria-hidden="true">/</span> LOCAL WORKBENCH</p>
        <h1>A workbench<br/>for your files.</h1>
        <p className="hero-lead">Open a file or pick a tool. Edit, convert, and inspect it right here, without uploading anything.</p>
        <div className="hero-actions"><Button onClick={openSearch}><Search size={16}/> Find a tool</Button><Link className="editorial-link" to="/directory">Browse all tools <ArrowRight size={16}/></Link></div>
        <p className="hero-meta"><Shield size={13} aria-hidden="true"/> No account required <span>·</span> Processing stays in this browser <span>·</span> <button type="button" className="intake-paste" onClick={paste}>Paste from clipboard</button></p>
      </div>
      <button className="scan-bed" onClick={openFiles}>
        <span className="scan-corner c-tl"/><span className="scan-corner c-tr"/><span className="scan-corner c-bl"/><span className="scan-corner c-br"/>
        <span className="scan-register" aria-hidden="true"><span>FILE INTAKE</span><Upload size={16} aria-hidden="true"/></span>
        <ScanArt/>
        <strong className="scan-title">Drop a file here</strong>
        <span className="scan-description">or click to choose files</span>
        <span className="scan-formats" aria-hidden="true">PDF / IMAGE / DATA / TEXT / WAV</span>
      </button>
    </section>
    <div className="home-strips">
      <IndexSection title="Quick tools" number="01" aside={<Link className="editorial-link" to="/directory">All {catalog.length} tools <ArrowUpRight size={15}/></Link>}><Grid items={catalog.filter(t=>t.featured)}/></IndexSection>
      <IndexSection title="Categories" number="02"><div className="category-index">{categories.map((c,i)=>{
        const Icon=icons[c];return <Link key={c} className="category-cell" to={`/categories/${slug(c)}`}><span className="category-no" aria-hidden="true">{String(i+1).padStart(2,'0')}</span><Icon size={15} aria-hidden="true"/><span className="category-name">{c}</span><span className="category-count">{catalog.filter(t=>t.category===c).length}</span></Link>
      })}</div></IndexSection>
    </div>
    {shortcuts.length>0&&<IndexSection title={favorites.length?'Your favorites':'Recently opened'} number="03" aside={<Link className="editorial-link" to={favorites.length?'/favorites':'/recent'}>View all <ArrowUpRight size={15}/></Link>}><Grid items={shortcuts}/></IndexSection>}
  </>
}
function Category(){const {category}=useParams();const cat=categories.find(c=>slug(c)===category);if(!cat)return <Title title="Category not found" description="Choose a category from the sidebar."/>;return <CategoryResults key={cat} category={cat}/> }
function CategoryResults({category}:{category?:string}){
  const [visible,setVisible]=useState(24),[query,setQuery]=useState(''),[filter,setFilter]=useState('')
  const cat=category??(filter||undefined)
  const filtered=useMemo(()=>matching(query,cat),[query,cat])
  const name=category??'Tool directory'
  usePageTitle(name,'Find a local tool by category, name or file type.')
  return <><header className="directory-head"><span className="index-label">WORKBENCH / INDEX</span><h1>{name}</h1><p>Find a tool by name, action, or file format.</p></header>
    <div className="directory-form">
      <label className="field">Search the directory<input type="search" maxLength={120} placeholder="e.g. resize image, CSV, PDF" value={query} onChange={e=>{setQuery(e.target.value);setVisible(24)}}/></label>
      {!category&&<label className="field">Category<select value={filter} onChange={e=>{setFilter(e.target.value);setVisible(24)}}><option value="">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>}
    </div>
    <div className="directory-toolbar"><span className="index-label">TOOL INDEX</span><span aria-live="polite">{filtered.length} {filtered.length===1?'tool':'tools'}</span></div>
    <Grid items={filtered.slice(0,visible)}/>
    {filtered.length>visible&&<div className="section"><Button variant="secondary" onClick={()=>setVisible(n=>n+24)}>Show more tools</Button></div>}
  </>
}
function Workspace({files,onOutput}:{files:File[];onOutput:(file:File)=>void}){
  const {tool}=useParams();const item=tool?lookup.get(tool):undefined;const visit=usePrefs(s=>s.visit);const reducedMotion=useReducedMotion()
  useEffect(()=>{if(item)visit(item.id)},[item,visit])
  const guide=item?getToolGuide(item.id):undefined
  usePageTitle(item?.name??'Tool not found',guide?.summary??item?.desc??'Choose another tool.')
  if(!item)return <Title title="Tool not found" description="Choose a working tool from the sidebar."/>
  const C=engines[item.engine as keyof typeof engines];
  if(!C)return <Title title="Tool not available" description="This workspace has not been enabled."/>
  const suggestedPdf=['pdf-studio','pdf-page-numbers','images-to-pdf','pdf-viewer']
  const categoryTools=catalog.filter(t=>t.id!==item.id&&t.category===item.category)
  const recommended=item.category==='PDF'?suggestedPdf.flatMap(id=>categoryTools.find(t=>t.id===id)??[]):[]
  const related=[...new Set([...recommended,...categoryTools])].slice(0,3)
  const Icon=icons[item.category]??CircleHelp
  return <>
    <nav className="breadcrumb" aria-label="Breadcrumb"><Link to="/directory">Tool directory</Link><ChevronRight size={13}/><Link to={`/categories/${slug(item.category)}`}>{item.category}</Link><ChevronRight size={13}/><span>{item.name}</span></nav>
    <header className="workspace-header">
      <span className="workspace-mark"><Icon size={24} aria-hidden="true"/></span>
      <div className="workspace-main"><p className="index-label">{item.category} / WORKSPACE</p><h1 tabIndex={-1}>{item.name}</h1><p>{item.desc}</p></div>
      <div className="workspace-actions"><Favorite tool={item}/></div>
    </header>
    <LazyMotion features={loadMotion}><m.div key={item.id} initial={reducedMotion?false:{opacity:.96,y:3}} animate={{opacity:1,y:0}} transition={{duration:.16,ease:'easeOut'}} className="tool-panel">
      <div className="workspace-meta"><span><span className="register-dot"/> ON DEVICE</span>{item.formats.length>0&&<span>{item.formats.includes('*')?'LOCAL FILE':item.formats.map(f=>f.toUpperCase()).join(' / ')}</span>}</div>
      <Suspense fallback={<p className="workspace-loading" role="status">Opening workspace…</p>}><C key={item.id} toolId={item.id} files={files} onOutput={onOutput}/></Suspense>
    </m.div></LazyMotion>
    {guide&&<ToolGuide guide={guide}/>}
    {related.length>0&&<IndexSection title="Related tools" number="→"><Grid items={related}/></IndexSection>}
  </>
}
function ListPage({kind,files=[],reopen,clearFiles}:{kind:'recent'|'favorites';files?:IntakeFile[];reopen?:(file:IntakeFile)=>void;clearFiles?:()=>void}){
  const ids=usePrefs(s=>s[kind])
  const name=kind==='recent'?'Recent':'Favorites'
  usePageTitle(name,'Your local workspace.')
  return <><Title title={name} description={kind==='recent'?'Recently opened tools and files. Files clear when this tab is closed or reloaded.':'Tools you saved to reach them quickly.'}/>
    {kind==='recent'&&<Section title="Recent files in this tab" aside={files.length>0&&<Button variant="ghost" onClick={clearFiles}>Clear file history</Button>}>
      {files.length?<ul className="intake-files recent-file-list">{files.map(f=><li key={f.id}><FileText size={18} aria-hidden="true"/><div className="intake-file-name"><strong>{f.file.name}</strong><small>{formatLabel(f)} · {displaySize(f.file.size)}</small></div><Button variant="secondary" aria-label={`Reopen ${f.file.name}`} onClick={()=>reopen?.(f)}>Reopen</Button></li>)}</ul>:<div className="empty-state">No recent files in this tab.</div>}
    </Section>}
    <Section title={kind==='recent'?'Recent tools':'Saved tools'}><Grid items={ids.flatMap(id=>lookup.get(id)??[])}/></Section></>
}
function PreferencePage(){const pref=usePrefs();usePageTitle('Settings','Choose local preferences for your Paperclip workspace.');return <><Title title="Settings" description="Preferences are stored in this browser."/><div className="tool-panel form-stack"><label className="field">Appearance<select value={pref.theme} onChange={e=>pref.themeSet(e.target.value as typeof pref.theme)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label><label><input type="checkbox" checked={pref.remember} onChange={e=>pref.setRemember(e.target.checked)}/> Remember recent tools and files</label><div><Button variant="secondary" onClick={pref.clear}>Clear recent tools</Button></div></div></>}
function Privacy(){usePageTitle('Privacy','Paperclip does not upload your files.');return <><Title title="Privacy" description="The files you open stay on this device."/><div className="tool-panel form-stack"><p>File processing runs in your browser. Staged and recent files are held in this tab’s memory and clear when you close or reload it. Clipboard access is requested only when you choose Paste from clipboard or use your paste shortcut. Preferences, favorites and optional tool history are saved locally.</p><p>The website must download its own assets. Once a tool is cached on a supported HTTPS origin, it can be reopened offline. No file contents are sent to the backend.</p><Link to="/settings">Manage local preferences</Link></div></>}
