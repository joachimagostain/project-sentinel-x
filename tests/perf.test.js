import { test, assert } from './test-runner.js';
import { ROUTE_DEPS, SEARCH_DATA, IDLE_ORDER, VIEW_FILES, routeKey, createPrefetcher, preloadModules } from '../js/prefetch.js';
import { DATASETS } from '../js/data-service.js';

const src = async (p) => (await fetch(p)).text();
const IMPORT_RE = /^\s*(?:import|export)\s[^'"`]*?from\s*['"](\.[^'"]+)['"]|^\s*import\s*['"](\.[^'"]+)['"]/gm;
const join = (dir, spec) => {
  const parts = (dir + '/' + spec).split('/');
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
};

/* ---------- start-up preloads ---------- */
test('index.html modulepreloads exactly the static import graph of app.js', async () => {
  const seen = new Set();
  async function walk(rel) {
    if (seen.has(rel)) return;
    seen.add(rel);
    const code = (await src('../' + rel)).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of code.matchAll(IMPORT_RE)) await walk(join(rel.split('/').slice(0, -1).join('/'), m[1] || m[2]));
  }
  await walk('js/app.js');
  seen.delete('js/app.js'); // loaded by its own <script type="module">
  const html = await src('../index.html');
  const preloaded = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual([...preloaded].sort(), [...seen].sort());
});

test('index.html preloads the Overview datasets with the same paths data-service fetches', async () => {
  const html = await src('../index.html');
  const pre = [...html.matchAll(/<link rel="preload" href="([^"]+)" as="fetch" crossorigin>/g)].map((m) => m[1]);
  const site = (p) => p.replace(/^(\.\.\/)+/, ''); // the test page sees dataset paths from /tests/
  assert.deepEqual(pre.sort(), [site(DATASETS.modules.path), site(DATASETS.events.path)].sort());
});

/* ---------- prefetch map stays in sync with the code ---------- */
test('every route dependency names a real view loader and real datasets', async () => {
  const app = await src('../js/app.js');
  for (const [key, d] of Object.entries(ROUTE_DEPS)) {
    if (d.view) assert.ok(new RegExp(`\\b${d.view}: \\(\\) => import\\(`).test(app), `app.js V has ${d.view} (route ${key})`);
    for (const n of d.data) assert.ok(DATASETS[n], `dataset ${n} exists (route ${key})`);
  }
  for (const key of IDLE_ORDER) assert.ok(ROUTE_DEPS[key], `idle order key ${key} is a route`);
});

test('each view prefetch covers every dataset that view loads', async () => {
  const file = { about: 'about', components: 'components', soc: 'soc', threatIntel: 'threat-intel', attacks: 'attacks', incidents: 'incidents', siem: 'siem', detections: 'detections', vulnerabilities: 'vulnerabilities', network: 'network', tools: 'tools', knowledge: 'knowledge' };
  for (const d of Object.values(ROUTE_DEPS)) {
    if (!d.view) continue;
    const code = await src(`../js/views/${file[d.view]}.js`);
    const used = [...new Set([...code.matchAll(/\bload\('([\w-]+)'/g)].map((m) => m[1]))];
    for (const n of used) assert.ok(d.data.includes(n), `${d.view} loads ${n} but its prefetch does not`);
  }
});

test('search prefetch matches the Knowledge Centre search index datasets', async () => {
  const code = await src('../js/views/knowledge.js');
  const m = code.match(/const names = \[([^\]]+)\];/);
  assert.ok(m, 'knowledge.js lists its search datasets');
  const names = [...m[1].matchAll(/'([\w-]+)'/g)].map((x) => x[1]);
  assert.deepEqual([...SEARCH_DATA].sort(), names.sort());
});

/* ---------- prefetcher behaviour ---------- */
test('routeKey reads the first path segment of paths and hrefs', () => {
  assert.equal(routeKey('/incidents/IR-2026-004'), 'incidents');
  assert.equal(routeKey('#/knowledge?tab=search&q=x'), 'knowledge');
  assert.equal(routeKey('#/'), '');
  assert.equal(routeKey(''), '');
  assert.equal(routeKey(null), '');
});

test('prefetcher: memoises, loads view + datasets once, retries after a failure, ignores unknown routes', async () => {
  const calls = [];
  let fail = true;
  const views = { soc: () => { calls.push('view:soc'); return Promise.resolve({}); } };
  const loadData = (n) => { calls.push('data:' + n); return n === 'telemetry' && fail ? Promise.reject(new Error('offline')) : Promise.resolve({}); };
  const preloads = [];
  const p = createPrefetcher({ views, loadData, preload: (files) => preloads.push(...files) });
  assert.equal(await p.warm('/soc'), false, 'a failed warm-up reports false');
  assert.equal(p.isWarm('/soc'), false, 'and is forgotten so it can be retried');
  fail = false;
  assert.equal(await p.warm('#/soc'), true);
  const n = calls.length;
  assert.equal(await p.warm('/soc/anything'), true);
  assert.equal(calls.length, n, 'a warm module is not fetched again');
  assert.equal(await p.warm('/no-such-module'), false);
  assert.ok(calls.includes('view:soc') && calls.includes('data:events') && calls.includes('data:telemetry'));
  assert.ok(preloads.includes('js/views/soc.js') && preloads.includes('js/components/charts.js'), 'the view tree is preloaded');
});

test('preloadModules adds one modulepreload link per file, once', () => {
  const doc = document.implementation.createHTMLDocument('t');
  preloadModules(['js/zz-test-a.js', 'js/zz-test-b.js', 'js/zz-test-a.js'], doc);
  preloadModules(['js/zz-test-b.js'], doc);
  const links = [...doc.head.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.getAttribute('href'));
  assert.deepEqual(links, ['js/zz-test-a.js', 'js/zz-test-b.js']);
});

test('VIEW_FILES lists exactly each view module tree, minus the start-up graph', async () => {
  async function graph(entry) {
    const seen = new Set();
    async function walk(rel) {
      if (seen.has(rel)) return;
      seen.add(rel);
      const code = (await src('../' + rel)).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of code.matchAll(IMPORT_RE)) await walk(join(rel.split('/').slice(0, -1).join('/'), m[1] || m[2]));
    }
    await walk(entry);
    return seen;
  }
  const boot = await graph('js/app.js');
  const file = { about: 'about', components: 'components', soc: 'soc', threatIntel: 'threat-intel', attacks: 'attacks', incidents: 'incidents', siem: 'siem', detections: 'detections', vulnerabilities: 'vulnerabilities', network: 'network', tools: 'tools', knowledge: 'knowledge' };
  assert.deepEqual(Object.keys(VIEW_FILES).sort(), Object.keys(file).sort());
  for (const [k, f] of Object.entries(file)) {
    const want = [...await graph(`js/views/${f}.js`)].filter((p) => !boot.has(p)).sort();
    assert.deepEqual([...VIEW_FILES[k]].sort(), want, `VIEW_FILES.${k}`);
  }
});

test('prefetcher: idle warm-up is skipped on data-saver and 2G connections only', async () => {
  for (const [net, want] of [[{ saveData: true, effectiveType: '4g' }, 'skipped'], [{ saveData: false, effectiveType: '2g' }, 'skipped'], [{ saveData: false, effectiveType: 'slow-2g' }, 'skipped'], [{ saveData: false, effectiveType: '3g' }, 'done'], [{ saveData: false, effectiveType: '' }, 'done']]) {
    let touched = false;
    const p = createPrefetcher({ views: {}, loadData: () => { touched = true; return Promise.resolve(); }, preload: () => {}, network: () => net });
    assert.equal(await p.idle(['tools']), want, JSON.stringify(net));
    assert.equal(touched, want === 'done', `datasets loaded: ${JSON.stringify(net)}`);
  }
});

test('prefetcher: idle preloads every module tree first, then warms all modules, also on perf-lite devices', async () => {
  const root = document.documentElement;
  const had = root.classList.contains('perf-lite');
  root.classList.add('perf-lite'); // slower CPU: still prefetches (gently, one module at a time)
  try {
    const events = [];
    const views = { soc: () => { events.push('import:soc'); return Promise.resolve({}); }, tools: () => { events.push('import:tools'); return Promise.resolve({}); } };
    const p = createPrefetcher({ views, loadData: () => Promise.resolve({}), preload: (files) => events.push('preload:' + files.at(-1)), network: () => ({ saveData: false, effectiveType: '4g' }) });
    assert.equal(await p.idle(['soc', 'tools']), 'done');
    assert.ok(p.isWarm('/soc') && p.isWarm('/tools'), 'both modules warmed');
    const firstImport = events.findIndex((e) => e.startsWith('import:'));
    assert.ok(events.indexOf('preload:js/views/soc.js') < firstImport && events.indexOf('preload:js/views/tools.js') < firstImport, `all trees preloaded before any import: ${events.join(', ')}`);
  } finally {
    if (!had) root.classList.remove('perf-lite');
  }
});

/* ---------- eyebrow typography ---------- */
test('every eyebrow uses the brand wordmark typography, with no per-page overrides', async () => {
  const main = (await src('../css/main.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = main.match(/\.eyebrow \{([^}]+)\}/);
  assert.ok(rule, '.eyebrow rule exists');
  assert.ok(/font: var\(--brand-weight\) \.72rem var\(--font-brand\)/.test(rule[1]), 'brand weight + brand family');
  assert.ok(/letter-spacing: var\(--brand-tracking\)/.test(rule[1]), 'brand letter spacing');
  assert.ok(/text-transform: uppercase/.test(rule[1]));
  const files = ['main', 'components', 'dashboard', 'intel', 'ir', 'net', 'kb', 'responsive', 'themes'];
  for (const f of files) {
    const css = (await src(`../css/${f}.css`)).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]*\.eyebrow[^{}]*)\{([^}]*)\}/g)) {
      if (m[1].trim() === '.eyebrow' && f === 'main') continue;
      assert.ok(!/font|letter-spacing/.test(m[2]), `${f}.css overrides eyebrow typography in "${m[1].trim()}"`);
    }
  }
});
