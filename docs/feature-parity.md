# Functional parity checkpoint

Paperclip implements an initial set of working local tools; it is not a finished Jellykit replica. Tool count is never a substitute for behavior, formats, accessibility or export-test coverage.

- `jellykit-inventory.json`: independently discovered reference-route inventory with per-route audit evidence. Locale variants are not additional tools.
- `parity-status.json`: generated map of reference URLs to Paperclip analogs and test status (run `node scripts/update-parity.mjs`).
- `jellykit-first-wave.md`: individual reference observations, not runtime equivalence.
- `apps/web/src/tools.json`: Paperclip routes. A similar name is not evidence of verified parity.
- "Working" means tested Paperclip behavior. "Verified parity" additionally requires comparable reference inputs, options, output and failure behavior. All unverified options remain pending even if a corresponding operation works.

Priorities after this checkpoint: individually audit and compare reference routes; then remaining PDF Studio actions and verified redaction, generalized file handoff and workspaces, more image manipulation, safe archive processing, offline behavior on real devices, and the remaining categories including media, career and social. Maintain this table as the audit deepens.

| Area | Current status | Not yet claimed |
| --- | --- | --- |
| App shell | Local theme, user preferences, navigation, favorites, recents, search and file staging | Complete workspace/settings parity, translation, file-library persistence |
| PDF | Standalone page operations; viewer, text extraction and image exports; PDF Studio combines several PDFs, per-page organization, notes and watermarks with a rendered proof; standalone numbering supports a selected range, start number, position and format; Images to PDF combines arranged raster files | Cryptographic signatures, freehand markup, secure redaction, export sanitization, OCR and encryption |
| Image | PNG/JPEG/WebP raster actions, arbitrary-angle orientation, flips, edge-connected solid background cutouts, and Screenshot Studio | Full photo editor, photo segmentation, SVG editing, broader formats and comprehensive batch optimization |
| Data | CSV/JSON Studio plus standalone CSV column profiling, missing-value reporting, exact row deduplication, multi-step cleaning and charts | XML/YAML workspaces, large-dataset pipelines, full parity options |
| Editor | Rich text and Markdown | Complete DOCX/PDF interoperability, all advanced keyboard/layout controls |
| Files / developer | Bounded ZIP creation, inspection and per-entry extraction; local source formatters | More archive types, batch pipelines, broader developer utilities |
| All other categories | Selected individual utilities | Unlisted routes and options; media, career and social workspaces |

## 600-tool target

The target is **600 distinct, working tools**, with comprehensive coverage of the 547 discovered reference routes. Matching several reference entries in one Paperclip workspace does not increase the Paperclip count. Original additions are distinguished from reference matches, and only released routes with real processing are listed. One number tracks implemented routes; a separate status tracks individual fixtures and functional comparison, so a passing build never stands in for verified parity.

The expanded catalog includes read-only PDF rendering and embedded-text search, PDF image/text exports, seven new raster operations, dedicated text operations, design generators, and ten calculators, local WAV editing, social image composition and additional utility workspaces. PDF Studio adds composition, not a general PDF editor: 8 source files, 60 MiB combined, 150 pages and one baked text mark per page. Saved page order, text marks and rotation are covered by Paperclip fixtures. Signing, freehand annotations, active-content sanitization, OCR, encryption/export security, broader browser/device verification, and hundreds of reference gaps remain open. This is a working subset of the [reference PDF Studio](https://jellykit.site/tools/pdf-studio/), not verified feature equivalence.

The current catalog also includes a checksum verifier, local authenticated text encryption/decryption, a JWT decoder that explicitly does not verify signatures, and a local URL cleaner. The exact active count and remaining target are generated in `parity-status.json`.


### CSV quality checkpoint

The public [CSV Analyzer](https://jellykit.site/tools/csv-analyzer/), [Missing Value Analyzer](https://jellykit.site/tools/csv-missing/) and [Duplicate Row Finder](https://jellykit.site/tools/csv-duplicates/) pages describe three distinct workflows. Paperclip implements them using one local worker and the existing CSV parser. The profile reports types, distinct values, top frequencies, numeric summary statistics, five equal-width histogram bins and Tukey outlier counts. Missing-value reports separate ragged rows, blank cells and optional NA/null markers. Deduplication preserves exact cell values, with first/last occurrence selection. Report downloads are real CSVs; they can be opened directly in compatible Paperclip tools. Formula-like exported user values are escaped by default.

Limits: one UTF-8 input of up to 2 MiB, 512 columns, 300,000 parsed cells. Samples and displays are bounded; exports are complete. Numeric profiling uses JavaScript floating point and excludes out-of-range numbers. The reference's rendered workflow, shortcuts and configurable parity are not verified. See the later CSV workbench checkpoint for separate cleaning and charting tools.


### Image orientation and solid-background checkpoint

[Jellykit Image Rotator](https://jellykit.site/tools/image-rotate/) advertises rotation, flipping and straightening. [Jellykit Remove Solid Background](https://jellykit.site/tools/remove-background/) advertises transparent PNG exports for plain backgrounds. Paperclip implements distinct, cancellable local workflows for both. Image Rotator expands the canvas to avoid clipping, with exact quarter turns and independent output-axis mirroring. Solid-background removal samples a visible corner or a chosen color and clears only connected matching areas that touch an image edge. Matching pixels enclosed by the subject remain intact.

Both tools export a real PNG that can be opened in compatible Paperclip tools. They accept one still PNG, JPEG or WebP file up to 25 MiB, with bounds of 8,192 pixels per side and 12 megapixels for rotation or 6 megapixels for cutouts. A compatible browser with worker-side OffscreenCanvas is required. The reference workspaces were opened with a synthetic PNG, and the cutout preview removed 88% of the fixture as expected. Reference exports were not inspected. Paperclip does not yet support WebP export or fringe cleanup in these two workspaces, broader inputs such as GIF, SVG or AVIF, or AI photo segmentation.


### CSV Cleaner and Charts checkpoint

The [Jellykit CSV Cleaner](https://jellykit.site/tools/csv-cleaner/) and [CSV Charts](https://jellykit.site/tools/csv-chart/) public pages describe separate workflows. Paperclip’s cleaner applies an ordered stack of trim, case, literal find-and-replace, rename, first-separator split, blank-row removal and exact dedupe. It supports undo/redo of that stack, a bounded preview, formula-escape on by default, download with the detected delimiter, and local handoff to another tool. It does not yet offer the reference’s column type conversion, empty-column deletion, column merge or regex replacement.

Paperclip’s charts produce bar, line, scatter, pie and histogram graphics with equivalent plotted values available as a table and a separate CSV download. Charts export as self-contained SVG; no image or CSV is uploaded. Ordered plots have a 100-point limit, scatter 2,000, pie 12 nonzero categories and histograms 2–30 equal-width bins. Unusable values are counted and reported; negative pie values fail explicitly. Histogram data exports exact computed bounds and counts; rounding applies only to graphic labels. Inputs accept CSV/TSV/semicolon/pipe-delimited UTF-8 up to 2 MiB. A synthetic two-row fixture rendered in both reference workspaces. The reference also exposes an area chart, additional aggregate measures and PNG export, which are not included here. Reference exported bytes were not verified; this is not claimed as full equivalence.

### Screenshot Studio checkpoint

The public [Screenshot Studio](https://jellykit.site/tools/screenshot-studio/) and [Photo Editor](https://jellykit.site/tools/photo-editor/) both rendered a synthetic 320 × 180 PNG in Chromium. Screenshot Studio showed frame, background, perspective and sizing controls. Photo Editor separately exposed exposure, color, detail and effects controls; it is not represented by the new screenshot route. Reference export bytes were not inspected.

Paperclip's Screenshot Studio renders and exports a separate composition: bare image, browser chrome with optional title, or paper border; pixel padding and corner radius, shadow, solid or two-color or transparent backing, automatic sizing, three presets and exact-size canvases. A reduced-size proof updates independently of the full-resolution PNG. Source files are bounded to one still PNG, JPEG or WebP, up to 25 MiB and 12 megapixels. Output is capped at 4,096 px per side and 12 megapixels. The worker and app handle the file without upload. The PNG can be passed locally to compatible tools. The reference's device-specific frames, blur, configurable gradient angle, extra aspect ratios, perspective, non-PNG exports and broader input formats are not claimed.
