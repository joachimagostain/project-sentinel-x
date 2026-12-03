# Changelog

Versions follow the build phases. Dates are UTC.

## 1.2.4 — 2026-12-04 · CVE refresh on demand
- Daily CVE snapshot schedule turned off: each snapshot commit redeployed the site and used Netlify build
  credits (the old account ran out). The workflow still runs by hand (Actions → Refresh CVE snapshot)
- CVE page: the snapshot's date and age are shown as information at any age, no longer as an error alert
  after 7 days; past 7 days it adds that the snapshot is updated by hand
- About page, README and docs say "on demand" instead of "daily"

## 1.2.3 — 2026-12-04 · Transparent favicon and brand icon
- Favicons (16, 32), Apple touch icon (180) and the top-left brand icon regenerated from the supplied
  transparent PNG (500 × 500): whole image, scaled only, alpha kept; no circular crop or background
- `.brand-mark` no longer clips the image to a circle
- Icon links carry `?v=1.2.3` so browsers fetch the new images despite the 7-day `/assets/*` cache
- `/favicon.ico` (16, 32, 48, transparent, from the same PNG): without it Netlify served its own default icon there

## 1.2.2 — 2026-12-03 · New home
- Moved to <https://github.com/joachimagostain/project-sentinel-x> and <https://joachimcybersecurity.netlify.app>:
  repo links, README badge, link-preview tags, About page and demo guide updated. Full history kept.
- The previous repo (joachimcybersec/project-sentinel-x) and site stay online, unchanged, as a backup

## 1.2.1 — 2026-12-03 · Background prefetch on every device
- Background prefetch is skipped only on data-saver or 2G connections, no longer on slower CPUs (it never ran on 2-thread PCs)
- Starts sooner and runs in parallel: all module code requested in the first idle moment, modules warmed 3 at a time (1 on low-end devices)
- Cold cache, 2-thread PC, clicks after 6 s: 19 pages in 2.2 s (was 6.8 s), 15 requests at click time (was 63)
- Test records corrected: earlier timings had been measured with a warm cache

## 1.2.0 — 2026-12-03 · Brand eyebrows, instant navigation, responsive sweep
- Every eyebrow (all modules, detail pages, drawer, 404) uses the brand wordmark typography; one definition
- Start-up: the Overview's 12 module files and 2 datasets are preloaded in parallel
- `js/prefetch.js`: modules warmed on intent (hover, focus, touch) and in idle time, each as one parallel
  fetch of its whole file tree; skipped on data-saver / low-end devices; search data warmed on focus
- Navigation keeps the current page visible until the next is ready; superseded navigations dropped
- First visit to a module: faster (corrected in 1.2.1: the 17–106 ms / 0-request figures were measured with a warm cache)
- Chain-of-custody table scrolls inside its card on 360 px phones
- Tests: 11 new unit tests; CI responsive sweep of 21 routes at 12 sizes plus the mobile drawer
## 1.1.0 — 2026-11-23 · Portfolio themes and name
- Product name: **Joachim's Sentinel X** (logo, browser titles, link previews, home, About, README)
- Three themes from Joachim's portfolio: Original (default, crimson + gold), Dark, Gold Luxury; floating
  switcher (radio group, keyboard support), choice saved per browser, restored before CSS loads
- Full-page animated background ported from the portfolio as `js/effects/background.js` (external module,
  CSP and Trusted Types unchanged); still frame under reduced motion; paused in hidden tabs
- About 70 hard-coded colours converted to theme tokens; severity, provenance and categorical colours
  deliberately unchanged; landing-page network animation follows the theme
- Tests: 8 new (theme state, switcher mouse/keyboard, restore-script sync, token contrast in every theme);
  the browser driver now runs the accessibility audit on every route and tab in all three themes
- Screenshots and link-preview image retaken in the new themes

## 1.0.0 — 2026-11-22 · Phase 12: portfolio presentation
- README completed against the brief: objectives, technologies, verified results, screenshot gallery,
  configuration, future improvements; CI badge and live-demo link
- `docs/case-study.md` (problem, approach, trade-offs, defects caught by testing) and `docs/demo-guide.md`
  (5- and 15-minute walkthroughs, every step checked on the live site)
- Nine screenshots in `docs/screenshots/`; Open Graph / link-preview tags with `assets/og-image.jpg`
- About page: "For reviewers" section with a five-step tour and documentation links; roadmap complete
- **Provenance fix:** detection rules were labelled *Lab result* but have only been tested against simulated
  logs. They are now labelled *Simulated*; *Lab result* stays reserved for an actual lab run (none published)

## 0.11.0 — 2026-11-22 · Phase 11: documentation and deployment
- Deployed to Netlify (<https://joachimcybersec-project.netlify.app>) from GitHub; CI green on Chromium,
  Firefox and WebKit
- Router serialises navigations, so a slow lazy view can no longer render on top of a newer one (found by
  CI on WebKit)
- CI fixes: `serve.json` serves `index.html` instead of directory listings; the test driver polls with
  `page.evaluate` (the CSP blocks `waitForFunction`)
- 28 px minimum height on sort buttons, technique links and tool links (24 px measured 23.x intermittently)
- 404 for `package.json`, `serve.json`, `serve.ps1` on the live site; W3C validator fixes in `index.html`
- `tools/predeploy-check.ps1`: JSON validity, no BOMs, secret patterns, module imports, HTML asset paths,
  CSP essentials, function entry point, file sizes. Runs locally and as a CI job
- GitHub Actions pinned to commit SHAs (checkout v7.0.1, setup-node v7.1.0, setup-python v7.1.0); CI on
  Node 22 LTS and Ubuntu 24.04
- `SECURITY.md` (private vulnerability reporting), this changelog, expanded `.gitignore`
- Deployment guide rewritten for a first-time setup (Git or Netlify CLI)

## 0.10.0 — 2026-11-22 · Phase 10: security review and QA
- Fixed a `safeUrl` bypass (backslash and TAB URLs resolved off-site)
- Trusted Types enforced in every CSP; `Cross-Origin-Resource-Policy` header
- IOC proxy: 2 MB upstream body cap, more special-purpose IPv4 ranges kept local, lookup race fixed
- Accessibility audit (`tests/a11y-audit.js`) added to CI; table captions, heading order, 24 px targets,
  code-comment contrast fixed
- Mobile layout fixes (definition lists, wide tables); module views load on demand (landing page 449 KB → 139 KB)

## 0.9.0 — 2026-11-22 · Phase 9: backend and automation
- `/api/ioc` Netlify Function (AbuseIPDB, VirusTotal, OTX) and the Live lookup tab
- CI (Chromium, Firefox, WebKit, `sigma check`), daily CVE snapshot refresh, weekly source checks
- Sigma rules exported to `rules/`

## 0.8.0 · Phase 8: Tools Directory, Knowledge Centre, site-wide search
## 0.7.0 · Phase 7: Vulnerability & CVE Intelligence, Network Security
## 0.6.0 · Phase 6: Detection Engineering (Sigma)
## 0.5.0 · Phase 5: Incident Response, SIEM & Log Analysis
## 0.4.0 · Phase 4: Threat Intelligence Centre, Attack Library
## 0.3.0 · Phase 3: SOC dashboard
## 0.2.0 · Phase 2: UI component kit
## 0.1.0 · Phase 1: architecture, app shell, router, data service
