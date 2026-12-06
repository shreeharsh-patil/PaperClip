# Paperclip

Paperclip is a privacy-first web toolkit. It is an independent implementation with original branding, inspired by the public functionality of [Jellykit](https://jellykit.site/). The target is 600 distinct working tools. This is an in-progress build, not a claim of complete parity.

## Get started

Use Node.js 22.22.2 or later within the supported LTS versions in `package.json`.

```sh
npm ci
npm run dev
```

Open the Vite URL shown in the terminal. The web workspace does not need the API. To run the small operational API separately, run `npm run dev:api` and visit `http://localhost:3001/api/openapi.json`.

| Workspace | Available operations |
| --- | --- |
| PDF | Merge, split, rotate, extract, and reorder; viewer/search and text/image exports; PDF Studio for multi-file page organization and visible text marks; configurable page numbers; combine raster images into PDF pages. |
| Images | Screenshot Studio for local PNG framing with padding, canvas, background, and shadow; resize, rotate, crop, convert, batch resize, blur, sharpen, grayscale, watermark and inspect or strip metadata. |
| Data | CSV and JSON studios, ordered CSV cleaning with undo/redo, five chart types with SVG/data exports, YAML/JSON conversion, CSV/TSV, JSON Lines and sample-derived TypeScript. |
| Files and developer | Safe ZIP creation, inspection and per-entry extraction; JSON, HTML, CSS and JavaScript formatters. |
| Media | Trim, reverse, adjust, fade, normalize and inspect supported WAV files locally; PCM16 WAV output. |
| Social | Create share cards, captioned images, profile pictures, memes, contact sheets and code images. |
| Editors | Tiptap rich text and CodeMirror Markdown with sanitized preview/export. |
| Utilities | Text inspection and transformation, ten calculators, date arithmetic, design generators, Base64, URI encoding, timestamps, UUIDs, random passwords, SHA hashes, and file inspection. |

The global workspace includes search, favorites, recent tools, local preferences, and file staging and recommendations. Press Ctrl/Cmd+K to search or Ctrl/Cmd+O to choose local files. No accounts, analytics or upload endpoint are needed.

## Verification and deployment

```sh
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
npm run test:production
```

To produce deployable static Web HTML with canonical links and sitemap, set `VITE_PUBLIC_URL` to the actual HTTPS deployment origin before running `npm run build`. Deploy `apps/web/dist` at the root of that origin. Serve existing prerendered directory index files before any SPA fallback. Use the included _headers on hosts that support it, or apply the equivalent HTTP response headers per [deployment security](docs/security.md). Do not point API requests to a Vite development server.

### Vercel Services

Import the repository as one Vercel project and leave its Root Directory at the repository root. The scoped service roots and build settings are in `vercel.json`; leave project-level build and output overrides unset. Both services install the same dependency set from the root workspace lockfile. Keep both install commands aligned: an install scoped to only one workspace can remove dependencies traced by the other service. The web build keeps prerendered tool pages and its service worker. Optionally set the non-secret `VITE_PUBLIC_URL` to the production HTTPS origin for canonical URLs and the sitemap.

Use `vercel dev --local` with a CLI version that supports Services. The managed web service serves a fresh production build so the real CSP, prerendered routes and offline worker can be tested. Use `npm run dev` for Vite hot reload. Check `/`, a tool deep link (e.g. `/tools/merge-pdf`), `/api/health/live`, `/api/health/ready` and `/api/openapi.json`; an unknown `/api/…` path should return a JSON 404, not the web app. On a preview deployment, also verify the web security and service-worker cache headers. The operational API has no upload route. Neither service calls the other, so no service bindings or environment variables for internal URLs are needed.

See [design review](docs/design-review.md), [architecture](docs/architecture.md), [parity status](docs/feature-parity.md), [security](docs/security.md) and [performance](docs/performance.md).

### Production and growth

- [SEO and Search Console](docs/seo.md) explains deployment settings, canonical routes, and preview indexing.
- [Performance](docs/performance.md) explains the homepage transfer budget and what it measures.
- [Monetization](docs/monetization.md) describes the plan catalog and the work required before accepting payments.
- [Growth baseline](docs/production-growth.md) documents remaining launch and operations checks.

Use `.env.example` as a deployment settings reference. No account, payment, cloud file storage, or analytics configuration is required to run the free local tools.
