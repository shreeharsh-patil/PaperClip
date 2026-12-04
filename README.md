# Paperclip

Paperclip is a privacy-first web toolkit. It is an independent implementation with original branding, inspired by the public functionality of [Jellykit](https://jellykit.site/). This is an in-progress build, not a claim of complete parity.

## Get started

Use Node.js 22.22.2 or later within the supported LTS versions in `package.json`.

```sh
npm ci
npm run dev
```

Open the Vite URL shown in the terminal. The web workspace does not need the API. To run the small operational API separately, run `npm run dev:api` and visit `http://localhost:3001/openapi.json`.

| Workspace | Available operations |
| --- | --- |
| PDF | Merge, split into groups, rotate, extract, reorder. |
| Images | Resize, crop, re-encode at selected quality, convert among PNG/JPEG/WebP. |
| Data | CSV Studio and JSON Studio, including validation, transforms and export. |
| Files and developer | Safe ZIP creation, inspection and per-entry extraction; JSON, HTML, CSS and JavaScript formatters. |
| Editors | Tiptap rich text and CodeMirror Markdown with sanitized preview/export. |
| Utilities | Word counting, text cleanup, case conversion, Base64, URI encoding, Unix timestamps, UUIDs, password generation, SHA hashes, percentages, contrast, units and file inspection. |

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

See [architecture](docs/architecture.md), [parity status](docs/feature-parity.md), [security](docs/security.md) and [performance](docs/performance.md). No site has been deployed or declared production-ready by this checkpoint.
