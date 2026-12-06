# Performance

Tool routes split heavy engines away from the dashboard. PDF code loads on use; editor workspaces and their dependencies load when opened. Geist font assets are local. Same-origin assets are lazily cached, so first use of an uncached editor needs connectivity. No preloading all tools or WASM.

Initial production build is measured in CI, but Lighthouse 95+ and Core Web Vitals are targets, not verified field results. Test actual gzip bundle sizes, cold/warm navigation, low-memory mobile devices and large-file operations before release. Known constraints: PDF work and source-code formatters run in cancellable workers; image encodes and some ZIP operations still use browser APIs from the main workspace. Input caps do not replace device-specific profiling.

## Homepage transfer budget

CI runs `node tests/budget-production.mjs` against the built homepage. It counts the unique same-origin assets declared as scripts, stylesheets, or preloads: JavaScript ≤ 156 KiB gzip, CSS ≤ 15 KiB gzip, and other explicit preloads ≤ 65 KiB raw. Keep PDF, OCR, editors, and media engines out of this initial budget. At this checkpoint, the built homepage uses about 140.4 KiB JS and 11.2 KiB CSS over gzip. This check is reproducible but does not measure fonts requested indirectly by CSS, assets fetched after React mounts, network latency, real-user percentiles, or a Lighthouse score. The production browser smoke test separately exercises real exports and checks that no tool sends requests to outside origins.
