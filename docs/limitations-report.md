# Outstanding Limitations Report

Paperclip prioritizes honest disclosure of browser-side processing boundaries over exaggerated claims.

1. **PDF & Office Interoperability Fidelity:**
   - `docx-to-pdf`, `pptx-to-pdf`, `excel-to-pdf`, `pdf-to-word`, `pdf-to-excel`, and `pdf-to-powerpoint` run 100% locally in the browser using `pdf-lib`, `pdfjs-dist`, and OOXML XML/ZIP packaging (`fflate`).
   - Complex desktop Office layouts (custom fonts, embedded charts, macros, SmartArt) are simplified to clean text/structured paragraphs or rendered slide images.
   - `pdf-ocr` inspects and extracts embedded PDF text layers and identifies raster-only scanned pages locally; neural optical character recognition on arbitrary scanned bitmaps without a bundled multi-megabyte model is intentionally not simulated or faked.

2. **Browser Memory & Media Processing Ceilings:**
   - Large files are bounded to protect mobile devices from tab crashes (e.g., 60 MiB / 150 pages in PDF Studio, 64 MiB ZIP limits, 12 million audio samples).
   - Video editing (`VideoWorkbench`) relies on browser `MediaRecorder` real-time encoding; output codec support (`WebM` vs `MP4`) varies by browser engine. On a busy computer frames can be missed.

3. **PDF Redaction & Encryption Boundaries:**
   - Redacting any page turns every page of that PDF into an image, because pages can share hidden content. The author is removed and the title replaced. Areas are marked with a pointer; there is no keyboard way yet.
   - Standard PDF password protection/unlocking uses bundled `qpdf` WebAssembly (`pdfstudio`) locally.

4. **Payment Sandbox vs Live Keys:**
   - The sandbox works in local development only. In production (`NODE_ENV=production`, Vercel, or a non-local `HOST`/`PUBLIC_URL`) a provider without keys is unavailable, never free.
   - Live Razorpay and Stripe calls and the PostgreSQL store are covered by mocks or not at all. Run a real test-mode payment and a real database before launch.
   - There is no password reset or email verification. Signing out cannot revoke a stolen cookie, which stays valid for up to 7 days. Rate limits are kept per process.
   - Without live `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` or `STRIPE_SECRET_KEY` configured, `/api/billing/*` operates in deterministic sandbox verification mode for end-to-end testing without external network calls.
   - Live Razorpay/Stripe checkout requires setting the provider keys and webhook secrets in environment configuration.

5. **Deployment & Git Status:**
   - The workspace `D:\PaperClip-main` was provided without a `.git` directory; commits to a GitHub remote require initializing Git or copying changes into a cloned Git working tree.
