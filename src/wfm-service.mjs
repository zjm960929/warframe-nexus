import { readResponseTextLimited } from './response-limit.mjs';
import { buildWhispers, WHISPER_APP_NAME } from '../public/js/wfm-whisper.js';

export const WFM_API_BASE = 'https://api.warframe.market/v2';
export const WFM_PLATFORMS = Object.freeze(['pc', 'ps4', 'xbox', 'switch', 'mobile']);
export const WFM_VERSIONS_TTL_MS = 45 * 60_000;
export const WFM_VERSIONS_STALE_MS = 6 * 60 * 60_000;
export const WFM_ITEMS_STALE_MS = 7 * 24 * 60 * 60_000;
export const WFM_ORDERS_TTL_MS = 45_000;
export const WFM_ORDERS_STALE_MS = 5 * 60_000;
export const WFM_MAX_ORDERS_PER_SIDE = 50;
const WFM_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const WFM_SUBTYPE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const WFM_ORDER_STATUSES = new Set(['ingame', 'online', 'offline']);
const WFM_PLAYER_STATUSES = new Set(['all', 'online', 'ingame']);
const WFM_STATUS_ORDER = Object.freeze({ ingame: 0, online: 1, offline: 2 });

export class WfmError extends Error {
  constructor(code, message, {
    status = 502,
    upstreamStatus = 0,
    retryAfterSeconds = 0,
    cause,
  } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'WfmError';
    this.code = code;
    this.status = status;
    this.upstreamStatus = upstreamStatus;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

class UpstreamFailure extends Error {
  constructor(message, {
    retryable = false,
    upstreamStatus = 0,
    retryAfterSeconds = 0,
    cause,
  } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'UpstreamFailure';
    this.retryable = retryable;
    this.upstreamStatus = upstreamStatus;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Strict, shared outbound limiter. warframe.market allows at most three
 * requests per second for the whole application. A capacity of three with a
 * 2.5/s refill leaves headroom while still allowing a small initial burst.
 */
export class TokenBucket {
  constructor({
    capacity = 3,
    refillPerSecond = 2.5,
    now = () => Date.now(),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {}) {
    if (!Number.isFinite(capacity) || capacity < 1) throw new RangeError('Token bucket capacity must be at least 1');
    if (!Number.isFinite(refillPerSecond) || refillPerSecond <= 0) {
      throw new RangeError('Token refill rate must be positive');
    }
    this.capacity = capacity;
    this.refillPerSecond = refillPerSecond;
    this.now = now;
    this.sleep = sleep;
    this.tokens = capacity;
    this.updatedAt = this.now();
  }

  async acquire() {
    for (;;) {
      const now = this.now();
      const elapsed = Math.max(0, now - this.updatedAt);
      this.tokens = Math.min(
        this.capacity,
        this.tokens + (elapsed / 1000) * this.refillPerSecond,
      );
      this.updatedAt = now;
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      const waitMs = Math.max(25, Math.ceil(((1 - this.tokens) / this.refillPerSecond) * 1000));
      await this.sleep(waitMs);
    }
  }
}

function toFiniteInteger(value, { minimum = 0 } = {}) {
  return Number.isInteger(value) && value >= minimum ? value : null;
}

function toRetryAfterSeconds(value) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : 0;
}

function normalizeBooleanFlag(value, fallback, code) {
  if (value === undefined || value === null) return fallback;
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  throw new WfmError(code, 'Boolean query parameter must be 0 or 1', { status: 400 });
}

function normalizePlatform(value) {
  const platform = value === undefined || value === null ? 'pc' : String(value).trim().toLowerCase();
  if (!WFM_PLATFORMS.includes(platform)) {
    throw new WfmError('invalid_platform', 'Unsupported warframe.market platform', { status: 400 });
  }
  return platform;
}

function normalizeSlug(value) {
  const slug = String(value ?? '').trim();
  if (!WFM_SLUG_PATTERN.test(slug)) {
    throw new WfmError('invalid_slug', 'A valid warframe.market item slug is required', { status: 400 });
  }
  return slug;
}

function normalizeRank(value) {
  if (value === undefined || value === null) return undefined;
  if (value === '') {
    throw new WfmError('invalid_rank', 'Rank must be a non-negative integer', { status: 400 });
  }
  const rank = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(rank) || rank < 0 || rank > 999) {
    throw new WfmError('invalid_rank', 'Rank must be a non-negative integer', { status: 400 });
  }
  return rank;
}

function normalizeSubtype(value) {
  if (value === undefined || value === null) return undefined;
  const subtype = String(value).trim().toLowerCase();
  if (!WFM_SUBTYPE_PATTERN.test(subtype)) {
    throw new WfmError('invalid_subtype', 'Subtype contains unsupported characters', { status: 400 });
  }
  return subtype;
}

function normalizeLimit(value) {
  if (value === undefined || value === null) return WFM_MAX_ORDERS_PER_SIDE;
  const limit = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > WFM_MAX_ORDERS_PER_SIDE) {
    throw new WfmError(
      'invalid_limit',
      `Limit must be an integer from 1 to ${WFM_MAX_ORDERS_PER_SIDE}`,
      { status: 400 },
    );
  }
  return limit;
}

function normalizePlayerStatus(value) {
  if (value === undefined || value === null) return 'all';
  const status = String(value).trim().toLowerCase();
  if (WFM_PLAYER_STATUSES.has(status)) return status;
  throw new WfmError(
    'invalid_status',
    'Player status must be all, online, or ingame',
    { status: 400 },
  );
}

function normalizeOrderOptions(options = {}) {
  const platform = normalizePlatform(options.platform);
  return {
    slug: normalizeSlug(options.slug),
    platform,
    crossplay: platform === 'switch'
      ? false
      : normalizeBooleanFlag(options.crossplay, false, 'invalid_crossplay'),
    rank: normalizeRank(options.rank),
    subtype: normalizeSubtype(options.subtype),
    playerStatus: normalizePlayerStatus(options.playerStatus),
    limit: normalizeLimit(options.limit),
  };
}

/**
 * Parse the public BFF query string. The browser sends only an item slug and
 * filters; the free-text search query never leaves the client.
 */
export function parseWfmOrdersQuery(searchParams) {
  const get = (name) => searchParams?.get?.(name) ?? null;
  const rankRaw = get('rank');
  const subtypeRaw = get('subtype');
  const limitRaw = get('limit');
  const statusRaw = get('status');
  const offlineRaw = get('offline');
  const rank = rankRaw === null ? undefined : normalizeRank(rankRaw);
  const subtype = subtypeRaw === null ? undefined : normalizeSubtype(subtypeRaw);
  let playerStatus = 'all';
  if (statusRaw !== null) {
    playerStatus = normalizePlayerStatus(statusRaw);
  } else if (offlineRaw !== null) {
    // Compatibility for clients built before the player-status filter.
    playerStatus = normalizeBooleanFlag(offlineRaw, false, 'invalid_offline')
      ? 'all'
      : 'online';
  }
  let limit = WFM_MAX_ORDERS_PER_SIDE;
  if (limitRaw !== null) {
    if (!/^[1-9]\d?$/.test(limitRaw)) {
      throw new WfmError(
        'invalid_limit',
        `Limit must be an integer from 1 to ${WFM_MAX_ORDERS_PER_SIDE}`,
        { status: 400 },
      );
    }
    limit = normalizeLimit(Number(limitRaw));
  }
  return normalizeOrderOptions({
    slug: get('slug'),
    platform: get('platform'),
    crossplay: normalizeBooleanFlag(get('crossplay'), false, 'invalid_crossplay'),
    rank,
    subtype,
    playerStatus,
    limit,
  });
}

/** Normalize one raw Order and drop entries that cannot be represented safely. */
export function normalizeWfmOrder(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.type !== 'sell' && raw.type !== 'buy') return null;
  if (raw.visible === false) return null;
  const platinum = toFiniteInteger(raw.platinum, { minimum: 1 });
  const quantity = toFiniteInteger(raw.quantity, { minimum: 1 });
  const perTrade = raw.perTrade ?? 1;
  if (platinum === null || quantity === null) return null;
  if (!Number.isInteger(perTrade) || perTrade < 1 || quantity < perTrade) return null;

  if (raw.subtype !== undefined && raw.subtype !== null
    && (typeof raw.subtype !== 'string' || !raw.subtype)) return null;

  const optionalFields = ['rank', 'cyanStars', 'amberStars'];
  for (const field of optionalFields) {
    const value = raw[field];
    if (value !== undefined && value !== null && !Number.isInteger(value)) return null;
    if (value !== undefined && value !== null && value < 0) return null;
  }

  const user = raw.user;
  if (!user || typeof user !== 'object') return null;
  const ingameName = typeof user.ingameName === 'string' ? user.ingameName : '';
  if (!ingameName.trim()) return null;
  if (!WFM_ORDER_STATUSES.has(user.status)) return null;

  const trades = Math.floor(quantity / perTrade);
  const lastSeenMs = typeof user.lastSeen === 'string' ? Date.parse(user.lastSeen) : Number.NaN;
  const validLastSeen = Number.isFinite(lastSeenMs) && typeof user.lastSeen === 'string';
  const normalized = {
    id: typeof raw.id === 'string' ? raw.id : '',
    type: raw.type,
    platinum,
    quantity,
    perTrade,
    unitPrice: platinum / perTrade,
    trades,
    totalValue: platinum * trades,
    contactable: user.status === 'online' || user.status === 'ingame',
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
    user: {
      ingameName,
      reputation: Number.isInteger(user.reputation) ? user.reputation : 0,
      locale: typeof user.locale === 'string' ? user.locale : '',
      status: user.status,
      ...(validLastSeen ? { lastSeen: user.lastSeen } : {}),
    },
  };
  if (raw.rank !== undefined && raw.rank !== null) normalized.rank = raw.rank;
  if (raw.subtype) normalized.subtype = raw.subtype;
  if (raw.cyanStars !== undefined && raw.cyanStars !== null) normalized.cyanStars = raw.cyanStars;
  if (raw.amberStars !== undefined && raw.amberStars !== null) normalized.amberStars = raw.amberStars;
  return normalized;
}

function orderMatchesPlayerStatus(order, playerStatus) {
  if (playerStatus === 'all') return true;
  if (playerStatus === 'online') return order.contactable;
  return order.user.status === playerStatus;
}

/**
 * Player status comes first (in game, online, offline), then unit price:
 * ascending for sell offers and descending for buy offers.
 */
export function sortWfmOrders(orders, side) {
  const direction = side === 'sell' ? 1 : -1;
  return [...orders]
    .filter((order) => order.type === side)
    .sort((left, right) => {
      const status = (WFM_STATUS_ORDER[left.user.status] ?? 3)
        - (WFM_STATUS_ORDER[right.user.status] ?? 3);
      if (status !== 0) return status;
      const price = direction * (left.unitPrice - right.unitPrice);
      if (price !== 0) return price;
      const contactable = Number(right.contactable) - Number(left.contactable);
      if (contactable !== 0) return contactable;
      const reputation = right.user.reputation - left.user.reputation;
      if (reputation !== 0) return reputation;
      const leftSeen = left.user.lastSeen ? Date.parse(left.user.lastSeen) : 0;
      const rightSeen = right.user.lastSeen ? Date.parse(right.user.lastSeen) : 0;
      if (leftSeen !== rightSeen) return (Number.isFinite(rightSeen) ? rightSeen : 0) - (Number.isFinite(leftSeen) ? leftSeen : 0);
      if (left.id < right.id) return -1;
      if (left.id > right.id) return 1;
      return 0;
    });
}

function normalizeCatalogItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const slug = typeof raw.slug === 'string' ? raw.slug.trim() : '';
  if (!WFM_SLUG_PATTERN.test(slug)) return null;
  const nameEn = typeof raw.i18n?.en?.name === 'string' ? raw.i18n.en.name.trim() : '';
  const nameZh = typeof raw.i18n?.['zh-hans']?.name === 'string' ? raw.i18n['zh-hans'].name.trim() : '';
  if (!nameEn || !nameZh) return null;

  const item = {
    slug,
    nameEn,
    nameZh,
    tags: Array.isArray(raw.tags)
      ? [...new Set(raw.tags.filter((tag) => typeof tag === 'string' && tag.trim()).map((tag) => tag.trim()))]
      : [],
  };
  const maxRank = toFiniteInteger(raw.maxRank, { minimum: 0 });
  if (maxRank !== null) item.maxRank = maxRank;
  const subtypes = Array.isArray(raw.subtypes)
    ? raw.subtypes.filter((subtype) => typeof subtype === 'string' && subtype.trim()).map((subtype) => subtype.trim())
    : [];
  if (subtypes.length) item.subtypes = [...new Set(subtypes)];
  if (raw.bulkTradable === true) item.bulkTradable = true;
  for (const field of ['maxCharges', 'maxAmberStars', 'maxCyanStars']) {
    const value = toFiniteInteger(raw[field], { minimum: 0 });
    if (value !== null) item[field] = value;
  }
  return item;
}

function normalizeCatalogItems(data) {
  if (!Array.isArray(data)) {
    throw new WfmError('invalid_upstream_response', 'warframe.market returned an invalid item list');
  }
  const items = [];
  for (const raw of data) {
    const item = normalizeCatalogItem(raw);
    if (item) items.push(item);
  }
  if (!items.length) {
    throw new WfmError('invalid_upstream_response', 'warframe.market returned an empty item list');
  }
  return items;
}

function validateVersionsData(data) {
  if (!data || typeof data !== 'object'
    || !data.collections || typeof data.collections.items !== 'string'
    || !data.collections.items) {
    throw new WfmError('invalid_upstream_response', 'warframe.market returned invalid collection versions');
  }
  return data;
}

function errorToWfm(error) {
  if (error instanceof WfmError) return error;
  if (error instanceof UpstreamFailure) {
    return new WfmError('upstream_unavailable', error.message, {
      status: 502,
      upstreamStatus: error.upstreamStatus,
      retryAfterSeconds: error.retryAfterSeconds,
      cause: error,
    });
  }
  return new WfmError('upstream_unavailable', error?.message || 'warframe.market request failed', {
    status: 502,
    cause: error,
  });
}

function isAbortError(error) {
  return error?.name === 'TimeoutError' || error?.name === 'AbortError';
}

export class WfmService {
  constructor({
    fetchImpl = globalThis.fetch,
    apiBase = process.env.WF_WFM_API_BASE || WFM_API_BASE,
    appName = 'WarframeNexus',
    version = process.env.npm_package_version || '0.0.0',
    homepage = 'https://github.com/zjm960929/warframe-nexus',
    contact = 'zjm960929@outlook.com',
    whisperAppName = WHISPER_APP_NAME,
    userAgent,
    now = () => Date.now(),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    random = Math.random,
    timeoutMs = 8_000,
    maxAttempts = 2,
    maxRetryDelayMs = 2_000,
    maxResponseBytes = 16 * 1024 * 1024,
    versionsTtlMs = WFM_VERSIONS_TTL_MS,
    versionsStaleMs = WFM_VERSIONS_STALE_MS,
    itemsStaleMs = WFM_ITEMS_STALE_MS,
    ordersTtlMs = WFM_ORDERS_TTL_MS,
    ordersStaleMs = WFM_ORDERS_STALE_MS,
    maxOrderCacheEntries = 120,
    tokenBucket,
  } = {}) {
    if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required');
    const base = new URL(apiBase);
    if (base.protocol !== 'https:' && base.protocol !== 'http:') {
      throw new TypeError('WFM API base must use HTTP or HTTPS');
    }
    base.search = '';
    base.hash = '';
    if (!base.pathname.endsWith('/')) base.pathname += '/';

    this.fetchImpl = fetchImpl;
    this.apiBase = base.href;
    this.version = String(version || '0.0.0');
    this.whisperAppName = whisperAppName;
    this.userAgent = userAgent
      || `${appName}/${this.version} (+${homepage}; ${contact})`;
    this.now = now;
    this.sleep = sleep;
    this.random = random;
    this.timeoutMs = timeoutMs;
    this.maxAttempts = Math.max(1, maxAttempts);
    this.maxRetryDelayMs = Math.max(0, maxRetryDelayMs);
    this.maxResponseBytes = maxResponseBytes;
    this.versionsTtlMs = versionsTtlMs;
    this.versionsStaleMs = versionsStaleMs;
    this.itemsStaleMs = itemsStaleMs;
    this.ordersTtlMs = ordersTtlMs;
    this.ordersStaleMs = ordersStaleMs;
    this.maxOrderCacheEntries = Math.max(1, maxOrderCacheEntries);
    this.tokenBucket = tokenBucket || new TokenBucket({ now, sleep });
    this.cache = new Map();
    this.pending = new Map();
    this.catalog = null;
  }

  async _upstreamGet(path, headers = {}) {
    const url = new URL(path.replace(/^\/+/, ''), this.apiBase).href;
    let lastFailure = null;
    for (let attempt = 0; attempt < this.maxAttempts; attempt += 1) {
      await this.tokenBucket.acquire();
      try {
        let response;
        try {
          response = await this.fetchImpl(url, {
            headers: {
              Accept: 'application/json',
              'User-Agent': this.userAgent,
              ...headers,
            },
            signal: AbortSignal.timeout(this.timeoutMs),
            cache: 'no-store',
          });
        } catch (error) {
          if (isAbortError(error)) {
            throw new UpstreamFailure(`warframe.market timed out after ${this.timeoutMs}ms`, {
              retryable: true,
              cause: error,
            });
          }
          throw new UpstreamFailure(`warframe.market request failed: ${error?.message || error}`, {
            retryable: true,
            cause: error,
          });
        }

        if (response.status === 429 || response.status >= 500) {
          throw new UpstreamFailure(`warframe.market temporary HTTP ${response.status}`, {
            retryable: true,
            upstreamStatus: response.status,
            retryAfterSeconds: toRetryAfterSeconds(response.headers.get('retry-after')),
          });
        }
        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          throw new UpstreamFailure('warframe.market returned a non-JSON response', {
            upstreamStatus: response.status,
          });
        }
        let text;
        try {
          text = await readResponseTextLimited(
            response,
            this.maxResponseBytes,
            'warframe.market response is unexpectedly large',
          );
        } catch (error) {
          throw new UpstreamFailure(error?.message || 'warframe.market response could not be read', {
            upstreamStatus: response.status,
            cause: error,
          });
        }
        let body;
        try {
          body = JSON.parse(text);
        } catch {
          throw new UpstreamFailure('warframe.market returned invalid JSON', {
            upstreamStatus: response.status,
          });
        }
        if (!response.ok || body?.error) {
          throw new UpstreamFailure(`warframe.market returned HTTP ${response.status}`, {
            upstreamStatus: response.status,
          });
        }
        if (!body || typeof body !== 'object' || !Object.hasOwn(body, 'data')) {
          throw new UpstreamFailure('warframe.market response envelope is invalid', {
            upstreamStatus: response.status,
          });
        }
        return {
          data: body.data,
          apiVersion: typeof body.apiVersion === 'string' && body.apiVersion
            ? body.apiVersion
            : 'unknown',
        };
      } catch (error) {
        const failure = error instanceof UpstreamFailure
          ? error
          : new UpstreamFailure(error?.message || String(error), { cause: error });
        lastFailure = failure;
        if (!failure.retryable || attempt === this.maxAttempts - 1) break;
        const delay = failure.retryAfterSeconds > 0
          ? failure.retryAfterSeconds * 1000
          : 350 * (2 ** attempt) + this.random() * 200;
        if (delay > this.maxRetryDelayMs) break;
        await this.sleep(delay);
      }
    }
    throw errorToWfm(lastFailure || new UpstreamFailure('warframe.market request failed'));
  }

  _setCache(key, entry) {
    this.cache.delete(key);
    this.cache.set(key, entry);
    if (!key.startsWith('orders:')) return;
    const orderKeys = [...this.cache.keys()].filter((cacheKey) => cacheKey.startsWith('orders:'));
    while (orderKeys.length > this.maxOrderCacheEntries) {
      this.cache.delete(orderKeys.shift());
    }
  }

  _touchCache(key) {
    const entry = this.cache.get(key);
    if (!entry) return;
    this.cache.delete(key);
    this.cache.set(key, entry);
  }

  async _getCached(key, ttlMs, staleMs, loader) {
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.fetchedAt < ttlMs) {
      if (key.startsWith('orders:')) this._touchCache(key);
      return { entry: hit, stale: false };
    }
    const running = this.pending.get(key);
    if (running) return running;

    const job = (async () => {
      try {
        const fresh = await loader();
        const entry = {
          data: fresh.data,
          apiVersion: fresh.apiVersion || 'unknown',
          fetchedAt: this.now(),
        };
        this._setCache(key, entry);
        return { entry, stale: false };
      } catch (error) {
        const fallback = this.cache.get(key);
        if (fallback && this.now() - fallback.fetchedAt < staleMs) {
          this._touchCache(key);
          return {
            entry: fallback,
            stale: true,
            error: errorToWfm(error),
          };
        }
        throw error;
      } finally {
        this.pending.delete(key);
      }
    })();
    this.pending.set(key, job);
    return job;
  }

  async _getVersions() {
    return this._getCached(
      'versions',
      this.versionsTtlMs,
      this.versionsStaleMs,
      async () => {
        const raw = await this._upstreamGet('versions');
        validateVersionsData(raw.data);
        return raw;
      },
    );
  }

  async _ensureCatalog() {
    let versionsInfo;
    try {
      versionsInfo = await this._getVersions();
    } catch (error) {
      if (this.catalog && this.now() - this.catalog.fetchedAt < this.itemsStaleMs) {
        return {
          catalog: this.catalog,
          stale: true,
          error: errorToWfm(error),
          versionsFetchedAt: this.catalog.versionsFetchedAt ?? null,
        };
      }
      throw error;
    }

    const hash = versionsInfo.entry.data.collections.items;
    if (this.catalog && this.catalog.version === hash) {
      return {
        catalog: this.catalog,
        stale: versionsInfo.stale,
        error: versionsInfo.error || null,
        versionsFetchedAt: versionsInfo.entry.fetchedAt,
      };
    }

    const pendingKey = 'catalog';
    let job = this.pending.get(pendingKey);
    if (!job) {
      job = (async () => {
        try {
          const raw = await this._upstreamGet('items', { Language: 'zh-hans' });
          const items = normalizeCatalogItems(raw.data);
          const catalog = {
            items,
            bySlug: new Map(items.map((item) => [item.slug, item])),
            version: hash,
            apiVersion: raw.apiVersion,
            fetchedAt: this.now(),
            versionsFetchedAt: versionsInfo.entry.fetchedAt,
          };
          this.catalog = catalog;
          return { catalog, stale: false, error: null };
        } catch (error) {
          if (this.catalog && this.now() - this.catalog.fetchedAt < this.itemsStaleMs) {
            return {
              catalog: this.catalog,
              stale: true,
              error: errorToWfm(error),
            };
          }
          throw error;
        } finally {
          this.pending.delete(pendingKey);
        }
      })();
      this.pending.set(pendingKey, job);
    }

    const result = await job;
    return {
      catalog: result.catalog,
      stale: Boolean(result.stale || versionsInfo.stale),
      error: result.error || versionsInfo.error || null,
      versionsFetchedAt: result.catalog.versionsFetchedAt ?? versionsInfo.entry.fetchedAt,
    };
  }

  _catalogMeta(info) {
    const catalog = info.catalog;
    return {
      source: 'warframe.market',
      integration: 'unofficial',
      apiVersion: catalog.apiVersion,
      catalogVersion: catalog.version,
      fetchedAt: new Date(catalog.fetchedAt).toISOString(),
      fetchedAtMs: catalog.fetchedAt,
      versionsFetchedAt: info.versionsFetchedAt
        ? new Date(info.versionsFetchedAt).toISOString()
        : null,
      stale: Boolean(info.stale),
      count: catalog.items.length,
      ...(info.error ? { staleReason: info.error.code || 'upstream_unavailable' } : {}),
    };
  }

  async getItems() {
    const info = await this._ensureCatalog();
    return {
      data: { items: info.catalog.items },
      meta: this._catalogMeta(info),
    };
  }

  async _getRawOrders(slug, platform, crossplay) {
    const key = `orders:${slug}:${platform}:${crossplay ? '1' : '0'}`;
    return this._getCached(
      key,
      this.ordersTtlMs,
      this.ordersStaleMs,
      async () => {
        const raw = await this._upstreamGet(`orders/item/${encodeURIComponent(slug)}`, {
          Platform: platform,
          Crossplay: crossplay ? 'true' : 'false',
        });
        if (!Array.isArray(raw.data)) {
          throw new WfmError('invalid_upstream_response', 'warframe.market returned an invalid order list');
        }
        return {
          data: raw.data.map(normalizeWfmOrder).filter(Boolean),
          apiVersion: raw.apiVersion,
        };
      },
    );
  }

  _decorateOrder(order, item) {
    const whispers = buildWhispers({
      itemNameZh: item.nameZh,
      itemNameEn: item.nameEn,
      order,
      appName: this.whisperAppName,
    });
    return {
      ...order,
      whisperEn: whispers.en,
      whisperZh: whispers.zhHans,
    };
  }

  async getOrders(options = {}) {
    const { slug, platform, crossplay, rank, subtype, playerStatus, limit } = normalizeOrderOptions(options);
    const catalogInfo = await this._ensureCatalog();
    const item = catalogInfo.catalog.bySlug.get(slug);
    if (!item) {
      throw new WfmError('item_not_found', 'The selected item is not present in the warframe.market catalog', {
        status: 404,
      });
    }
    if (rank !== undefined && (item.maxRank === undefined || rank > item.maxRank)) {
      throw new WfmError('invalid_rank', 'The selected rank is not available for this item', { status: 400 });
    }
    if (subtype !== undefined && (!Array.isArray(item.subtypes) || !item.subtypes.includes(subtype))) {
      throw new WfmError('invalid_subtype', 'The selected subtype is not available for this item', { status: 400 });
    }

    let ordersInfo;
    try {
      ordersInfo = await this._getRawOrders(slug, platform, crossplay);
    } catch (error) {
      if (error instanceof WfmError && error.upstreamStatus === 404) {
        throw new WfmError('item_not_found', 'warframe.market did not find orders for this item', {
          status: 404,
          upstreamStatus: 404,
          cause: error,
        });
      }
      throw error;
    }

    const filtered = ordersInfo.entry.data.filter((order) => (
      orderMatchesPlayerStatus(order, playerStatus)
      && (rank === undefined || order.rank === rank)
      && (subtype === undefined || order.subtype === subtype)
    ));
    const sellAll = sortWfmOrders(filtered, 'sell');
    const buyAll = sortWfmOrders(filtered, 'buy');
    const decorate = (order) => this._decorateOrder(order, item);
    const stale = Boolean(ordersInfo.stale || catalogInfo.stale);
    const staleError = ordersInfo.error || catalogInfo.error || null;

    return {
      data: {
        item,
        orders: {
          sell: sellAll.slice(0, limit).map(decorate),
          buy: buyAll.slice(0, limit).map(decorate),
        },
        counts: {
          sell: sellAll.length,
          buy: buyAll.length,
        },
      },
      meta: {
        source: 'warframe.market',
        integration: 'unofficial',
        apiVersion: ordersInfo.entry.apiVersion,
        fetchedAt: new Date(ordersInfo.entry.fetchedAt).toISOString(),
        fetchedAtMs: ordersInfo.entry.fetchedAt,
        stale,
        ...(stale && staleError ? { staleReason: staleError.code || 'upstream_unavailable' } : {}),
        platform,
        crossplay,
        rank: rank ?? null,
        subtype: subtype ?? null,
        playerStatus,
        limit,
      },
    };
  }

  dispose() {}
}
