import { describe, expect, it } from 'vitest'
import tools from './tools.json'
import reference from '../../../docs/jellykit-inventory.json'
import { createToolRoutes } from './tool-routes'

describe('tool routes', () => {
  it('keeps each catalog ID and generated link pointed at the same tool', () => {
    const routes = createToolRoutes(tools)
    for (const tool of tools) {
      expect(routes.find(tool.id)?.id, tool.id).toBe(tool.id)
      expect(routes.find(routes.path(tool).slice('/tools/'.length))?.id, tool.id).toBe(tool.id)
    }
  })

  it('opens an analog for every reference route in the recorded inventory', () => {
    const routes = createToolRoutes(tools)
    const missing = reference.tools.filter(tool => !routes.find(tool.slug)).map(tool => tool.slug)
    expect(missing).toEqual([])
  })

  it('never lets a reference alias replace another tool ID', () => {
    const first = { id: 'reading-time', reference: '/tools/reading-time/' }
    const second = { id: 'reading-time-analyzer', reference: '/tools/reading-time/' }
    const routes = createToolRoutes([first, second])
    expect(routes.find('reading-time/')).toBe(first)
    expect(routes.path(second)).toBe('/tools/reading-time-analyzer')
  })

  it('uses a reference alias when it is available and falls back for an invalid reference', () => {
    const tools = [
      { id: 'merge-pdf', reference: '/tools/pdf-merge/' },
      { id: 'other-pdf', reference: '/tools/pdf-merge/' },
      { id: 'broken', reference: 'http://[' },
    ]
    const routes = createToolRoutes(tools)
    expect(routes.find('pdf-merge')).toBe(tools[0])
    expect(routes.path(tools[0])).toBe('/tools/pdf-merge')
    expect(routes.path(tools[1])).toBe('/tools/other-pdf')
    expect(routes.path(tools[2])).toBe('/tools/broken')
  })
})
