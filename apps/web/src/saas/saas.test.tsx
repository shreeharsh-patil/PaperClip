// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AccountPage from './AccountPage'
import AdminPage from './AdminPage'
import { billingApi, DEFAULT_PUBLIC_CONFIG, OFFLINE_MESSAGE, telemetryApi, type PublicConfig } from './api'
import { FeedbackForm } from './FeedbackForm'
import { describeError, disabledToolReason, useToolTelemetry } from './hooks'
import PricingPage from './PricingPage'
import { SponsorSlot } from './SponsorSlot'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const config: PublicConfig = { ...DEFAULT_PUBLIC_CONFIG, accountsEnabled: true, flags: { pro_billing_enabled: true, telemetry_enabled: true, ads_enabled: true } }
const user = { id: 'u', email: 'a@example.com', name: 'A', role: 'user', plan: 'free', createdAt: '2026-01-01' }
type Reply = { status?: number; body?: unknown }
function stubApi(routes: Record<string, Reply>) {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url)
    const hit = routes[url]
    return hit ? Response.json(hit.body ?? {}, { status: hit.status ?? 200 }) : new Response('', { status: 502, headers: { 'content-type': 'text/plain' } })
  })
  return calls
}
const show = (page: React.ReactElement, at = '/') => render(<MemoryRouter initialEntries={[at]}>{page}</MemoryRouter>)

describe('without an API', () => {
  it('shows one calm notice, disables checkout and hides the sign-in form', async () => {
    const calls = stubApi({})
    show(<PricingPage />)
    await screen.findByText(OFFLINE_MESSAGE)
    expect(calls).toEqual(['/api/config/public'])
    for (const b of screen.getAllByRole('button', { name: 'Not available right now' })) expect((b as HTMLButtonElement).disabled).toBe(true)
    expect(document.title).toBe('Pricing · Paperclip')
    cleanup()
    show(<AccountPage />)
    await screen.findByText(OFFLINE_MESSAGE)
    expect(screen.queryByRole('form')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    cleanup()
    show(<AdminPage />)
    await screen.findByText(OFFLINE_MESSAGE)
  })
})

describe('pages', () => {
  it('does not offer checkout when payments are neither live nor in test mode', async () => {
    stubApi({ '/api/config/public': { body: config }, '/api/auth/me': { body: { user, subscription: null } } })
    show(<PricingPage />)
    await screen.findByText(/Razorpay payments are not set up on this site/)
    expect(screen.queryByRole('button', { name: /^Get/ })).toBeNull()
  })

  it('turns a failed click into a readable message', async () => {
    stubApi({
      '/api/config/public': { body: config },
      '/api/auth/me': { body: { user, subscription: null } },
      '/api/billing/invoices': { body: { invoices: [] } },
      '/api/account/api-keys': { body: { keys: [] } },
      '/api/auth/logout': { status: 500, body: { error: 'internal_error' } },
    })
    show(<AccountPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/failed on the server/)
  })

  it('maps API error codes and accepts empty 204 answers', async () => {
    stubApi({ '/api/billing/cancel': { status: 409, body: { error: 'cancel_needs_support' } } })
    await expect(billingApi.cancel()).rejects.toThrow(/contact support/)
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }))
    await expect(telemetryApi.toolUse('pdf-merge', 'PDF')).resolves.toBeUndefined()
  })
})

describe('mountable pieces', () => {
  it('counts a tool once, and never without the flag', async () => {
    const calls = stubApi({ '/api/telemetry/tool-use': { body: {} } })
    function Probe({ on, id }: { on: boolean; id: string }) {
      useToolTelemetry({ state: 'online', config: { ...config, flags: { telemetry_enabled: on } } }, { id, category: 'PDF' })
      return null
    }
    render(<Probe on={false} id="test-off" />)
    render(<><Probe on id="test-on" /><Probe on id="test-on" /></>)
    await waitFor(() => expect(calls).toHaveLength(1))
  })

  it('keeps messages and paths out of error reports', () => {
    expect(describeError(new TypeError('secret.pdf is broken'), 'https://x.test/assets/app.js?v=1', 12)).toBe('TypeError at app.js:12')
    expect(describeError('secret')).toBe('Error')
  })

  it('reports paused tools, hides sponsors for paid plans and feedback without an API', () => {
    const paused = { ...config, disabledTools: [{ toolId: 'a', enabled: false, reason: '' }, { toolId: 'b', enabled: true, reason: 'x' }] }
    expect(disabledToolReason(paused, 'a')).toMatch(/Paused/)
    expect(disabledToolReason(paused, 'b')).toBeNull()
    const ads = { ...config, ads: [{ id: '1', slot: 'footer-sponsor', title: 'Acme', body: 'Copy', ctaLabel: 'Visit', ctaUrl: 'https://acme.test', active: true }] }
    const { rerender } = render(<SponsorSlot slot="footer-sponsor" config={ads} />)
    expect(screen.getByRole('link', { name: 'Visit' }).getAttribute('rel')).toContain('sponsored')
    rerender(<SponsorSlot slot="footer-sponsor" config={ads} userPlan="pro" />)
    expect(screen.queryByRole('link')).toBeNull()
    render(<FeedbackForm state="offline" />)
    expect(screen.queryByRole('form')).toBeNull()
  })
})
