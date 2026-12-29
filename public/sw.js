const SHELL_CACHE = 'wf-nexus-shell-v31';
const DATA_CACHE = 'wf-nexus-data-v31';
const SCOPE = self.registration.scope;

function scoped(path) {
  return new URL(path, SCOPE).href;
}

const SHELL = [
  '',
  'index.html',
  'assets/css/styles.css',
  'js/app.js',
  'js/arbitration.js',
  'js/bounty-data.js',
  'js/bounty-seed.js',
  'js/calendar-birthdays.js',
  'js/clan-weekly.js',
  'js/clan-weekly-cache.js',
  'js/completion-sync.js',
  'js/custom-colors.js',
  'js/cycle-backgrounds.js',
  'js/dom.js',
  'js/drops-search.js',
  'js/factions.js',
  'js/features.js',
  'js/fornax-bounty-data.js',
  'js/green-screen.js',
  'js/hide-sync.js',
  'js/i18n.js',
  'js/icons.js',
  'js/kim.js',
  'js/localize.js',
  'js/market.js',
  'js/normalize.js',
  'js/pages/arbitration.js',
  'js/pages/drops.js',
  'js/pages/glyphs.js',
  'js/pages/home.js',
  'js/pages/kim.js',
  'js/pages/live.js',
  'js/pages/market.js',
  'js/pages/palette.js',
  'js/pages/placeholder.js',
  'js/pages/riven.js',
  'js/pages/todo.js',
  'js/page-version.js',
  'js/palette.js',
  'js/riven.js',
  'js/riven-data.js',
  'js/riven-scan.js',
  'js/riven-splice-data.js',
  'js/riven-trade.js',
  'js/riven-weapons.js',
  'js/steel-path-incursions.js',
  'js/tau-nodes.js',
  'js/time.js',
  'js/versioned-data.js',
  'js/weapon-stores.js',
  'js/wfm-whisper.js',
  'js/worldstate-freshness.js',
  'locales/zh-CN.json',
  'locales/en.json',
  'data/versions.json',
  'manifest.json',
].map(scoped);
// Available in the bundled Pages output, but not in the unbundled server tree.
const OPTIONAL_SHELL = [
  'data/worldstate.json',
  'data/worldstate-cn.json',
].map(scoped);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      await cache.addAll(SHELL);
      await Promise.allSettled(OPTIONAL_SHELL.map((url) => cache.add(url)));
    }),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== DATA_CACHE)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return (await cache.match(request)) || Response.error();
  }
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  }
  return response;
}

function isDataRequest(pathname) {
  return pathname.endsWith('/data/worldstate.json')
    || pathname.endsWith('/data/worldstate-cn.json');
}

function shouldBypassCache(pathname) {
  return pathname.includes('/assets/ocr/')
    || pathname.endsWith('/data/arbitration-schedule.csv')
    || pathname.endsWith('/data/arbitration.json')
    || pathname.endsWith('/data/drops.json')
    || pathname.endsWith('/data/kim.json')
    || pathname.endsWith('/data/palette.json')
    || pathname.endsWith('/data/steel-path-incursions.json')
    || pathname.endsWith('/data/terms.zh.json');
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return;
  if (shouldBypassCache(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, SHELL_CACHE));
    return;
  }

  if (isDataRequest(url.pathname)) {
    event.respondWith(networkFirst(request, DATA_CACHE));
    return;
  }

  if (/\.(?:html|css|js|json|webmanifest)$/i.test(url.pathname)) {
    event.respondWith(networkFirst(request, SHELL_CACHE));
    return;
  }

  event.respondWith(cacheFirst(request, SHELL_CACHE));
});
