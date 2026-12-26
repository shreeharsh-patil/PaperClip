type RoutedTool = { id: string; reference?: string }

function referenceSlug(reference?: string): string | undefined {
  if (!reference) return undefined
  try {
    return new URL(reference, 'https://jellykit.site').pathname.match(/^\/tools\/([^/]+)\/?$/)?.[1]
  } catch {
    return undefined
  }
}

/** Keep every local ID reachable when multiple tools share a reference URL. */
export function createToolRoutes<T extends RoutedTool>(tools: readonly T[]) {
  const routes = new Map(tools.map(tool => [tool.id, tool] as const))
  for (const tool of tools) {
    const slug = referenceSlug(tool.reference)
    if (slug && !routes.has(slug)) routes.set(slug, tool)
  }

  return {
    find(route: string) {
      return routes.get(route.replace(/\/+$/, ''))
    },
    path(tool: T) {
      const slug = referenceSlug(tool.reference)
      return `/tools/${slug && routes.get(slug)?.id === tool.id ? slug : tool.id}`
    },
  }
}
