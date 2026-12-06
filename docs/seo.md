# Search discovery

Paperclip keeps its Vite application and serves a prerendered document at every public registry route. The current canonical route is `/tools/:id`; do not ship untested aliases under category prefixes. The tool, instructions and FAQ are visible after JavaScript loads. Prerendered HTML serves the same guide copy without JavaScript. Curated guides cover nine initial tools; expand them after testing actual inputs and outputs. No placeholder pages are generated for unimplemented tools.

Set `VITE_PUBLIC_URL` to the chosen HTTPS origin (for example: `https://papercliptools.vercel.app`) before the production build. Explicit configuration wins over the Vercel production host supplied by `VERCEL_PROJECT_PRODUCTION_URL`, which requires exposing Vercel's system environment variables. Neither path nor query is accepted. Preview builds are marked noindex and omit the sitemap while canonical links lead to the production origin. Local workspaces such as Settings, Recent and Favorites are noindex and excluded from the sitemap.

For Google Search Console, verify the production property via DNS or set `PAPERCLIP_GOOGLE_SITE_VERIFICATION` to the URL-prefix verification token and redeploy. The token is public and appears in the production home page only. Submit `/sitemap.xml` and inspect representative URLs. Do not claim indexing before Search Console confirms it. No analytics scripts, cookies, telemetry or network connections are added by this SEO change.

Run `node --test tests/seo-prerender.mjs` for fixture checks covering production and preview generation, canonical and OG tags, noindex, breadcrumbs, and search verification. Obtain an actual production performance baseline separately; SEO generation is not a Core Web Vitals measurement.
