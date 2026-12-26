import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_PUBLIC_CONFIG, fetchMe, loadPublicSession, telemetryApi, type ApiState, type AuthUser, type PublicConfig, type SubscriptionInfo } from './api'

export type SaasSession = {
  state: 'loading' | ApiState
  config: PublicConfig
  user: AuthUser | null
  subscription: SubscriptionInfo | null
}

const INITIAL: SaasSession = { state: 'loading', config: DEFAULT_PUBLIC_CONFIG, user: null, subscription: null }

/** Loads public config, then the signed-in user. Never throws: without an API, `state` is 'offline'. */
export function useSaasSession() {
  const [session, setSession] = useState<SaasSession>(INITIAL)

  const refresh = useCallback(async (): Promise<SaasSession> => {
    const { state, config } = await loadPublicSession()
    let next: SaasSession = { state, config, user: null, subscription: null }
    if (state === 'online') {
      try {
        next = { ...next, ...await fetchMe() }
      } catch {
        next = { ...next, state: 'offline' }
      }
    }
    setSession(next)
    return next
  }, [])

  useEffect(() => { void refresh() }, [refresh])
  return { ...session, refresh }
}

export function useDocumentTitle(title: string) {
  useEffect(() => { document.title = `${title} · Paperclip` }, [title])
}

/** The admin's reason when this tool is paused, otherwise null. */
export function disabledToolReason(config: PublicConfig, toolId: string): string | null {
  const control = config.disabledTools.find(t => t.toolId === toolId && !t.enabled)
  return control ? control.reason || 'Paused by the site administrator.' : null
}

const optedOut = () =>
  navigator.doNotTrack === '1' || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true

const counted = new Set<string>()

/**
 * Counts one anonymous visit per tool per page load: tool ID and category only.
 * Off when the API is absent, the telemetry flag is off, or the browser asks not to be tracked.
 */
export function useToolTelemetry(session: Pick<SaasSession, 'state' | 'config'>, tool: { id: string; category: string } | undefined) {
  const enabled = (session.state === 'online' || session.state === 'disabled') && session.config.flags.telemetry_enabled === true
  const id = tool?.id
  const category = tool?.category
  useEffect(() => {
    if (!enabled || !id || !category || counted.has(id) || optedOut()) return
    counted.add(id)
    void telemetryApi.toolUse(id, category).catch(() => {})
  }, [enabled, id, category])
}

/** Only the error type and script position: messages can quote file names or document text. */
export function describeError(error: unknown, filename = '', line = 0): string {
  const name = error instanceof Error ? error.name : 'Error'
  const script = filename.split(/[?#]/)[0]!.split('/').pop()
  return `${name}${script ? ` at ${script}:${line}` : ''}`.slice(0, 300)
}

/** Reports uncaught errors, at most 5 per page load. Same opt-outs as useToolTelemetry. */
export function useClientErrorReports(session: Pick<SaasSession, 'state' | 'config'>) {
  const enabled = (session.state === 'online' || session.state === 'disabled') && session.config.flags.telemetry_enabled === true
  useEffect(() => {
    if (!enabled || optedOut()) return
    let left = 5
    const seen = new Set<string>()
    const report = (message: string) => {
      if (left <= 0 || seen.has(message)) return
      left--
      seen.add(message)
      void telemetryApi.clientError(location.pathname.slice(0, 140), message).catch(() => {})
    }
    const onError = (e: ErrorEvent) => report(describeError(e.error, e.filename, e.lineno))
    const onRejection = (e: PromiseRejectionEvent) => report(`Unhandled ${describeError(e.reason)}`)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [enabled])
}
