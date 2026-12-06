# Production growth baseline

Paperclip already ships 123 registered tools on the previous production baseline. That satisfies the new raw 100-tool threshold, not the list of requested workflows and not the earlier 600-tool objective. Count distinct working actions; do not count search aliases as tools. Keep browser-side processing and favorites available without an account.

| Surface inspected | Decision and acceptance criteria |
| --- | --- |
| React workspace, tool registry, workers and file staging | Retain the current architecture. Add tools through the registry and prove exported bytes with real inputs. Do not move local file contents to a server. |
| Vite static pages, canonicals and sitemap | Improve prerendered content incrementally instead of migrating to Next.js. Keep existing URLs stable and avoid indexable duplicate/thin pages. |
| Express and Vercel routing | Preserve the operations-only API. Introduce authenticated billing/admin endpoints separately, not generic file processing. |
| Main browser bundle and dependencies | Cap critical script/style transfers in CI. Remove the unused React Query dependency now; reintroduce a query library if paid account features need it. |
| Jellykit product reference | Its public directory pairs immediate upload/search with categories, recognizable tasks and recent/favorite affordances. Paperclip keeps its current identity and takes the same frictionless approach, without copying assets or public claims. |
| Monetization | Test demand for paid batch/presets and professional templates before account gating. Checkout, admin, analytics, sponsorships and ads are not launch-complete. |

## Tracking and rollout

1. Validate indexability on the deployed origin and use Search Console to submit its sitemap; track impressions and query clusters. The app does not yet send analytics events.
2. Prioritize tools with independently verifiable output, such as PDF crop and credit-weighted grade calculation. Don't ship PDF-to-Office or automatic redaction with implied fidelity.
3. Use an opt-in landing experiment for prospective paid features. Never claim an account feature, refund path or service level is available before implementation.
4. Sandbox billing before activating it: plan entitlements on a trusted server, signed provider webhooks, duplicate/out-of-order event tests, invoices and customer cancellation. Keep secrets server-only and admin access least-privilege.
5. Track actual p75 field performance once there is sufficient consented traffic. Lighthouse and CPU/memory are targets, not verified field metrics.

## Hosting cost estimation

Avoid fixed estimates until traffic and the provider plan are known. At 10,000 cold homepage visits, 155,000 compressed bytes of JS and CSS per visit is about 1.55 GB before HTML, fonts, opened workspaces, and cache hits. At 100,000 cold visits, the same assumption is 15.5 GB. First-use PDF processing adds browser asset transfer but no conversion CPU to the server. Estimate actual transfer as cold visits × measured startup bytes + first-use workloads × their measured bytes; compare with the hosting dashboard's current allowances. Track transfer, request volume, and any optional backend compute/storage separately. Set owner-approved budget alerts before adding paid workloads.
