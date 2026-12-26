# Hosting Cost Estimates & Infrastructure Architecture

Paperclip is engineered so the free tier scales to high organic traffic with near-zero marginal server cost.

## Cost Model

1. **Static & Edge CDN Tier (`apps/web/dist`):**
   - All 601+ tool pages are prerendered into static HTML at build time (`scripts/prerender.mjs`) and served via CDN with immutable `/assets/*` caching (`max-age=31536000`).
   - File processing (PDF, image, audio, video, CSV, JSON, ZIP, QR) executes 100% on the user's device via Web Workers, Canvas, and WebAssembly (`qpdf`).
   - **Result:** 0 server CPU seconds and 0 server bandwidth per document conversion.

2. **Operational & SaaS API (`apps/api`):**
   - Handles only lightweight JSON requests: `/api/health/*`, `/api/config/public`, `/api/auth/*`, `/api/billing/*`, `/api/webhooks/*`, `/api/admin/*`, and optional aggregate telemetry counts.
   - Serverless-friendly on Vercel Functions or a single small Node.js container (`512 MB RAM`).

3. **Database (`PostgreSQL / Supabase`):**
   - Stores only accounts, subscriptions, invoices, feature flags, ad placements, and aggregate tool counters. Zero document payloads.

## Estimated Monthly Infrastructure Costs

| Traffic Tier | Static Web (Vercel / Cloudflare) | API Compute | PostgreSQL (Supabase) | Total Est. / Month |
| --- | --- | --- | --- | --- |
| **Launch (0–50k visits/mo)** | $0 (Hobby / Free CDN) | $0 (Serverless free tier) | $0 (Supabase Free 500 MB) | **$0** |
| **Growth (50k–500k visits/mo)** | $20 (Vercel Pro / $0 CF Pages) | Included | $25 (Supabase Pro) | **$25–$45** |
| **Scale (1M+ visits/mo)** | $20–$40 (CDN bandwidth) | $20 (Dedicated Node worker) | $25–$50 (Pooled Postgres) | **$65–$110** |

*Note: If optional server-side heavy conversion workloads (such as neural OCR or headless LibreOffice rendering) are added in Phase 4, deploy them on an isolated worker queue outside Vercel's serverless execution limits.*
