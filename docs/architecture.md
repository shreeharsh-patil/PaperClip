# Architecture

- `apps/web`: Vite, React, TypeScript, React Router, Zustand for local preferences, Tailwind v4 and a shadcn-style Button on Radix Slot, Radix Dialog, Lucide, Geist. The tool catalog drives visible routes and static metadata.
- `apps/web/src/tools.json`: Paperclip's active route registry. Category and requested reference scope are tracked separately. Adding an entry means a real workspace exists and has a meaningful user flow.
- `apps/web/src/tools/`: lazy-loaded workspaces. PDF page editing uses pdf-lib in a cancellable worker; viewing, raster export and embedded-text extraction use the local PDF.js worker; Canvas decodes and encodes supported raster formats; Data Studio applies strict parsers and exports; Markdown uses CodeMirror; Rich Text uses Tiptap and ProseMirror. These operations never call the API.
- `apps/api`: Express + TypeScript + Helmet + Zod, bounded IP rate limiter, operational JSON log lines, liveness/readiness and OpenAPI. No login, file ingestion or document logging.
- `apps/web/scripts/prerender.mjs`: per-route static HTML with unique metadata, structured data, linkable categories and related tools. Production canonical and sitemap URLs require an actual HTTPS origin. The service worker caches only versioned same-origin asset and page paths; it does not cache files or API requests.
- `tests/e2e/`: Chromium desktop/mobile checks against a browser runtime. Vitest covers transforms and Supertest covers the API.

No production service, database, and paid infrastructure are required for the current tool set. The app supports a single origin at deployment root. Theme and draft support should never be implemented by sending input contents over the network.
