/**
 * Headless test driver for CI (Node 20 + Playwright).
 *
 *   node tests/run-in-browser.mjs [baseUrl] [browser]
 *   e.g. node tests/run-in-browser.mjs http://localhost:8080 firefox
 *
 * 1. Opens /tests/ and waits for window.__TEST_RESULTS__ from the in-browser runner.
 * 2. Smoke-tests every application route: no uncaught errors, no console errors,
 *    no error notice rendered, a page heading present, and no findings from the
 *    accessibility audit subset in tests/a11y-audit.js.
 * Exits non-zero on any failure.
 */
import { chromium, firefox, webkit } from 'playwright';

const base = (process.argv[2] || 'http://localhost:8080').replace(/\/$/, '');
const browserName = process.argv[3] || process.env.BROWSER || 'chromium';
const engines = { chromium, firefox, webkit };
if (!engines[browserName]) { console.error(`Unknown browser ${browserName}`); process.exit(2); }

const ROUTES = [
  '/', '/soc', '/threat-intel', '/threat-intel/volt-typhoon', '/attacks', '/attacks/ransomware',
  '/incidents', '/incidents/IR-2026-004', '/siem', '/siem?q=event.code%3A4625', '/detections', '/detections/lsass-memory-access',
  '/vulnerabilities', '/vulnerabilities/CVE-2023-34362', '/network', '/tools', '/knowledge', '/knowledge/ir-lifecycle',
  '/knowledge?tab=search&q=lsass', '/components', '/about'
];

const browser = await engines[browserName].launch();
const page = await browser.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });

// Poll with page.evaluate rather than page.waitForFunction: waitForFunction evaluates a string
// inside the page, which the app's CSP (no 'unsafe-eval', Trusted Types) correctly blocks.
async function waitFor(fn, timeout) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await page.evaluate(fn).catch(() => undefined); // navigation in flight → retry
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out after ${timeout} ms`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

// 1. Unit / data / component tests
// Explicit index.html: some static servers (e.g. `serve` with cleanUrls off) list directories instead.
await page.goto(`${base}/tests/index.html`);
let results;
try {
  results = await waitFor(() => window.__TEST_RESULTS__, 90000);
} catch (err) {
  console.error(`[${browserName}] test page never reported results: ${err.message}`);
  for (const p of problems) console.error(`  ${p}`);
  console.error(`  page title: ${await page.title()}`);
  await browser.close();
  process.exit(1);
}
console.log(`[${browserName}] unit tests: ${results.passed}/${results.total} passed`);
for (const f of results.failures) console.log(`  FAIL ${f.name}: ${f.error}`);

// 2. Route smoke tests
let routeFailures = 0;
for (const r of ROUTES) {
  const before = problems.length;
  await page.goto(`${base}/#${r}`);
  // Wait for the view to hold *this* route's content: a hash-only goto returns before
  // hashchange fires, so the previous route's heading could otherwise satisfy the check.
  await waitFor(() => {
    const v = document.getElementById('view');
    return v.dataset.rendered === location.hash && !v.hasAttribute('aria-busy') && !!v.querySelector('h1');
  }, 15000).catch(() => problems.push(`timeout rendering ${r}`));
  const errorNotice = await page.$('#view .notice.is-error');
  if (errorNotice) problems.push(`error notice on ${r}: ${(await errorNotice.innerText()).slice(0, 120)}`);
  // Accessibility subset (tests/a11y-audit.js) on every tab panel: any finding fails the route.
  // Run in every theme (Original, Dark, Gold): contrast must hold in all three.
  const a11y = await page.evaluate(async () => {
    const { audit } = await import('/tests/a11y-audit.js');
    const root = document.documentElement;
    const tabs = [...document.querySelectorAll('#view [role="tab"]')];
    const found = [];
    for (const theme of ['original', 'dark', 'gold']) {
      if (theme === 'original') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
      for (let t = 0; t < Math.max(1, tabs.length); t++) {
        if (tabs[t]) { tabs[t].click(); await new Promise((res) => setTimeout(res, 150)); }
        found.push(...audit().map((i) => `{${theme}} ${tabs[t] ? `[${tabs[t].textContent.trim()}] ` : ''}${i.rule}: ${i.detail} @ ${i.el}`));
      }
      if (tabs[0]) { tabs[0].click(); await new Promise((res) => setTimeout(res, 50)); }
    }
    root.removeAttribute('data-theme');
    return [...new Set(found)];
  });
  for (const i of a11y) problems.push(`a11y ${r}: ${i}`);
  const ok = problems.length === before;
  if (!ok) routeFailures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} #${r}`);
}

// 3. Responsive sweep: every route at desktop, laptop, tablet and phone sizes.
//    Fails on horizontal page scroll, content or controls past the right edge (outside a
//    scroll container), a missing heading, or an eyebrow not in the brand typography.
//    Below 961 px it also opens and closes the navigation drawer.
const SIZES = [[1920, 1080], [1600, 900], [1440, 900], [1366, 768], [1280, 800], [1024, 768], [768, 1024], [820, 1180], [430, 932], [390, 844], [375, 812], [360, 800]];
let sizeFailures = 0;
for (const [w, h] of SIZES) {
  await page.setViewportSize({ width: w, height: h });
  const before = problems.length;
  for (const r of ROUTES) {
    await page.goto(`${base}/#${r}`);
    await waitFor(() => {
      const v = document.getElementById('view');
      return v.dataset.rendered === location.hash && !v.hasAttribute('aria-busy') && !!v.querySelector('h1');
    }, 15000).catch(() => problems.push(`${w}x${h} timeout rendering ${r}`));
    const issues = await page.evaluate(async () => {
      const all = [];
      // Every tab panel, not just the default one (a Coverage-tab table once overflowed unseen).
      const tabs = [...document.querySelectorAll('#view [role="tab"]')];
      for (let t = 0; t < Math.max(1, tabs.length); t++) {
        if (tabs[t]) { tabs[t].click(); await new Promise((res) => setTimeout(res, 80)); }
        for (const i of check()) all.push(`${tabs[t] ? `[${tabs[t].textContent.trim()}] ` : ''}${i}`);
      }
      if (tabs[0]) tabs[0].click();
      return [...new Set(all)];
      function check() {
      const out = [];
      const vw = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth > vw + 1) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`);
      const scrollsX = (el) => { for (let n = el.parentElement; n; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
      const shown = (el) => { const s = getComputedStyle(el); return s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length > 0; };
      const offenders = [...document.querySelectorAll('.topbar *, #view *')].filter((el) => {
        if (!shown(el) || el.closest('.visually-hidden, [hidden], svg')) return false;
        const b = el.getBoundingClientRect();
        return b.width > 0 && b.right > vw + 1 && !scrollsX(el);
      });
      for (const el of offenders.slice(0, 3)) out.push(`past right edge: <${el.tagName.toLowerCase()} class="${el.className}"> ${(el.textContent || '').trim().slice(0, 40)}`);
      // Text wider than its own box (an unbreakable string) overflows even when the box itself fits.
      // li.pipe-stage: its "→" connector arrow sits in the gap outside the card by design.
      const spill = [...document.querySelectorAll('#view *')].filter((el) => shown(el) && !el.closest('svg') && !el.matches('li.pipe-stage') && getComputedStyle(el).overflowX === 'visible' && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && !scrollsX(el));
      const leaves = spill.filter((el) => !spill.some((o) => o !== el && el.contains(o)));
      for (const el of leaves.slice(0, 3)) out.push(`text overflows its box (${el.scrollWidth} > ${el.clientWidth}): <${el.tagName.toLowerCase()} class="${el.className}"> ${(el.textContent || '').trim().slice(0, 40)}`);
      const h1 = document.querySelector('#view h1');
      if (!h1 || !shown(h1)) out.push('no visible h1');
      const brand = getComputedStyle(document.querySelector('.brand-name')).fontFamily;
      for (const e of document.querySelectorAll('#view .eyebrow')) {
        const s = getComputedStyle(e);
        if (s.fontFamily !== brand || s.fontWeight !== '750') out.push(`eyebrow not in brand typography: ${s.fontFamily} ${s.fontWeight}`);
      }
      return out;
      }
    });
    for (const i of issues) problems.push(`${w}x${h} #${r}: ${i}`);
  }
  if (w < 961) {
    await page.goto(`${base}/#/`);
    await page.click('#nav-toggle');
    // The drawer slides in (220 ms CSS transition); allow up to 1.5 s for slow headless engines.
    const drawerState = () => page.evaluate(() => {
      const s = document.getElementById('sidebar'), b = s.getBoundingClientRect();
      return { open: document.getElementById('nav-toggle').getAttribute('aria-expanded') === 'true', inside: b.left >= -1 && b.right <= document.documentElement.clientWidth + 1, visible: getComputedStyle(s).visibility !== 'hidden' };
    });
    let drawer = await drawerState();
    for (let i = 0; i < 15 && !(drawer.open && drawer.inside && drawer.visible); i++) { await new Promise((res) => setTimeout(res, 100)); drawer = await drawerState(); }
    if (!drawer.open || !drawer.inside || !drawer.visible) problems.push(`${w}x${h} navigation drawer: ${JSON.stringify(drawer)}`);
    await page.keyboard.press('Escape');
    await new Promise((res) => setTimeout(res, 300));
    if (await page.evaluate(() => document.getElementById('nav-toggle').getAttribute('aria-expanded')) !== 'false') problems.push(`${w}x${h} navigation drawer did not close on Escape`);
  }
  const ok = problems.length === before;
  if (!ok) sizeFailures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${w}x${h}: ${ROUTES.length} routes`);
}
routeFailures += sizeFailures;
for (const p of problems) console.log(`  ${p}`);
await browser.close();

const failed = results.failures.length > 0 || results.total === 0 || routeFailures > 0 || problems.length > 0;
console.log(failed ? `[${browserName}] FAILED` : `[${browserName}] all checks passed`);
process.exit(failed ? 1 : 0);
