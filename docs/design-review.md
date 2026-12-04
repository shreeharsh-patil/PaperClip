# Paperclip design review: the workshop index

Research snapshot: 4 December 2026. Paperclip baseline: commit `1d57bfe`, catalog and shell source. Reference evidence here is public page structure and copy, not a pixel-level visual audit or a performance comparison. The palettes, outcomes and interaction choices below are proposals, not claims about reference sites.

## What already exists

- **112 cataloged tools, 12 categories:** Images 12, PDF 8, Data 7, Developer 16, Text 17, Design 10, Files 4, Utilities 19, Business 1, Security 7, Media 6, Social 5. The 112 count comes from `apps/web/src/tools.json`, not the separate reference catalog. The baseline suite in `tests/e2e/catalog.spec.ts` checks that registered routes open and mount controls; it does not prove feature parity or validate every possible file. `tests/e2e/workspaces.spec.ts` targets a subset with actual output assertions.
- **Two useful entry paths:** open, drop or paste a file; or search by name, category and description. The first stages up to 12 files and suggests up to four compatible tools; the second has a 35-result limit and Enter opens the first match. Preserve both under the new identity. Search is more valuable than a dedicated hero animation.
- **Six real starts:** Merge PDF, Image resizer, CSV Studio, JSON Studio, Rich text editor and Word counter. Turn these into an index rather than six near-identical promotional cards. The landing currently separates this list from the category grid and duplicates category access in the sidebar, creating visual repetition.
- **Real persistence distinctions:** favorites, theme and optional tool history are browser-local; staged files clear on reload. Keep those distinctions visible in Privacy and Recent. Do not imply every first visit works offline.
- **Existing deep routes and conventions:** desktop navigation, mobile dialog, accessible names, skip link, keyboard entry points, related tools, and dark/system/light settings are not disposable. Keep all route URLs stable. Long category pages have a local filter when they exceed 12 entries.

## References and what to borrow

| Primary reference | Directly observed | Principle to borrow, not copy |
| --- | --- | --- |
| [Jellykit](https://jellykit.site/) | The dashboard offers global search, a file drop area with format examples, quick actions, recents, favorites, a count-based category index and numbered curated tools. It also reserves space for sponsorship. | Keep both file-first and search-first starts, useful format examples and visible category counts. Paperclip does not need a sponsor strip, a second curated list or a breadth claim copied from Jellykit. |
| [Teenage Engineering: EP–133 K.O. II](https://teenage.engineering/products/ep-133) | The product page repeats a short model designation and purchase cue, alternates product imagery with brief feature-led chunks and provides release notes. | Make tool labels and identifiers feel like an instrument. Use a recurring mark and a deliberate hierarchy, not the boxing theme, photography, looping purchase banner or illustration. |
| [Readymag's first-party typography showcase](https://blog.readymag.com/websites-of-the-year-2023-winners/) and [editorial typography examples](https://blog.readymag.com/how-foundries-and-creatives-showcase-their-typefaces/) | The publisher highlights emphasis on type, alternating text/image focus, glyph displays, context and strongly individual compositions. Its main marketing URL did not resolve in the research tool; these are attributable substitutes. | Let typography, a numbered index and empty space carry hierarchy; retain a predictable reading order. Avoid forced scrolling effects or ornamental type on functional labels. |
| [Tally](https://tally.so/) | A plain-language opening heads straight to making a form, accompanied by expressive illustration; feature detail comes below. | Promise a specific job; put a usable action beside it. A single characterful graphic is enough. Don't imitate its face art or duplicate testimonial bands. |
| [Nippon Design Center](https://www.ndc.co.jp/en/) | The studio distinguishes Projects, Whiteboard and Topics; the Whiteboard includes explicit keyboard instructions. | Treat reusable content as clearly labeled sections of an editorial index. Let detail reveal itself, while shortcuts have visible labels and touch equivalents. |
| [KOKUYO](https://www.kokuyo.com/en/) | Its contemporary stationery company's public site offers explicit motion on/off controls and organizes distinct product domains as plainly named entries. | Stationery can be an organizing metaphor, not just texture. Respect reduced motion and treat category names as navigation, not mysterious creative labels. |

## Three distinct directions

1. **Workshop index (selected).** Ivory paper, neutral ink, cobalt for actions and selected rows, a tiny orange registration mark. Original bent-wire geometry introduces the wordmark; section numbers, hairline rules and one or two small print-registration or manga-panel cues give it a recognizable system. Use one hero composition and a working file tray with a compact numbered index below. This scales to 112 tools without a tiled marketplace.
2. **Pocket instrument.** Clean light-gray faceplate, black hardware-like labeling, stamped model codes, square controls and one high-contrast amber action. Think of each engine as a physical utility. Strong continuity across tool panels, but hardware styling could suggest made-up switches or hurt scannability when repeated throughout all routes.
3. **Illustrated task guide.** Off-white background, two-color line drawings and sequential explanatory panels that lead from input to action to output. Useful as an optional first-run or help surface, but art competes with directory density, and mandatory instructional steps slow repeat use. Avoid mascots or every tool acquiring a different story.

Select **Workshop index** because it makes discoverability itself the design. It borrows instrument hierarchy, editorial rhythm and physical print cues without adopting any reference's composition. A user choosing one action gets an immediate file or search path. A returning user can scan names and counts without waiting for illustration, skipping a story, or decoding abstract icons.

## Direction spec and QA gates

- **Hierarchy:** Header with recognizable original mark, persistent search, navigation and a restrained device-local indicator. Hero should explain purpose in one short headline and one plain-language sentence. Put **Choose files** above the fold at mobile widths, not below decorative art. Use useful file-type hints and keep keyboard help supplementary.
- **Palette and type:** Start from ivory `#F8F5EC`, ink `#171717`, cobalt `#2447D5`, orange `#E6642D`. Reserve orange for small decorative details unless the specific pair passes contrast. Cobalt identifies action and selection; don't use color alone. Use one expressive display treatment and one readable interface face; monospace is for numbering and technical metadata, not paragraphs. Use the same structural geometry in dark mode with independently tested contrast.
- **Index instead of cards:** Thin separators and left-aligned names. Show a tool verb, short description where useful and an independently focusable labeled favorite control; keep headings meaningful. Use original diagrams, not stock illustration, faux Japanese headings, imported comic panels, gradients, heavy shadows, invented metrics or full-viewport introductory sequences. Diagnostic stamps and registration marks should be non-interactive and hidden from assistive technology.
- **Responsive/keyboard:** Check 320, 390, 768 and 1440 CSSpx at light and dark. No horizontal overflow or overlap at 200% zoom. Check visible and high-contrast focus, 44px practical touch targets around menu/search/favorite/file actions, keyboard traversal, Escape and focus restoration after both dialogs. Verify direct category/tool URLs and browser back. Check filenames, translated/long text and any empty/focused/invalid states.
- **Functional baseline:** Test all 112 mount checks after class/markup changes. Test search by name and category, empty state, keyboard launch, favorites persistence, remember-history control, file recommendation, clear staged files, a real PDF merge, one text transformation and a download. Note any projected or inherited issue separately from regressions. Reserve real artifacts for workflows, not inert demo panels.
- **Motion and performance:** Preserve lazy engine chunks. No remote asset needed to render the workspace; no looping motion, JavaScript scroll hijack, or essential text animated into view. Compare before/after at the same viewport and browser mode, including first load, search input responsiveness and reflow at reduced motion. No Lighthouse score, comparative speed, or production claim without measurement.

## Implementation checkpoint

- Original bent-wire mark and favicon, two-line editorial masthead, one diagram integrated into the real file-intake control, numbered tool rows, and a compact category ledger. Instrument Sans and Instrument Serif are served with the app; there are no external fonts, stock images, sponsor blocks, or decorative dashboard renders.
- Dedicated `/directory` route, local category filtering and paging, typo-tolerant search, two access points to the keyboard command palette, and focus moved to the selected workspace after the dialog closes. Results are real registered tools only. Favorites and recent tools remain local; one file can now prioritize viewing while multiple PDFs suggest merging first.
- Shared light/dark tokens and workbench headers, with separate visual treatments for source/result editors, file processors/previews, and calculation forms. Original processing inputs, outputs, and API contracts remain unchanged.
- Print-like ornaments are limited to the intake plate and small indexing marks. The application never traps normal scrolling; the brief workspace transition respects reduced motion.
- Visual review of rendered 320–1440 px widths caught and fixed crowded headline tracking, mobile row alignment, a wrapped tablet-toolbar label, and a file-intake accessible-name mismatch. Browser QA spans keyboard launch, filtered discovery, dark/reduced-motion navigation, file recommendations, real downloads, and every registered route. Automated accessibility checks are not a WCAG conformance certification; no accessibility compliance, real-user performance or design-award claim is made.

### Measured verification

Local Chromium production preview, Lighthouse 13.7.0. Scores are lab snapshots, not measured user experience in the field or an aesthetic score.

| Page / preset | Performance | Accessibility | Best practices | SEO | LCP | CLS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home / desktop | 100 | 100 | 100 | 100 | 0.5 s | 0 |
| Home / mobile | 96 | 100 | 100 | 100 | 2.3 s | 0.001 |
| Directory / mobile | 98 | 100 | 100 | 100 | 2.0 s | 0 |

The 90 browser checks passed on desktop and mobile Chromium. They include opening and mounting all 112 routes, output regressions, and 14 representative Axe runs (home, directory, merge, Markdown, CSV, discount calculation, and open command palette across both viewport profiles). The independent Vitest/Supertest suite passed 165 tests, and production CSP/offline smoke passed. Real screenshots were reviewed at desktop 1440, tablet 768, and mobile 390 CSS pixels; 320 CSS-pixel mobile checks covered the shell and representative workspaces. Further real-device and assistive technology testing remains appropriate before any formal accessibility claim.

### Phone navigation addition

At phone widths (640 CSS pixels and below), a thumb-reachable bottom bar offers Home, Tools, Search, Favorites, and Menu. The phone header keeps the brand and file intake, and desktop/tablet navigation stays in place. The bottom bar accounts for safe-area insets and reserves scroll space so the last controls and footer remain reachable. Search and Menu use the existing accessible dialogs with focus restored to the phone control on dismissal.

### Local file intake

The [Jellykit dashboard](https://jellykit.site/) exposes choose, drop, and paste entry points. In a managed browser, a synthetic clipboard table was detected as CSV and shown with a short preview and an “Open with” list headed by CSV Studio. The public [image compressor](https://jellykit.site/tools/image-compress/) and [PDF merge](https://jellykit.site/tools/pdf-merge/) pages also document choosing or dropping files directly into a tool. These are reference observations, not a claim about Jellykit’s internal implementation.

Paperclip now uses the same interaction pattern with its own design. Choose, drop, or paste to stage files with a type and size; add and remove individual files; then open a tool that accepts the full selection. Pasted text that resembles a CSV/TSV table or valid JSON gets a suitable file type without modifying its data; a short local preview can be reviewed first. Unknown or mixed files can be inspected without pretending to offer an incompatible converter. Opening a second tool with a generated file does not reset the workspace that produced it. Recent files are retained in memory for this tab only, can be cleared, and never survive reload. No file input or clipboard content is sent to a server.
