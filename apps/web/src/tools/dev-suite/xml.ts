/** The browser's own XML error with its position, or an empty string when the document is well-formed. */
export function xmlError(source: string): string {
  const doc = new DOMParser().parseFromString(source.trimStart(), 'application/xml')
  const namespaces = ['http://www.w3.org/1999/xhtml', 'http://www.mozilla.org/newlayout/xml/parsererror.xml']
  const error = namespaces.map(namespace => doc.getElementsByTagNameNS(namespace, 'parsererror')[0]).find(Boolean)
  if (!error) return ''
  const detail = (error.querySelector('div') ?? error).textContent?.trim().split('\n')[0]
  return `Invalid XML: ${detail || 'the document is not well-formed.'}`
}
