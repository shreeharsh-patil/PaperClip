# Performance

Tool routes split heavy engines away from the dashboard. PDF code loads on use; editor workspaces and their dependencies load when opened. Geist font assets are local. Same-origin assets are lazily cached, so first use of an uncached editor needs connectivity. No preloading all tools or WASM.

Initial production build is measured in CI, but Lighthouse 95+ and Core Web Vitals are targets, not verified field results. Test actual gzip bundle sizes, cold/warm navigation, low-memory mobile devices and large-file operations before release. Known constraints: complex PDF work currently stays on the main browser thread; maximum inputs are enforced, not a promise that every boundary case is responsive. Use Workers and cancellation before increasing supported limits.
