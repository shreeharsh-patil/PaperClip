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
| Image | PNG/JPEG/WebP basic raster actions | Full photo editor, background removal, SVG editing, comprehensive batch optimization |
| Data | CSV/JSON Studio plus standalone CSV column profiling, missing-value reporting, and exact row deduplication | XML/YAML workspaces, large-dataset pipelines, full parity options |
| Editor | Rich text and Markdown | Complete DOCX/PDF interoperability, all advanced keyboard/layout controls |
| Files / developer | Bounded ZIP creation, inspection and per-entry extraction; local source formatters | More archive types, batch pipelines, broader developer utilities |
| All other categories | Selected individual utilities | Unlisted routes and options; media, career and social workspaces |

## 600-tool target

The target is **600 distinct, working tools**, with comprehensive coverage of the 547 discovered reference routes. Matching several reference entries in one Paperclip workspace does not increase the Paperclip count. Original additions are distinguished from reference matches, and only released routes with real processing are listed. One number tracks implemented routes; a separate status tracks individual fixtures and functional comparison, so a passing build never stands in for verified parity.

The expanded catalog includes read-only PDF rendering and embedded-text search, PDF image/text exports, seven new raster operations, dedicated text operations, design generators, and ten calculators, local WAV editing, social image composition and additional utility workspaces. PDF Studio adds composition, not a general PDF editor: 8 source files, 60 MiB combined, 150 pages and one baked text mark per page. Saved page order, text marks and rotation are covered by Paperclip fixtures. Signing, freehand annotations, active-content sanitization, OCR, encryption/export security, broader browser/device verification, and hundreds of reference gaps remain open. This is a working subset of the [reference PDF Studio](https://jellykit.site/tools/pdf-studio/), not verified feature equivalence.

The current catalog also includes a checksum verifier, local authenticated text encryption/decryption, a JWT decoder that explicitly does not verify signatures, and a local URL cleaner. The exact active count and remaining target are generated in `parity-status.json`.


### CSV quality checkpoint

The public [CSV Analyzer](https://jellykit.site/tools/csv-analyzer/), [Missing Value Analyzer](https://jellykit.site/tools/csv-missing/) and [Duplicate Row Finder](https://jellykit.site/tools/csv-duplicates/) pages describe three distinct workflows. Paperclip implements them using one local worker and the existing CSV parser. The profile reports types, distinct values, top frequencies, numeric summary statistics, five equal-width histogram bins and Tukey outlier counts. Missing-value reports separate ragged rows, blank cells and optional NA/null markers. Deduplication preserves exact cell values, with first/last occurrence selection. Report downloads are real CSVs; they can be opened directly in compatible Paperclip tools. Formula-like exported user values are escaped by default.

Limits: one UTF-8 input of up to 2 MiB, 512 columns, 300,000 parsed cells. Samples and displays are bounded; exports are complete. Numeric profiling uses JavaScript floating point and excludes out-of-range numbers. The reference's rendered workflow, shortcuts and configurable parity are not verified. Next: check CSV Charts and CSV Cleaner individually; existing CSV Studio does not implement their full workflows.
