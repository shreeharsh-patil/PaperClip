# Paperclip

Paperclip is a collection of **601 browser tools** across **13 categories** (PDF, Images, Documents & Business, Data, Developer, Text, Design, Media, Security, Files, Social, Career, and Utilities).

The tools run inside your browser via Web Workers, Canvas, and WebAssembly (`qpdf`, `pdfjs-dist`, `pdf-lib`, `fflate`, `qrcode`, `jsqr`). Files are not uploaded and no account is needed.

## Quick start

Use Node.js 22.22.2+ (or 24+):

```sh
npm ci
npm run dev
```

- Web app: Vite dev server (default `http://localhost:5180`)
- Operational & SaaS API (optional for auth, billing, telemetry, and admin): `npm run dev:api` (`http://127.0.0.1:3001/api/openapi.json`)

## Architecture & Key Features

| Layer | Implementation |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite, React Router 7, Tailwind CSS v4, Radix UI, Zustand, IndexedDB (`paperclip-local-v1`), Tiptap, CodeMirror 6 |
| **Local Engines** | Lazy-loaded tool workspaces, 5 custom Web Workers + PDF.js worker, `qpdf` WASM (`pdfstudio`), OOXML `.docx`/`.xlsx`/`.pptx` packaging (`fflate`), ISO QR (`qrcode`/`jsqr`), Code 128B / EAN-13 / UPC-A barcodes, FFT audio DSP |
| **SEO & Static HTML** | `apps/web/scripts/prerender.mjs` generates static HTML for 650+ routes with `SoftwareApplication`, `FAQPage`, `BreadcrumbList`, and `WebSite` JSON-LD, plus `sitemap.xml` and `robots.txt` |
| **SaaS API (`apps/api`)** | Express 5, Helmet, Zod, rate limiting, scrypt + HMAC-SHA256 HTTP-only sessions, CSRF checks, PostgreSQL/Supabase (`apps/api/db/migrations`, applied with `npm run migrate -w @paperclip/api`) with in-memory dev/test fallback |
| **Payments** | Razorpay (INR ₹199 Pro / ₹799 Business, webhook + signature HMAC verification), Stripe (USD checkout + `Stripe-Signature` verification), invoices, cancellation, Business API keys |
| **Admin Console** | `/admin` — user/plan management, anonymized aggregate tool runs, revenue & invoices, feature flags, tool availability controls, sponsor placements, feedback triage, and process health |

## Environment variables

Copy `.env.example` to `.env` before configuring production SEO (`VITE_PUBLIC_URL`, `VITE_GSC_VERIFICATION`), PostgreSQL/Supabase (`DATABASE_URL`), sessions (`SESSION_SECRET`), or Razorpay/Stripe credentials. `VITE_CONTACT_EMAIL` and `VITE_SUPPORT_URL` add a contact address and a tip link; both stay hidden until set.

In production, accounts stay off until `DATABASE_URL` and a strong `SESSION_SECRET` are set, and no-charge sandbox checkout is closed.

The `telemetry_enabled` flag in `/admin` is on by default. While it is on, browsers send the ID and category of each tool opened, plus the page path and type of any uncaught error. Browsers that ask not to be tracked send nothing.

## Verification

```sh
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
npm run test:production
```

## Documentation

- [Architecture](docs/architecture.md)
- [Security & CSP](docs/security.md)
- [Performance](docs/performance.md)
- [Hosting Cost Estimates](docs/hosting-cost-estimate.md)
- [Outstanding Limitations Report](docs/limitations-report.md)
- [Feature Parity Status](docs/feature-parity.md)
