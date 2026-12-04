# Jellykit public catalog audit

This is a behavioral reference for Paperclip. It records publicly visible tool identities, category memberships and sampled controls, not proprietary implementation details or copied interface assets. Paperclip implementations must be original; a catalog entry is not a promise of functional parity.

## Scope and method

- Sources: [homepage](https://jellykit.site/), [robots.txt](https://jellykit.site/robots.txt), [sitemap.xml](https://jellykit.site/sitemap.xml), and the category and sample-tool routes recorded in [jellykit-inventory.json](jellykit-inventory.json).
- Observed ordinary public page output via same-origin GET, with at most two active requests and a gap before starting each request. Parsed relevant visible links, headings and controls; did not fetch JavaScript bundles, use a private API, crawl restricted Recent/Favorites/Settings routes, log in, submit data or inspect proprietary source.
- Canonical tool identifiers are root English paths of the form `/tools/<slug>/`. Removed query strings/fragments and normalized the trailing slash. Ignored language-prefixed routes for the canonical count. A tool can have more than one category; repeated cards within each category count once.
- `advertised_formats` are file-format terms shown in a public listing, not an audited input/output matrix. `direct_page_inspection` identifies the tools individually opened and lists visible headings/controls present in returned HTML; null means the tool was only discovered. No conversion or file-processing workflow was run on the reference.

## Catalog notes

The homepage displays 547 tools and 12 categories in its summary, but standard navigation links 13 category pages, including Career. The Career page has one sponsored off-site Clave link, not a canonical tool. Across the 12 tool directories, 547 unique named tools account for 695 tool memberships; 136 tools appear in two or more categories. All 13 category URLs returned HTTP 200. 11 individual tool pages were requested for public page inspection; inspect the JSON for per-page statuses and available server-rendered controls. The English sitemap contains 547 unique tool URLs; all locale and non-tool records together make 9,522 sitemap entries in this snapshot. The JSON records observed response statuses, counts and memberships.

### Paperclip implementation boundary

Start with native file import and explicit format detection, then independently verify the original scan → review → export workflow, the rich-text editor and browser-local conversions using synthetic fixtures. The sitemap reveals a QR Scanner, but a dedicated paper-document capture/OCR tool was not observed. Treat Paperclip’s document scanner as a requested original feature rather than a verified Jellykit match. Catalog-only tools should not show success or silently substitute unrelated behavior.

Keep the inventory as a coverage ledger: discovered, directly inspected, implemented, and fixture-tested are distinct states. Before claiming end-to-end parity, run each applicable transformation, verify its output type and contents, and capture permission/unsupported-file/error states. This audit makes no independent statement about the reference site’s privacy, uploads, network behavior, usage figures or offline capabilities.
