import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNull, PDFNumber, PDFObjectCopier, PDFPage, PDFRef, type PDFObject } from 'pdf-lib'

/** Carries the title, author and dates over, for a file rebuilt from the pages of a single PDF. */
export function keepDetails(target: PDFDocument, source: PDFDocument) {
  const copy = <T>(read: () => T | undefined, write: (value: T) => void) => {
    try { const value = read(); if (value !== undefined) write(value) } catch { /* damaged details are left out */ }
  }
  copy(() => source.getTitle(), value => target.setTitle(value))
  copy(() => source.getAuthor(), value => target.setAuthor(value))
  copy(() => source.getSubject(), value => target.setSubject(value))
  copy(() => source.getKeywords(), value => target.setKeywords([value]))
  copy(() => source.getCreator(), value => target.setCreator(value))
  copy(() => source.getCreationDate(), value => target.setCreationDate(value))
}

const name = (key: string) => PDFName.of(key)
type Origin = { source: PDFDocument; index: number }

/**
 * Copies pages without dragging unselected ones along.
 *
 * pdf-lib follows every reference it meets, so a link to page 1 (or a form
 * field shared with it) silently embeds all of page 1 in a file that was
 * supposed to omit it. Page references are blanked while copying, internal
 * links are carried as page numbers and pointed at the new pages in `relink`.
 */
export class PageCopier {
  private origins: (Origin & { page: PDFPage })[] = []
  constructor(private readonly target: PDFDocument) {}

  async copy(source: PDFDocument, indexes: number[]): Promise<PDFPage[]> {
    await source.flush()
    // Synchronous from here on, so overlapping exports never see blanked pages.
    const pages = source.getPages()
    const numberOf = new Map(pages.map((page, index) => [page.ref, index]))
    for (const index of new Set(indexes)) isolatePage(source, pages[index], numberOf)
    const nodes = pages.map(page => page.node)
    pages.forEach(page => source.context.assign(page.ref, PDFNull))
    let copied: PDFPage[]
    try {
      const { context } = this.target
      const copier = PDFObjectCopier.for(source.context, context)
      copied = indexes.map(index => {
        const node = copier.copy(nodes[index])
        return PDFPage.of(node, context.register(node), this.target)
      })
    } finally { pages.forEach((page, i) => source.context.assign(page.ref, nodes[i])) }
    copied.forEach((page, i) => this.origins.push({ source, index: indexes[i], page }))
    return copied
  }

  /** Call once every page is in place, just before saving. */
  relink() {
    const placed = new Set(this.target.getPages().map(page => page.ref))
    const origins = this.origins.filter(origin => placed.has(origin.page.ref))
    for (const origin of origins) {
      const annotations = origin.page.node.Annots()
      if (!annotations) continue
      const context = this.target.context
      const targetFor = (index: number) => origins.find(item => item.source === origin.source && item.index === index)?.page.ref
      for (let i = 0; i < annotations.size(); i++) {
        const annotation = context.lookup(annotations.get(i))
        if (!(annotation instanceof PDFDict)) continue
        const action = context.lookup(annotation.get(name('A')))
        for (const [holder, key] of [[annotation, 'Dest'], [action, 'D']] as const) {
          if (!(holder instanceof PDFDict)) continue
          const destination = context.lookup(holder.get(name(key)))
          if (!(destination instanceof PDFArray) || !destination.size()) continue
          const first = destination.get(0)
          if (!(first instanceof PDFNumber)) continue
          if (holder === action && holder.get(name('S')) !== name('GoTo')) continue
          const ref = targetFor(first.asNumber())
          if (ref) destination.set(0, ref)
          else if (holder === annotation) annotation.delete(name('Dest'))
          else annotation.delete(name('A'))
        }
      }
    }
  }
}

function isolatePage(source: PDFDocument, page: PDFPage, numberOf: Map<PDFRef, number>) {
  const { context } = source
  page.node.delete(name('B'))
  const annotations = page.node.Annots()
  if (!annotations) return
  const number = (holder: PDFDict, key: string) => {
    const destination = context.lookup(holder.get(name(key)))
    if (!(destination instanceof PDFArray) || !destination.size()) return
    const first = destination.get(0)
    const index = first instanceof PDFRef ? numberOf.get(first) : undefined
    if (index !== undefined) destination.set(0, PDFNumber.of(index))
  }
  const cleanAction = (value: PDFObject | undefined, seen = new Set<PDFObject>()) => {
    const action = context.lookup(value)
    if (action instanceof PDFArray) { action.asArray().forEach(item => cleanAction(item, seen)); return }
    if (!(action instanceof PDFDict) || seen.has(action)) return
    seen.add(action)
    if (action.get(name('S')) === name('GoTo')) number(action, 'D')
    // Structure destinations and field lists point back into the source document.
    for (const key of ['SD', 'Fields']) action.delete(name(key))
    if (action.get(name('S')) === name('Hide')) action.delete(name('T'))
    cleanAction(action.get(name('Next')), seen)
  }
  for (let i = 0; i < annotations.size(); i++) {
    const annotation = context.lookup(annotations.get(i))
    if (!(annotation instanceof PDFDict)) continue
    annotation.delete(name('P'))
    annotation.delete(name('StructParent'))
    number(annotation, 'Dest')
    cleanAction(annotation.get(name('A')))
    const extra = context.lookup(annotation.get(name('AA')))
    if (extra instanceof PDFDict) extra.keys().forEach(key => cleanAction(extra.get(key)))
    if (annotation.get(name('Subtype')) === name('Widget')) detachField(source, annotation)
  }
}

/** Folds inherited field settings into the widget, then cuts the link to its siblings. */
function detachField(source: PDFDocument, widget: PDFDict) {
  const { context } = source
  let parent = context.lookup(widget.get(name('Parent')))
  for (let depth = 0; parent instanceof PDFDict && depth < 30; depth++) {
    for (const key of ['FT', 'Ff', 'V', 'DA', 'Q', 'MaxLen', 'Opt', 'T']) {
      const value = parent.get(name(key))
      if (value && !widget.has(name(key))) widget.set(name(key), value)
    }
    parent = context.lookup(parent.get(name('Parent')))
  }
  widget.delete(name('Parent'))
}
