import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import {
  mkdir,
  readFile,
  rename,
  stat,
  writeFile,
} from 'node:fs/promises';
import { loadOfficialWorldstate } from './src/official.mjs';
import {
  RequestStatsStore,
  normalizeStatsResource,
  statsAuthorized,
} from './src/request-stats.mjs';
import {
  configuredCloudflareTrust,
  configuredTrustProxyHops,
  resolveClientIp,
} from './src/client-ip.mjs';
import { WeaponStoreService } from './src/weapon-store-service.mjs';
import {
  WfmError,
  WfmService,
  parseWfmOrdersQuery,
} from './src/wfm-service.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const APP_VERSION = require('./package.json').version || '0.0.0';
const PUBLIC_DIR = path.join(ROOT, 'public');
const DOCS_DATA_DIR = path.join(ROOT, 'docs', 'data');
const STATIC_SNAPSHOT_FALLBACKS = new Map([
  ['/data/worldstate.json', path.join(DOCS_DATA_DIR, 'worldstate.json')],
  ['/data/worldstate-cn.json', path.join(DOCS_DATA_DIR, 'worldstate-cn.json')],
]);
const CACHE_DIR = path.join(ROOT, '.cache');
const STATS_DIR = path.join(ROOT, '.data');
const PORT = Number.parseInt(process.env.PORT || '4173', 10);
const HOST = process.env.HOST || '127.0.0.1';
const API_TTL_MS = 30_000;
const FRESH_MIN_INTERVAL_MS = readIntEnv('WF_FRESH_MIN_INTERVAL_MS', 5_000);
const TRUST_PROXY_HOPS = configuredTrustProxyHops(process.env);
const TRUST_CLOUDFLARE = configuredCloudflareTrust(process.env);
const WEAPON_STORES_FRESH_INTERVAL_MS = readIntEnv('WF_WEAPON_STORES_FRESH_INTERVAL_MS', 30_000);
const FAILURE_BASE_MS = 15_000;
const FAILURE_MAX_MS = 300_000;
const STATIC_CACHE_LIMIT = 128;
// The unbundled app graph can request more than 60 files during first load,
// while the service worker installs and precaches the same shell in parallel.
// A first load fetches the module graph plus the service-worker shell in one
// burst; keep that legitimate burst well inside the token budget while the
// sustained refill rate continues to protect the local server.
const STATIC_RATE_LIMIT_CAPACITY = 1200;
const STATIC_RATE_LIMIT_REFILL_MS = 250;
const allowedOrigins = new Set(
  (process.env.WF_ALLOWED_ORIGINS || [
    'https://zjm960929.github.io',
    'https://warframe-nexus-zjm.onrender.com',
    `http://127.0.0.1:${PORT}`,
    `http://localhost:${PORT}`,
  ].join(','))
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
);

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.csv', 'text/csv; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.woff2', 'font/woff2'],
]);

const memoryCache = new Map();
const inflight = new Map();
const gzipCache = new Map();
const rateBuckets = new Map();
const weaponStoreService = new WeaponStoreService();
const wfmService = new WfmService({ version: APP_VERSION });
const statsToken = process.env.WF_NEXUS_STATS_TOKEN || '';
const statsFilePath = process.env.WF_NEXUS_STATS_FILE === 'off'
  ? null
  : process.env.WF_NEXUS_STATS_FILE || path.join(STATS_DIR, 'request-stats.json');
const requestStats = new RequestStatsStore({
  filePath: statsFilePath,
  retentionDays: readIntEnv('WF_NEXUS_STATS_RETENTION_DAYS', 30),
  flushDelayMs: readIntEnv('WF_NEXUS_STATS_FLUSH_MS', 5_000),
  maxEntries: readIntEnv('WF_NEXUS_STATS_MAX_ENTRIES', 50_000),
});
await requestStats.load();

function readIntEnv(name, fallback) {
  const value = Number.parseInt(process.env[name] || '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function jsonEnvelope(data, meta) {
  return { data, meta };
}

function cachedEnvelope(envelope, cacheStatus, lang = envelope.meta?.lang) {
  return {
    ...envelope,
    meta: { ...envelope.meta, ...(lang ? { lang } : {}), cacheStatus },
  };
}

function cacheFailure(error, cooldownUntil, failureCount) {
  error.cooldownUntil = cooldownUntil;
  error.failureCount = failureCount;
  error.retryAfterSeconds = Math.max(1, Math.ceil((cooldownUntil - Date.now()) / 1000));
  return error;
}

function parseRetryAfter(value) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}

function takeToken(key, capacity, refillMs) {
  const now = Date.now();
  if (rateBuckets.size > 4096 && !rateBuckets.has(key)) {
    rateBuckets.delete(rateBuckets.keys().next().value);
  }
  const current = rateBuckets.get(key);
  const bucket = current || { tokens: capacity, updatedAt: now };
  const refill = Math.max(0, now - bucket.updatedAt) / refillMs;
  bucket.tokens = Math.min(capacity, bucket.tokens + refill);
  bucket.updatedAt = now;
  if (bucket.tokens < 1) {
    rateBuckets.set(key, bucket);
    return false;
  }
  bucket.tokens -= 1;
  rateBuckets.set(key, bucket);
  return true;
}

function isAllowedOrigin(origin) {
  return !origin || allowedOrigins.has(origin);
}

function applyCors(response, request) {
  const origin = request.headers.origin;
  if (!isAllowedOrigin(origin)) return false;
  if (origin) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
    response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
    response.setHeader('Access-Control-Expose-Headers', 'X-WF-Cache, Retry-After, ETag');
    response.setHeader('Access-Control-Max-Age', '86400');
  }
  return true;
}

function sendText(response, status, text, extraHeaders = {}) {
  const body = Buffer.from(String(text));
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': body.length,
    ...extraHeaders,
  });
  response.end(body);
}

function normalizeRegion(value) {
  return value === 'cn' ? 'cn' : 'global';
}

function cacheKey(region) {
  return region;
}

function cachePath(_lang, region = 'global') {
  return path.join(CACHE_DIR, `worldstate-${region === 'cn' ? 'cn' : 'global'}.json`);
}

async function readDiskCache(lang, region = 'global') {
  try {
    const raw = await readFile(cachePath(lang, region), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.meta !== 'object' || parsed.meta === null) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeDiskCache(lang, region, envelope) {
  try {
    await mkdir(CACHE_DIR, { recursive: true });
    const target = cachePath(lang, region);
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(envelope), 'utf8');
    await rename(tmp, target);
  } catch (error) {
    console.warn(`[cache] could not persist ${lang}: ${error.message}`);
  }
}

async function getWorldstate(lang, { fresh = false, region = 'global' } = {}) {
  const now = Date.now();
  const key = cacheKey(region);
  let entry = memoryCache.get(key);
  if (!entry) {
    const disk = await readDiskCache(lang, region);
    if (disk) {
      entry = {
        envelope: disk.data ? disk : null,
        fetchedAtMs: Number(disk.meta?.fetchedAtMs) || 0,
        lastAttemptAtMs: Number(disk.meta?.lastAttemptAtMs) || 0,
        failureCount: Number(disk.meta?.failureCount) || 0,
        cooldownUntil: Number(disk.meta?.cooldownUntil) || 0,
      };
      memoryCache.set(key, entry);
    }
  }

  if (entry?.cooldownUntil > now) {
    if (entry.envelope) {
      return cachedEnvelope({
        ...entry.envelope,
        meta: {
          ...entry.envelope.meta,
          stale: true,
          lastAttemptAtMs: entry.lastAttemptAtMs,
          cooldownUntil: entry.cooldownUntil,
          error: entry.envelope.meta?.error || 'worldstate cooldown active',
        },
      }, 'stale', lang);
    }
    throw cacheFailure(new Error('worldstate cooldown active'), entry.cooldownUntil, entry.failureCount);
  }

  if (!fresh && entry?.envelope && now - entry.fetchedAtMs < API_TTL_MS) {
    return cachedEnvelope(entry.envelope, 'hit', lang);
  }

  if (inflight.has(key)) {
    return inflight.get(key);
  }

  if (fresh && entry?.envelope && now - entry.lastAttemptAtMs < FRESH_MIN_INTERVAL_MS) {
    return cachedEnvelope(entry.envelope, 'hit', lang);
  }

  let task;
  task = (async () => {
    try {
      const { data, upstream } = await loadOfficialWorldstate({ region });
      const fetchedAtMs = Date.now();
      const envelope = jsonEnvelope(data, {
        lang,
        region,
        dataLanguage: 'en',
        localization: 'terms.zh.json',
        fetchedAt: new Date(fetchedAtMs).toISOString(),
        fetchedAtMs,
        upstream,
        stale: false,
      });
      entry = {
        envelope,
        fetchedAtMs,
        lastAttemptAtMs: fetchedAtMs,
        failureCount: 0,
        cooldownUntil: 0,
      };
      memoryCache.set(key, entry);
      await writeDiskCache(lang, region, envelope);
      return cachedEnvelope(envelope, 'fresh');
    } catch (error) {
      const failureCount = (entry?.failureCount || 0) + 1;
      const retryAfterMs = parseRetryAfter(error.retryAfter);
      const backoffMs = Math.min(
        FAILURE_MAX_MS,
        FAILURE_BASE_MS * 2 ** Math.min(failureCount - 1, 10),
      );
      const cooldownUntil = Date.now() + Math.max(retryAfterMs, backoffMs);
      if (entry?.envelope) {
        const stale = {
          ...entry.envelope,
          meta: {
            ...entry.envelope.meta,
            stale: true,
            error: error.message,
            lastAttemptAtMs: Date.now(),
            failureCount,
            cooldownUntil,
          },
        };
        entry = {
          ...entry,
          envelope: stale,
          lastAttemptAtMs: Date.now(),
          failureCount,
          cooldownUntil,
        };
        memoryCache.set(key, entry);
        await writeDiskCache(lang, region, stale);
        return cachedEnvelope(stale, 'stale', lang);
      }
      const failureMeta = {
        lang,
        region,
        dataLanguage: 'en',
        localization: 'terms.zh.json',
        fetchedAt: null,
        fetchedAtMs: 0,
        stale: true,
        error: error.message,
        lastAttemptAtMs: Date.now(),
        failureCount,
        cooldownUntil,
      };
      entry = {
        envelope: null,
        fetchedAtMs: 0,
        lastAttemptAtMs: Date.now(),
        failureCount,
        cooldownUntil,
      };
      memoryCache.set(key, entry);
      await writeDiskCache(lang, region, { data: null, meta: failureMeta });
      throw cacheFailure(error, cooldownUntil, failureCount);
    } finally {
      if (inflight.get(key) === task) inflight.delete(key);
    }
  })();

  inflight.set(key, task);
  return task;
}

async function getWeaponStores({ fresh = false } = {}) {
  return weaponStoreService.getEnvelope({ fresh });
}

function setSecurityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "img-src 'self' data: blob: https://*.warframe.com",
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "worker-src 'self' blob:",
      "connect-src 'self'",
      "font-src 'self'",
      "object-src 'none'",
    ].join('; '),
  );
}

function sendJson(response, status, value, extraHeaders = {}) {
  const body = JSON.stringify(value);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  };
  setSecurityHeaders(response);
  response.writeHead(status, headers);
  response.end(body);
}

function sendMarketJson(request, response, status, value, extraHeaders = {}) {
  const raw = Buffer.from(JSON.stringify(value));
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  };
  let body = raw;
  if (raw.length > 1024) {
    const vary = response.getHeader('Vary');
    const varyValues = String(vary || '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (!varyValues.some((entry) => entry.toLowerCase() === 'accept-encoding')) {
      varyValues.push('Accept-Encoding');
    }
    response.setHeader('Vary', varyValues.join(', '));
    if (acceptsGzip(request.headers['accept-encoding'])) {
      body = gzipSync(raw, { level: 6 });
      headers['Content-Encoding'] = 'gzip';
    }
  }
  headers['Content-Length'] = body.length;
  setSecurityHeaders(response);
  response.writeHead(status, headers);
  if (request.method === 'HEAD') response.end();
  else response.end(body);
}

function isTextual(contentType) {
  return /^(text\/|application\/(json|javascript|xml)|image\/svg\+xml)/.test(contentType);
}

function acceptsGzip(header) {
  return String(header || '').split(',').some((entry) => {
    const [coding, ...parameters] = entry.trim().toLowerCase().split(';');
    if (coding.trim() !== 'gzip') return false;
    const quality = parameters
      .map((parameter) => parameter.trim())
      .find((parameter) => parameter.startsWith('q='));
    return quality === undefined || Number(quality.slice(2)) > 0;
  });
}

async function serveStatic(request, response, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Bad request');
    return;
  }

  if (pathname === '/') pathname = '/index.html';

  const candidate = path.resolve(PUBLIC_DIR, `.${pathname}`);
  if (!candidate.startsWith(PUBLIC_DIR + path.sep) && candidate !== PUBLIC_DIR) {
    response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Forbidden');
    return;
  }

  let filePath = candidate;
  let fileInfo;
  try {
    fileInfo = await stat(filePath);
    if (fileInfo.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      fileInfo = await stat(filePath);
    }
  } catch {
    const snapshotFallback = STATIC_SNAPSHOT_FALLBACKS.get(pathname);
    if (snapshotFallback) {
      try {
        filePath = snapshotFallback;
        fileInfo = await stat(filePath);
      } catch {
        fileInfo = null;
      }
    }
    if (!path.extname(pathname)) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
      try {
        fileInfo = await stat(filePath);
      } catch {
        fileInfo = null;
      }
    }
    if (!fileInfo) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES.get(ext) || 'application/octet-stream';
  const etag = `W/"${Math.trunc(fileInfo.mtimeMs).toString(16)}-${fileInfo.size.toString(16)}"`;
  const headers = {
    'Content-Type': contentType,
    'Cache-Control': 'no-cache',
    ETag: etag,
    'Last-Modified': fileInfo.mtime.toUTCString(),
  };
  setSecurityHeaders(response);
  const acceptEncoding = request.headers['accept-encoding'] || '';
  if (isTextual(contentType)) headers.Vary = 'Accept-Encoding';

  const ifNoneMatch = request.headers['if-none-match'];
  if (ifNoneMatch && ifNoneMatch.split(',').some((value) => value.trim() === etag)) {
    response.writeHead(304, headers);
    response.end();
    return;
  }

  let body;
  try {
    body = await readFile(filePath);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }

  if (isTextual(contentType) && acceptsGzip(acceptEncoding) && body.length > 512) {
    const cacheKey = `${filePath}:gzip`;
    const cached = gzipCache.get(cacheKey);
    if (cached && cached.mtimeMs === fileInfo.mtimeMs && cached.size === fileInfo.size) {
      body = cached.body;
    } else {
      body = gzipSync(body, { level: 6 });
      gzipCache.set(cacheKey, {
        mtimeMs: fileInfo.mtimeMs,
        size: fileInfo.size,
        body,
      });
      if (gzipCache.size > STATIC_CACHE_LIMIT) {
        gzipCache.delete(gzipCache.keys().next().value);
      }
    }
    headers['Content-Encoding'] = 'gzip';
  }
  headers['Content-Length'] = body.length;
  response.writeHead(200, headers);
  if (request.method === 'HEAD') response.end();
  else response.end(body);
}

async function handleRequest(request, response) {
  let url;
  try {
    url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  } catch {
    sendText(response, 400, 'Bad request');
    return;
  }
  setSecurityHeaders(response);
  if (!applyCors(response, request)) {
    sendText(response, 403, 'Origin not allowed');
    return;
  }
  const ip = resolveClientIp(request, {
    trustProxyHops: TRUST_PROXY_HOPS,
    trustCloudflare: TRUST_CLOUDFLARE,
  });

  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    response.end();
    return;
  }

  const statsResource = normalizeStatsResource(url.pathname);
  if (statsResource) {
    requestStats.record({
      ip,
      api: statsResource,
      version: statsResource.startsWith('/api/')
        ? url.searchParams.get('v') ?? request.headers['x-wf-nexus-version'] ?? ''
        : request.headers['x-wf-nexus-version'] ?? '',
    });
  }

  if (url.pathname === '/api/stats') {
    if (!takeToken(`stats:${ip}`, 30, 1_000)) {
      sendJson(response, 429, { error: 'rate_limited' }, { 'Retry-After': '1' });
      return;
    }
    if (!statsToken) {
      sendJson(response, 503, {
        error: 'stats_disabled',
        message: 'Set WF_NEXUS_STATS_TOKEN to enable request statistics.',
      });
      return;
    }
    if (!statsAuthorized(request, statsToken)) {
      sendJson(response, 401, { error: 'unauthorized' }, { 'WWW-Authenticate': 'Bearer' });
      return;
    }
    const date = url.searchParams.get('date');
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      sendJson(response, 400, { error: 'invalid_date' });
      return;
    }
    const rawLimit = url.searchParams.get('limit');
    const limit = rawLimit === null ? 500 : Number.parseInt(rawLimit, 10);
    if (!Number.isFinite(limit) || limit < 1) {
      sendJson(response, 400, { error: 'invalid_limit' });
      return;
    }
    sendJson(response, 200, requestStats.snapshot({
      date,
      api: url.searchParams.get('api'),
      version: url.searchParams.get('version'),
      ip: url.searchParams.get('ip'),
      limit,
    }));
    return;
  }

  if (url.pathname === '/api/health') {
    sendJson(response, 200, { ok: true, now: new Date().toISOString() });
    return;
  }

  if (url.pathname === '/api/weapon-stores') {
    if (!takeToken(`weapon-stores:${ip}`, 30, 1_000)) {
      sendJson(response, 429, { error: 'rate_limited' }, { 'Retry-After': '1' });
      return;
    }
    const fresh = url.searchParams.get('fresh') === '1';
    if (fresh && !takeToken(`weapon-stores-fresh:${ip}`, 2, WEAPON_STORES_FRESH_INTERVAL_MS)) {
      sendJson(response, 429, { error: 'fresh_rate_limited' }, {
        'Retry-After': String(Math.ceil(WEAPON_STORES_FRESH_INTERVAL_MS / 1000)),
      });
      return;
    }
    const envelope = await getWeaponStores({ fresh });
    sendJson(response, 200, envelope, {
      'X-WF-Cache': envelope.meta.cacheStatus || 'unknown',
    });
    return;
  }

  if (url.pathname === '/api/wfm/items') {
    if (!takeToken(`wfm:${ip}`, 30, 1_000)) {
      sendJson(response, 429, { error: 'rate_limited' }, { 'Retry-After': '1' });
      return;
    }
    try {
      const envelope = await wfmService.getItems();
      sendMarketJson(request, response, 200, envelope, {
        'Cache-Control': envelope.meta?.stale
          ? 'no-store'
          : 'public, max-age=300, stale-while-revalidate=600',
        'X-WF-Cache': envelope.meta?.stale ? 'stale' : 'fresh',
      });
    } catch (error) {
      console.error(`[wfm] item catalog unavailable: ${error?.message || error}`);
      const retryAfter = error?.retryAfterSeconds
        ? { 'Retry-After': String(error.retryAfterSeconds) }
        : {};
      sendJson(response, 502, {
        error: 'market_unavailable',
        message: 'Could not reach the warframe.market API.',
      }, retryAfter);
    }
    return;
  }

  if (url.pathname === '/api/wfm/orders') {
    if (!takeToken(`wfm:${ip}`, 30, 1_000)) {
      sendJson(response, 429, { error: 'rate_limited' }, { 'Retry-After': '1' });
      return;
    }
    let query;
    try {
      query = parseWfmOrdersQuery(url.searchParams);
    } catch (error) {
      const invalid = error instanceof WfmError && error.code.startsWith('invalid_');
      sendJson(response, invalid ? 400 : 500, {
        error: invalid ? 'invalid_query' : 'server_error',
        message: invalid ? error.message : 'Could not parse the market request.',
      });
      return;
    }
    try {
      const envelope = await wfmService.getOrders(query);
      sendMarketJson(request, response, 200, envelope, {
        'X-WF-Cache': envelope.meta?.stale ? 'stale' : 'fresh',
      });
    } catch (error) {
      console.error(`[wfm] orders unavailable: ${error?.message || error}`);
      if (error instanceof WfmError && error.status === 400) {
        sendJson(response, 400, {
          error: 'invalid_query',
          message: error.message,
        });
        return;
      }
      if (error instanceof WfmError && error.code === 'item_not_found') {
        sendJson(response, 404, {
          error: 'item_not_found',
          message: 'warframe.market did not find this item.',
        });
        return;
      }
      const retryAfter = error?.retryAfterSeconds
        ? { 'Retry-After': String(error.retryAfterSeconds) }
        : {};
      sendJson(response, 502, {
        error: 'market_unavailable',
        message: 'Could not reach the warframe.market API.',
      }, retryAfter);
    }
    return;
  }

  if (url.pathname === '/api/worldstate') {
    const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'zh';
    const fresh = url.searchParams.get('fresh') === '1';
    const region = normalizeRegion(url.searchParams.get('region'));

    if (!takeToken(`api:${ip}`, 20, 1_000)) {
      sendJson(response, 429, { error: 'rate_limited' }, { 'Retry-After': '1' });
      return;
    }
    if (fresh && !takeToken(`fresh:${ip}`, 5, 12_000)) {
      sendJson(response, 429, { error: 'fresh_rate_limited' }, { 'Retry-After': '12' });
      return;
    }

    try {
      const envelope = await getWorldstate(lang, { fresh, region });
      sendJson(response, 200, envelope, {
        'X-WF-Cache': envelope.meta?.cacheStatus || 'unknown',
      });
    } catch (error) {
      console.error(`[worldstate] unavailable: ${error.message}`);
      const retryAfter = error.retryAfterSeconds
        ? { 'Retry-After': String(error.retryAfterSeconds) }
        : {};
      sendJson(response, 502, {
        error: 'worldstate_unavailable',
        message: 'Could not reach the public Warframe worldstate API.',
      }, retryAfter);
    }
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    sendJson(response, 404, { error: 'not_found' });
    return;
  }

  const glyphAsset = url.pathname.startsWith('/assets/glyphs/');
  if (!takeToken(
    glyphAsset ? `glyphs:${ip}` : `static:${ip}`,
    glyphAsset ? 600 : STATIC_RATE_LIMIT_CAPACITY,
    glyphAsset ? 1_000 : STATIC_RATE_LIMIT_REFILL_MS,
  )) {
    sendText(response, 429, 'Too many requests', { 'Retry-After': '1' });
    return;
  }

  await serveStatic(request, response, url);
}

const server = http.createServer((request, response) => {
  void handleRequest(request, response).catch((error) => {
    console.error(`[server] request failed: ${error?.message || error}`);
    if (response.headersSent) {
      response.destroy();
      return;
    }
    try {
      sendText(response, 500, 'Internal server error');
    } catch {
      response.destroy();
    }
  });
});

server.listen(PORT, HOST, () => {
  const displayHost = HOST === '0.0.0.0' ? '127.0.0.1' : HOST;
  console.log(`warframe-nexus running at http://${displayHost}:${PORT}`);
  console.log('Live data: official api.warframe.com/cdn/worldState.php (set HTTPS_PROXY + NODE_USE_ENV_PROXY=1 if needed)');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    weaponStoreService.dispose();
    wfmService.dispose();
    const finish = () => {
      void requestStats.close().finally(() => process.exit(0));
    };
    server.close(finish);
    setTimeout(finish, 2500).unref();
  });
}
