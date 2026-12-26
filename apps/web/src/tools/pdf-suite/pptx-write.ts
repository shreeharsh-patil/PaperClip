import { zipSync } from 'fflate'
import { escapeXml } from './rich-doc'

export type DeckSlide = { image?: { png: Uint8Array; width: number; height: number }; title?: string; bullets?: string[]; notes?: string }

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const TYPE = 'application/vnd.openxmlformats-officedocument.presentationml'
const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
const MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
const theme = () => {
  const color = (tag: string, value: string) => `<a:${tag}><a:srgbClr val="${value}"/></a:${tag}>`
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>'
  return `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Paperclip"><a:themeElements><a:clrScheme name="Paperclip">${color('dk1', '0F172A')}${color('lt1', 'FFFFFF')}${color('dk2', '334155')}${color('lt2', 'EFF6FF')}${['1D4ED8', '0F766E', 'B45309', '9D174D', '4D7C0F', '6D28D9'].map((value, i) => color(`accent${i + 1}`, value)).join('')}${color('hlink', '1D4ED8')}${color('folHlink', '6D28D9')}</a:clrScheme><a:fontScheme name="Paperclip"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Paperclip"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${[6350, 12700, 19050].map(w => `<a:ln w="${w}">${fill}</a:ln>`).join('')}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
}
const rels = (items: [string, string][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`
const box = (x: number, y: number, cx: number, cy: number) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`
const lines = (text: string[], props: string, para = '') => text.map(line => `<a:p>${para}${line ? `<a:r><a:rPr lang="en-US" ${props}/><a:t>${escapeXml(line)}</a:t></a:r>` : ''}</a:p>`).join('') || '<a:p/>'

/** Builds a complete PresentationML package (master, layout and theme included) that PowerPoint opens without repair. */
export function createPptx(slides: DeckSlide[]): Uint8Array {
  if (!slides.length) throw new Error('Provide at least one slide.')
  const picture = slides.find(slide => slide.image)?.image
  // PowerPoint slides share one size, 1–56 inches a side: follow the first picture's shape.
  const ratio = picture ? Math.min(4, Math.max(.25, picture.height / picture.width)) : 9 / 16
  const cx = ratio > 1 ? Math.round(12192000 / ratio) : 12192000, cy = ratio > 1 ? 12192000 : Math.round(12192000 * ratio)
  const text: Record<string, string> = {}
  const files: Record<string, Uint8Array> = {}
  const overrides: [string, string][] = [
    ['/ppt/presentation.xml', `${TYPE}.presentation.main+xml`], ['/ppt/slideMasters/slideMaster1.xml', `${TYPE}.slideMaster+xml`],
    ['/ppt/slideLayouts/slideLayout1.xml', `${TYPE}.slideLayout+xml`], ['/ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'],
  ]
  const hasNotes = slides.some(slide => slide.notes?.trim())
  const presentation: [string, string][] = [['slideMaster', 'slideMasters/slideMaster1.xml']]

  slides.forEach((slide, index) => {
    const n = index + 1
    const links: [string, string][] = [['slideLayout', '../slideLayouts/slideLayout1.xml']]
    let shapes = ''
    if (slide.image) {
      files[`ppt/media/image${n}.png`] = slide.image.png
      links.push(['image', `../media/image${n}.png`])
      const scale = Math.min(cx / slide.image.width, cy / slide.image.height)
      const w = Math.round(slide.image.width * scale), h = Math.round(slide.image.height * scale)
      shapes += `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ${n}" descr="Page ${n}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${box(Math.round((cx - w) / 2), Math.round((cy - h) / 2), w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
    }
    if (slide.title !== undefined) shapes += `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${lines([slide.title], '')}</p:txBody></p:sp>`
    if (slide.bullets) shapes += `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Content"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr><a:lstStyle/>${lines(slide.bullets, '')}</p:txBody></p:sp>`
    if (slide.notes?.trim()) {
      links.push(['notesSlide', `../notesSlides/notesSlide${n}.xml`])
      overrides.push([`/ppt/notesSlides/notesSlide${n}.xml`, `${TYPE}.notesSlide+xml`])
      text[`ppt/notesSlides/notesSlide${n}.xml`] = `<p:notes ${NS}><p:cSld><p:spTree>${GROUP}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${lines(slide.notes.split('\n'), '')}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`
      text[`ppt/notesSlides/_rels/notesSlide${n}.xml.rels`] = rels([['notesMaster', '../notesMasters/notesMaster1.xml'], ['slide', `../slides/slide${n}.xml`]])
    }
    text[`ppt/slides/slide${n}.xml`] = `<p:sld ${NS}><p:cSld><p:spTree>${GROUP}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
    text[`ppt/slides/_rels/slide${n}.xml.rels`] = rels(links)
    overrides.push([`/ppt/slides/slide${n}.xml`, `${TYPE}.slide+xml`])
    presentation.push(['slide', `slides/slide${n}.xml`])
  })

  const pad = Math.round(cx * .06)
  const holder = (id: number, label: string, ph: string, frame: string, body = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${label}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${frame}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr ${body}/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${label}</a:t></a:r></a:p></p:txBody></p:sp>`
  const master = holder(2, 'Title', 'type="title"', box(pad, Math.round(cy * .08), cx - pad * 2, Math.round(cy * .17)), 'anchor="ctr"')
    + holder(3, 'Text', 'type="body" idx="1"', box(pad, Math.round(cy * .28), cx - pad * 2, Math.round(cy * .62)))
  const bullets = Array.from({ length: 5 }, (_, i) => `<a:lvl${i + 1}pPr marL="${285750 + i * 457200}" indent="-285750"><a:spcBef><a:spcPts val="900"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${2400 - i * 200}"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${i + 1}pPr>`).join('')
  text['ppt/slideMasters/slideMaster1.xml'] = `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}${master}</p:spTree></p:cSld>${MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4000" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${bullets}</p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`
  text['ppt/slideMasters/_rels/slideMaster1.xml.rels'] = rels([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']])
  text['ppt/slideLayouts/slideLayout1.xml'] = `<p:sldLayout ${NS} type="obj" preserve="1"><p:cSld name="Title and Content"><p:spTree>${GROUP}${master}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`
  text['ppt/slideLayouts/_rels/slideLayout1.xml.rels'] = rels([['slideMaster', '../slideMasters/slideMaster1.xml']])
  text['ppt/theme/theme1.xml'] = theme()
  if (hasNotes) {
    presentation.push(['notesMaster', 'notesMasters/notesMaster1.xml'])
    overrides.push(['/ppt/notesMasters/notesMaster1.xml', `${TYPE}.notesMaster+xml`], ['/ppt/theme/theme2.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'])
    text['ppt/theme/theme2.xml'] = theme()
    text['ppt/notesMasters/notesMaster1.xml'] = `<p:notesMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr>${box(685800, 1143000, 5486400, 3086100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>${holder(3, 'Notes', 'type="body" idx="1"', box(685800, 4400550, 5486400, 3600450))}</p:spTree></p:cSld>${MAP}</p:notesMaster>`
    text['ppt/notesMasters/_rels/notesMaster1.xml.rels'] = rels([['theme', '../theme/theme2.xml']])
  }
  const notesId = presentation.findIndex(([type]) => type === 'notesMaster') + 1
  text['ppt/presentation.xml'] = `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${notesId ? `<p:notesMasterIdLst><p:notesMasterId r:id="rId${notesId}"/></p:notesMasterIdLst>` : ''}<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`
  text['ppt/_rels/presentation.xml.rels'] = rels(presentation)
  text['_rels/.rels'] = rels([['officeDocument', 'ppt/presentation.xml']])
  text['[Content_Types].xml'] = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${overrides.map(([path, type]) => `<Override PartName="${path}" ContentType="${type}"/>`).join('')}</Types>`
  const encoder = new TextEncoder()
  for (const [path, xml] of Object.entries(text)) files[path] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${xml}`)
  return zipSync(files)
}
