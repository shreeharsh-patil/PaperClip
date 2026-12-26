import { useEffect, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

const env = import.meta.env as Record<string, string | undefined>
/** Set these when you deploy. Links stay hidden until they point somewhere real. */
export const SUPPORT_URL = /^https:\/\//.test(env.VITE_SUPPORT_URL ?? '') ? env.VITE_SUPPORT_URL : undefined
export const CONTACT_EMAIL = env.VITE_CONTACT_EMAIL?.includes('@') ? env.VITE_CONTACT_EMAIL : undefined

export const isApple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const MOD = isApple ? '⌘' : 'Ctrl'

export function usePageTitle(title: string, desc: string) {
  const loc = useLocation()
  useEffect(() => {
    document.title = title.startsWith('Paperclip') ? title : `${title} · Paperclip`
    document.querySelector('meta[name="description"]')?.setAttribute('content', desc)
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (canonical) canonical.href = new URL(loc.pathname, env.VITE_PUBLIC_URL || location.origin).href
  }, [title, desc, loc.pathname])
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="page-heading">
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </header>
  )
}

export function NotFound({ title, description }: { title: string; description: string }) {
  usePageTitle(title, description)
  return <PageHead title={title}>{description}</PageHead>
}
