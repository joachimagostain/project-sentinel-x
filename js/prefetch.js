/**
 * Prefetching: get a module's code and data into memory BEFORE it is needed, so
 * opening it is instant. Nothing is rendered here; data-service.js and the browser's
 * module map keep what is loaded, so a warm module never asks the network again.
 *
 * Strategy (intelligent, not "load everything at once"):
 *   - intent: pointer over, keyboard focus on, or a touch on an in-app link warms that module;
 *   - idle:   after the first page is shown, the remaining modules are warmed one at a
 *             time in idle periods (skipped on data-saver and low-end devices);
 *   - router: navigation awaits the same warm-up, so the current page stays on screen
 *             until the next one is ready (no blank view while a module downloads).
 * Failures are swallowed here: rendering reports errors as before, and a failed warm-up
 * is forgotten so it can be retried.
 */
import { load } from './data-service.js';

/** Each route's first path segment → its view module and the datasets that view loads. */
export const ROUTE_DEPS = {
  '': { view: null, data: ['modules', 'events'] },
  about: { view: 'about', data: [] },
  components: { view: 'components', data: ['events'] },
  soc: { view: 'soc', data: ['events', 'telemetry'] },
  'threat-intel': { view: 'threatIntel', data: ['attacks', 'intel'] },
  attacks: { view: 'attacks', data: ['attacks', 'intel'] },
  incidents: { view: 'incidents', data: ['attacks', 'events', 'incidents', 'intel', 'logs'] },
  siem: { view: 'siem', data: ['intel', 'logs', 'siemTools'] },
  detections: { view: 'detections', data: ['attacks', 'detections', 'incidents', 'intel', 'logs'] },
  vulnerabilities: { view: 'vulnerabilities', data: ['attacks', 'cves', 'intel'] },
  network: { view: 'network', data: ['network'] },
  tools: { view: 'tools', data: ['tools'] },
  knowledge: { view: 'knowledge', data: ['knowledge'] }
};

/**
 * Each view's module tree, minus what the start-up page already loaded (index.html modulepreloads).
 * Requested all at once when a view is warmed, so its code arrives in ONE round trip instead of
 * one per import level. tests/perf.test.js recomputes these from the source and fails if they drift.
 */
const C = 'js/components/', U = 'js/utils/attack.js';
export const VIEW_FILES = {
  about: ['js/views/about.js'],
  components: [`${C}code-block.js`, `${C}data-table.js`, `${C}event-drawer.js`, `${C}export.js`, `${C}filter-bar.js`, `${C}tabs.js`, `${C}toast.js`, 'js/views/components.js'],
  soc: [`${C}charts.js`, `${C}code-block.js`, `${C}data-table.js`, `${C}event-drawer.js`, `${C}export.js`, `${C}filter-bar.js`, `${C}toast.js`, U, 'js/views/soc.js'],
  threatIntel: [`${C}data-table.js`, `${C}export.js`, `${C}filter-bar.js`, `${C}intel-ui.js`, `${C}ioc-lookup.js`, `${C}tabs.js`, `${C}toast.js`, 'js/shared/indicators.js', U, 'js/views/threat-intel.js'],
  attacks: [`${C}export.js`, `${C}filter-bar.js`, `${C}intel-ui.js`, `${C}toast.js`, U, 'js/views/attacks.js'],
  incidents: [`${C}code-block.js`, `${C}data-table.js`, `${C}export.js`, `${C}filter-bar.js`, `${C}intel-ui.js`, `${C}log-view.js`, `${C}toast.js`, 'js/siem/correlation.js', 'js/siem/parsers.js', U, 'js/views/incidents.js'],
  siem: [`${C}code-block.js`, `${C}data-table.js`, `${C}export.js`, `${C}log-view.js`, `${C}tabs.js`, `${C}toast.js`, 'js/siem/correlation.js', 'js/siem/parsers.js', 'js/siem/query.js', U, 'js/views/siem.js'],
  detections: [`${C}code-block.js`, `${C}data-table.js`, `${C}export.js`, `${C}filter-bar.js`, `${C}intel-ui.js`, `${C}log-view.js`, `${C}tabs.js`, `${C}toast.js`, 'js/detection/sigma.js', 'js/detection/yaml.js', 'js/siem/correlation.js', 'js/siem/parsers.js', U, 'js/views/detections.js'],
  vulnerabilities: [`${C}data-table.js`, `${C}export.js`, `${C}filter-bar.js`, `${C}intel-ui.js`, `${C}toast.js`, 'js/network/cvss.js', U, 'js/views/vulnerabilities.js'],
  network: [`${C}intel-ui.js`, `${C}tabs.js`, 'js/network/packets.js', 'js/network/policy.js', U, 'js/views/network.js'],
  tools: [`${C}filter-bar.js`, `${C}intel-ui.js`, U, 'js/views/tools.js'],
  knowledge: [`${C}filter-bar.js`, `${C}intel-ui.js`, `${C}tabs.js`, 'js/search/search.js', U, 'js/views/knowledge.js']
};

/** Ask the browser to fetch module files in parallel (each file once per page). */
const preloaded = new Set();
export function preloadModules(files, doc = document) {
  for (const href of files) {
    if (preloaded.has(href)) continue;
    preloaded.add(href);
    const link = doc.createElement('link');
    link.rel = 'modulepreload';
    link.setAttribute('href', href);
    doc.head.append(link);
  }
}

/** The Knowledge Centre search index (knowledge.js loadSearchData) needs these. */
export const SEARCH_DATA = ['modules', 'knowledge', 'tools', 'intel', 'attacks', 'detections', 'cves', 'incidents', 'network'];

/** Idle warm-up order: the modules people open most first, the largest dataset (CVEs) late. */
export const IDLE_ORDER = ['soc', 'incidents', 'siem', 'detections', 'threat-intel', 'attacks', 'network', 'tools', 'knowledge', 'vulnerabilities', 'about', 'components'];

/** First segment of a route path or in-app href: '#/incidents/IR-1?x=1' → 'incidents'. */
export function routeKey(pathOrHref) {
  const p = String(pathOrHref || '').replace(/^#/, '').split('?')[0];
  return p.split('/').filter(Boolean)[0] || '';
}

/**
 * @param {Object} opts
 * @param {Object<string, () => Promise>} opts.views  view loaders (app.js `V`)
 * @param {(name: string) => Promise} [opts.loadData]  dataset loader (data-service `load`)
 */
/** The visitor's connection hints (Network Information API; absent in some browsers → treated as fast). */
function connectionHints() {
  const c = navigator.connection;
  return { saveData: !!(c && c.saveData), effectiveType: (c && c.effectiveType) || '' };
}

export function createPrefetcher({ views, loadData = load, preload = preloadModules, network = connectionHints }) {
  const warming = new Map(); // key → promise

  function warmKey(key, deps) {
    if (warming.has(key)) return warming.get(key);
    const jobs = [];
    if (deps.view && VIEW_FILES[deps.view]) preload(VIEW_FILES[deps.view]); // whole tree in parallel…
    if (deps.view && views[deps.view]) jobs.push(views[deps.view]()); // …then import, served from those fetches
    for (const name of deps.data) jobs.push(loadData(name));
    const p = Promise.all(jobs).then(() => true, () => { warming.delete(key); return false; });
    warming.set(key, p);
    return p;
  }

  /** Warm the module behind a route path or href. Unknown routes resolve at once. */
  function warm(pathOrHref) {
    const key = routeKey(pathOrHref);
    const deps = ROUTE_DEPS[key];
    return deps ? warmKey(key, deps) : Promise.resolve(false);
  }

  const warmSearch = () => warmKey('#search', { view: 'knowledge', data: SEARCH_DATA });

  /** Pointer, focus and touch on in-app links warm their module before the click lands. */
  function listen(root = document) {
    const onIntent = (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a[href^="#/"]') : null;
      if (a) warm(a.getAttribute('href'));
    };
    for (const type of ['pointerover', 'focusin', 'touchstart']) root.addEventListener(type, onIntent, { passive: true });
  }

  /**
   * Warm the other modules in the background after the first page is shown.
   * Skipped only when the visitor asks to save data or is on a very slow (2G) connection:
   * prefetching is network work, so slower CPUs (html.perf-lite) still benefit and still get it.
   * First idle moment: every module's code is requested at once (small, fetched in parallel).
   * Then modules are warmed (import + datasets) a few at a time: 3 in parallel, 1 on perf-lite.
   */
  function idle(order = IDLE_ORDER) {
    const net = network();
    if (net.saveData || /(^|-)2g$/.test(net.effectiveType)) return Promise.resolve('skipped');
    const gentle = document.documentElement.classList.contains('perf-lite');
    const whenIdle = () => new Promise((res) => ('requestIdleCallback' in window ? window.requestIdleCallback(res, { timeout: 500 }) : window.setTimeout(res, 100)));
    return (async () => {
      await whenIdle();
      for (const key of order) { const v = ROUTE_DEPS[key] && ROUTE_DEPS[key].view; if (v && VIEW_FILES[v]) preload(VIEW_FILES[v]); }
      const queue = [...order];
      const worker = async () => { while (queue.length) { const key = queue.shift(); await whenIdle(); await warm('/' + key); } };
      await Promise.all(Array.from({ length: gentle ? 1 : 3 }, worker));
      return 'done';
    })();
  }

  return { warm, warmSearch, listen, idle, isWarm: (pathOrHref) => warming.has(routeKey(pathOrHref)) };
}
