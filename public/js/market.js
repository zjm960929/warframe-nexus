import { withPageVersion } from './page-version.js';

export const MARKET_PLATFORMS = Object.freeze(['pc', 'ps4', 'xbox', 'switch', 'mobile']);
export const MARKET_PLAYER_STATUSES = Object.freeze(['all', 'online', 'ingame']);
export const MARKET_SETTINGS_KEY = 'wf-nexus-market-settings';
export const MARKET_CATALOG_CACHE_KEY = 'wf-nexus-market-catalog-v1';
export const MARKET_CATALOG_TTL_MS = 24 * 60 * 60_000;
export const MARKET_CATALOG_STALE_MS = 7 * 24 * 60 * 60_000;
export const MARKET_SEARCH_LIMIT = 12;
export const DEFAULT_MARKET_SETTINGS = Object.freeze({
  platform: 'pc',
  crossplay: false,
  playerStatus: 'all',
});

const MARKET_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const MARKET_SUBTYPE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const MARKET_LOCALE_CODES = Object.freeze({
  en: 'en',
  ru: 'ru',
  ko: 'ko',
  de: 'de',
  fr: 'fr',
  pt: 'pt',
  'zh-hans': 'zh-Hans',
  'zh-hant': 'zh-Hant',
  es: 'es',
  it: 'it',
  pl: 'pl',
  uk: 'uk',
  tr: 'tr',
  ja: 'ja',
});

export class MarketClientError extends Error {
  constructor(code, message, { status = 0, retryAfterSeconds = 0, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'MarketClientError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function storageOrNull(storage) {
  try {
    return storage || globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function normalizeError(error) {
  if (error instanceof MarketClientError) return error;
  return new MarketClientError('network_error', error?.message || 'Market request failed', {
    cause: error,
  });
}

function parseRetryAfterSeconds(response) {
  const value = response?.headers?.get?.('retry-after');
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : 0;
}

export function normalizeMarketSettings(value) {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const requested = typeof raw.platform === 'string' ? raw.platform.trim().toLowerCase() : 'pc';
  const platform = MARKET_PLATFORMS.includes(requested) ? requested : 'pc';
  const requestedStatus = typeof raw.playerStatus === 'string' ? raw.playerStatus.trim().toLowerCase() : '';
  return {
    platform,
    crossplay: platform === 'switch' ? false : raw.crossplay === true,
    playerStatus: MARKET_PLAYER_STATUSES.includes(requestedStatus) ? requestedStatus : 'all',
  };
}

export function loadMarketSettings({ storage } = {}) {
  const target = storageOrNull(storage);
  if (!target) return { ...DEFAULT_MARKET_SETTINGS };
  try {
    const raw = target.getItem(MARKET_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_MARKET_SETTINGS };
    return normalizeMarketSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_MARKET_SETTINGS };
  }
}

export function saveMarketSettings(settings, { storage } = {}) {
  const normalized = normalizeMarketSettings(settings);
  const target = storageOrNull(storage);
  try {
    target?.setItem(MARKET_SETTINGS_KEY, JSON.stringify(normalized));
  } catch {
    // Storage can be unavailable; the active page keeps the chosen settings.
  }
  return normalized;
}

export function normalizeMarketSearchText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function itemSearchTerms(item) {
  return [
    item.nameZh,
    item.nameEn,
  ].map(normalizeMarketSearchText).filter(Boolean);
}

/**
 * Search the cached catalog locally. Matching is exact first, then prefix,
 * then substring across Chinese and English names.
 */
export function searchMarketItems(items, query, limit = MARKET_SEARCH_LIMIT) {
  const needle = normalizeMarketSearchText(query);
  if (!needle || !Array.isArray(items)) return [];
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : MARKET_SEARCH_LIMIT;
  if (max === 0) return [];
  const matches = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const terms = itemSearchTerms(item);
    let rank;
    for (const term of terms) {
      if (term === needle) {
        rank = 0;
        break;
      }
      if (term.startsWith(needle)) {
        rank = rank === undefined ? 1 : Math.min(rank, 1);
      } else if (term.includes(needle)) {
        rank = rank === undefined ? 2 : Math.min(rank, 2);
      }
    }
    if (rank !== undefined) matches.push({ item, rank });
  }
  matches.sort((left, right) => (
    left.rank - right.rank
    || left.item.nameZh.length - right.item.nameZh.length
    || left.item.slug.localeCompare(right.item.slug)
  ));
  return matches.slice(0, max).map(({ item }) => item);
}

export function formatMarketPrice(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  if (Number.isInteger(number)) return String(number);
  return (Math.round(number * 100) / 100)
    .toFixed(2)
    .replace(/\.?0+$/, '');
}

export function formatMarketInteger(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return String(Math.trunc(number));
}

export function formatMarketLocale(value, locale = 'en') {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return '—';
  const code = MARKET_LOCALE_CODES[raw] || raw;
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) || raw;
  } catch {
    return code;
  }
}

/**
 * Buy-whisper copy always uses the English official template, regardless of
 * the interface language. Sell-whisper copy still follows the interface.
 */
export function selectMarketWhisper(order, lang = 'en') {
  if (!order || (order.type !== 'sell' && order.type !== 'buy')) return null;
  if (order.type === 'sell') return order.whisperEn || null;
  return (lang === 'zh' ? order.whisperZh : order.whisperEn) || null;
}

export function marketItemUrl(slug, lang = 'zh') {
  const language = lang === 'en' ? 'en' : 'zh-hans';
  return `https://warframe.market/${language}/items/${encodeURIComponent(slug)}`;
}

function isValidCatalogItem(item) {
  if (!item || typeof item !== 'object') return false;
  if (typeof item.slug !== 'string' || !MARKET_SLUG_PATTERN.test(item.slug)) return false;
  if (typeof item.nameEn !== 'string' || !item.nameEn.trim()) return false;
  if (typeof item.nameZh !== 'string' || !item.nameZh.trim()) return false;
  if (item.tags !== undefined && (!Array.isArray(item.tags) || item.tags.some((tag) => typeof tag !== 'string'))) {
    return false;
  }
  if (item.subtypes !== undefined && (
    !Array.isArray(item.subtypes)
    || item.subtypes.some((subtype) => typeof subtype !== 'string' || !subtype)
  )) return false;
  for (const field of ['maxRank', 'maxCharges', 'maxAmberStars', 'maxCyanStars']) {
    if (item[field] !== undefined && (!Number.isInteger(item[field]) || item[field] < 0)) return false;
  }
  if (item.bulkTradable !== undefined && typeof item.bulkTradable !== 'boolean') return false;
  return true;
}

function validCatalogItems(items) {
  return Array.isArray(items) && items.length > 0 && items.every(isValidCatalogItem);
}

function isValidCatalogPayload(payload) {
  return Boolean(payload && typeof payload === 'object' && validCatalogItems(payload.data?.items));
}

function validOrder(order, side) {
  if (!order || typeof order !== 'object' || order.type !== side) return false;
  if (!Number.isInteger(order.platinum) || order.platinum < 1) return false;
  if (!Number.isInteger(order.quantity) || order.quantity < 1) return false;
  if (!Number.isInteger(order.perTrade) || order.perTrade < 1) return false;
  if (!Number.isInteger(order.trades) || order.trades < 1) return false;
  if (typeof order.user?.ingameName !== 'string' || !order.user.ingameName.trim()) return false;
  if (typeof order.user?.status !== 'string') return false;
  return true;
}

function isValidOrdersPayload(payload, slug) {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.data?.item?.slug !== slug) return false;
  const sell = payload.data?.orders?.sell;
  const buy = payload.data?.orders?.buy;
  return Array.isArray(sell)
    && Array.isArray(buy)
    && sell.every((order) => validOrder(order, 'sell'))
    && buy.every((order) => validOrder(order, 'buy'));
}

export function resolveMarketApiBase(doc = globalThis.document, locationImpl = globalThis.location) {
  const configured = doc?.querySelector?.('meta[name="wf-nexus-api"]')?.content?.trim();
  if (configured) {
    const base = new URL(configured, doc.baseURI);
    if (!/^https?:$/i.test(base.protocol)) {
      throw new MarketClientError('market_api_unavailable', 'Market API must use HTTP or HTTPS');
    }
    return base.href.endsWith('/') ? base.href : `${base.href}/`;
  }
  if (/^https?:$/i.test(locationImpl?.protocol || '')) {
    const base = new URL('./', doc?.baseURI || locationImpl.href);
    return base.href.endsWith('/') ? base.href : `${base.href}/`;
  }
  throw new MarketClientError('market_api_unavailable', 'Market API is unavailable in standalone mode');
}

function marketApiUrl(path, {
  apiBase,
  doc = globalThis.document,
  searchParams,
} = {}) {
  const base = apiBase || resolveMarketApiBase(doc);
  const url = new URL(`api/wfm/${path}`, base);
  for (const [name, value] of Object.entries(searchParams || {})) {
    if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
  }
  return withPageVersion(url, doc);
}

function desktopMarketMethod(name) {
  const desktop = globalThis.wfNexusDesktop;
  if (desktop && typeof desktop[name] === 'function') return desktop;
  if (desktop?.isDesktop) {
    throw new MarketClientError(
      'desktop_update_required',
      'The installed desktop app does not include the Market bridge yet',
    );
  }
  return null;
}

async function requestJson(url, { fetchImpl, timeoutMs }) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new MarketClientError('request_timeout', `Market API timed out after ${timeoutMs}ms`, {
        cause: error,
      });
    }
    throw new MarketClientError('network_error', `Market API request failed: ${error?.message || error}`, {
      cause: error,
    });
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const code = typeof payload?.error === 'string'
      ? payload.error
      : response.status === 429 ? 'rate_limited' : 'request_failed';
    throw new MarketClientError(code, payload?.message || `Market API returned HTTP ${response.status}`, {
      status: response.status,
      retryAfterSeconds: parseRetryAfterSeconds(response),
    });
  }
  if (!payload || typeof payload !== 'object') {
    throw new MarketClientError('invalid_response', 'Market API returned an invalid response', {
      status: response.status,
    });
  }
  return payload;
}

export function readCachedMarketCatalog({
  now = Date.now(),
  maxAgeMs = MARKET_CATALOG_TTL_MS,
  storage,
} = {}) {
  const target = storageOrNull(storage);
  if (!target) return null;
  let record;
  try {
    const raw = target.getItem(MARKET_CATALOG_CACHE_KEY);
    if (!raw) return null;
    record = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!record || typeof record !== 'object') return null;
  const fetchedAt = Number(record.fetchedAt);
  if (!Number.isFinite(fetchedAt)) return null;
  if (Math.max(0, now - fetchedAt) > maxAgeMs) return null;
  if (!validCatalogItems(record.items)) return null;
  const meta = record.meta && typeof record.meta === 'object' ? record.meta : {};
  if (meta.stale) return null;
  return {
    data: { items: record.items },
    meta: {
      ...meta,
      catalogVersion: typeof record.version === 'string' ? record.version : (meta.catalogVersion || ''),
      fetchedAt: meta.fetchedAt || new Date(fetchedAt).toISOString(),
      fetchedAtMs: fetchedAt,
      stale: false,
      cacheStatus: 'local-cache',
    },
  };
}

function writeCachedMarketCatalog(payload, {
  now = Date.now(),
  storage,
} = {}) {
  const target = storageOrNull(storage);
  if (!target || !isValidCatalogPayload(payload) || payload.meta?.stale) return;
  const meta = payload.meta && typeof payload.meta === 'object' ? payload.meta : {};
  try {
    target.setItem(MARKET_CATALOG_CACHE_KEY, JSON.stringify({
      version: typeof meta.catalogVersion === 'string' ? meta.catalogVersion : '',
      fetchedAt: now,
      meta: { ...meta, cacheStatus: undefined },
      items: payload.data.items,
    }));
  } catch {
    // localStorage can be full or disabled; the in-memory response still works.
  }
}

export async function fetchMarketCatalog({
  fetchImpl = globalThis.fetch,
  timeoutMs = 25_000,
  force = false,
  now = Date.now(),
  storage,
  apiBase,
  doc = globalThis.document,
} = {}) {
  if (!force) {
    const fresh = readCachedMarketCatalog({ now, maxAgeMs: MARKET_CATALOG_TTL_MS, storage });
    if (fresh) return fresh;
  }

  try {
    let payload;
    const desktop = desktopMarketMethod('fetchMarketItems');
    if (desktop) {
      payload = await desktop.fetchMarketItems();
    } else {
      if (typeof fetchImpl !== 'function') {
        throw new MarketClientError('network_error', 'Market API is unavailable');
      }
      payload = await requestJson(
        marketApiUrl('items', { apiBase, doc }),
        { fetchImpl, timeoutMs },
      );
    }
    if (!isValidCatalogPayload(payload)) {
      throw new MarketClientError('invalid_response', 'Market API returned an invalid item catalog');
    }
    if (!payload.meta || typeof payload.meta !== 'object') payload.meta = {};
    writeCachedMarketCatalog(payload, { now, storage });
    return payload;
  } catch (error) {
    const failure = normalizeError(error);
    const stale = readCachedMarketCatalog({
      now,
      maxAgeMs: MARKET_CATALOG_STALE_MS,
      storage,
    });
    if (stale) {
      return {
        ...stale,
        meta: {
          ...stale.meta,
          stale: true,
          cacheStatus: 'local-stale',
          error: failure.code,
        },
      };
    }
    throw failure;
  }
}

function normalizeOrderRequest({
  slug,
  platform = 'pc',
  crossplay = false,
  playerStatus = 'all',
  rank,
  subtype,
} = {}) {
  const normalizedSlug = String(slug ?? '').trim();
  if (!MARKET_SLUG_PATTERN.test(normalizedSlug)) {
    throw new MarketClientError('invalid_slug', 'A valid item slug is required');
  }
  const normalizedPlatform = String(platform || '').trim().toLowerCase();
  if (!MARKET_PLATFORMS.includes(normalizedPlatform)) {
    throw new MarketClientError('invalid_platform', 'Unsupported platform');
  }
  const normalizedRank = rank === undefined || rank === null || rank === ''
    ? undefined
    : Number(rank);
  if (normalizedRank !== undefined && (!Number.isInteger(normalizedRank) || normalizedRank < 0)) {
    throw new MarketClientError('invalid_rank', 'Rank must be a non-negative integer');
  }
  const normalizedSubtype = subtype === undefined || subtype === null || subtype === ''
    ? undefined
    : String(subtype).trim().toLowerCase();
  if (normalizedSubtype !== undefined && !MARKET_SUBTYPE_PATTERN.test(normalizedSubtype)) {
    throw new MarketClientError('invalid_subtype', 'Unsupported subtype');
  }
  const normalizedStatus = String(playerStatus ?? 'all').trim().toLowerCase();
  if (!MARKET_PLAYER_STATUSES.includes(normalizedStatus)) {
    throw new MarketClientError('invalid_player_status', 'Unsupported player status');
  }
  const normalizedCrossplay = crossplay === true || crossplay === 1
    || crossplay === '1' || crossplay === 'true';
  return {
    slug: normalizedSlug,
    platform: normalizedPlatform,
    crossplay: normalizedPlatform === 'switch' ? false : normalizedCrossplay,
    playerStatus: normalizedStatus,
    ...(normalizedRank !== undefined ? { rank: normalizedRank } : {}),
    ...(normalizedSubtype !== undefined ? { subtype: normalizedSubtype } : {}),
  };
}

export async function fetchMarketOrders({
  fetchImpl = globalThis.fetch,
  timeoutMs = 25_000,
  apiBase,
  doc = globalThis.document,
  ...options
} = {}) {
  const request = normalizeOrderRequest(options);
  let payload;
  const desktop = desktopMarketMethod('fetchMarketOrders');
  if (desktop) {
    payload = await desktop.fetchMarketOrders(request);
  } else {
    if (typeof fetchImpl !== 'function') {
      throw new MarketClientError('network_error', 'Market API is unavailable');
    }
    payload = await requestJson(
      marketApiUrl('orders', {
        apiBase,
        doc,
        searchParams: {
          slug: request.slug,
          platform: request.platform,
          crossplay: request.crossplay ? '1' : '0',
          status: request.playerStatus,
          rank: request.rank,
          subtype: request.subtype,
        },
      }),
      { fetchImpl, timeoutMs },
    );
  }
  if (!isValidOrdersPayload(payload, request.slug)) {
    throw new MarketClientError('invalid_response', 'Market API returned an invalid order list');
  }
  return payload;
}
