import type { PublicConfig } from './api'

type Props = {
  slot: 'directory-top' | 'workspace-bottom' | 'footer-sponsor'
  config: PublicConfig
  userPlan?: 'free' | 'pro' | 'business'
}

export function SponsorSlot({ slot, config, userPlan = 'free' }: Props) {
  if (userPlan === 'pro' || userPlan === 'business') return null
  if (!config.flags.ads_enabled) return null
  const ad = config.ads.find(a => a.active && a.slot === slot)
  if (!ad) return null

  return (
    <aside className="sponsor-slot" aria-label="Sponsor">
      <div>
        <div className="sponsor-slot-label">Sponsor</div>
        <strong>{ad.title}</strong> <span>{ad.body}</span>
      </div>
      <a className="button" href={ad.ctaUrl} target="_blank" rel="noopener noreferrer sponsored">
        {ad.ctaLabel}
      </a>
    </aside>
  )
}
