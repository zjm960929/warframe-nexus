import { readResponseTextLimited } from '../src/response-limit.mjs';

export const DEFAULT_MARKET_RENDER_API_BASE = 'https://warframe-nexus-zjm.onrender.com';
export const DEFAULT_MARKET_RENDER_TIMEOUT_MS = 25_000;
export const MAX_MARKET_RESPONSE_BYTES = 16 * 1024 * 1024;

const PLATFORMS = new Set(['pc', 'ps4', 'xbox', 'switch', 'mobile']);
const PLAYER_STATUSES = new Set(['all', 'online', 'ingame']);
const SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const SUBTYPE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

function envPositiveInt(name, fallback) {
  const value = Number.parseInt(process.env[name] || '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function errorMessage(error) {
  return error?.message || String(error);
}

function normalizeOrderOptions(options = {}) {
  const slug = String(options.slug || '').trim();
  if (!SLUG_PATTERN.test(slug)) throw new Error('A valid item slug is required');
  const platform = String(options.platform || 'pc').trim().toLowerCase();
  if (!PLATFORMS.has(platform)) throw new Error('Unsupported Market platform');
  const playerStatus = options.playerStatus === undefined || options.playerStatus === null
    ? 'all'
    : String(options.playerStatus).trim().toLowerCase();
  if (!PLAYER_STATUSES.has(playerStatus)) throw new Error('Unsupported Market player status');
  const query = {
    slug,
    platform,
    crossplay: platform === 'switch' ? '0' : options.crossplay === true ? '1' : '0',
    status: playerStatus,
  };
  if (options.rank !== undefined && options.rank !== null && options.rank !== '') {
    const rank = Number(options.rank);
    if (!Number.isInteger(rank) || rank < 0) throw new Error('Market rank must be a non-negative integer');
    query.rank = String(rank);
  }
  if (options.subtype !== undefined && options.subtype !== null && options.subtype !== '') {
    const subtype = String(options.subtype).trim().toLowerCase();
    if (!SUBTYPE_PATTERN.test(subtype)) throw new Error('Unsupported Market subtype');
    query.subtype = subtype;
  }
  return query;
}

/**
 * Main-process Market bridge. It only talks to this project's Render BFF so
 * every desktop client shares the server-side cache and WFM rate limit.
 */
export function createMarketClient({
  fetchImpl = globalThis.fetch,
  renderApiBase = process.env.WF_NEXUS_RENDER_API_BASE || DEFAULT_MARKET_RENDER_API_BASE,
  renderTimeoutMs = envPositiveInt('WF_NEXUS_DESKTOP_MARKET_TIMEOUT_MS', DEFAULT_MARKET_RENDER_TIMEOUT_MS),
  pageVersion = '',
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch is not available');
  const base = new URL(renderApiBase.endsWith('/') ? renderApiBase : `${renderApiBase}/`);

  async function request(path, params = {}) {
    const url = new URL(`api/wfm/${path}`, base);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
    if (pageVersion) url.searchParams.set('v', String(pageVersion));

    let response;
    try {
      response = await fetchImpl(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'warframe-nexus-desktop',
        },
        signal: AbortSignal.timeout(renderTimeoutMs),
        cache: 'no-store',
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new Error(`Render API timed out after ${renderTimeoutMs}ms`);
      }
      throw new Error(`Render API request failed: ${errorMessage(error)}`);
    }

    let text;
    try {
      text = await readResponseTextLimited(response, MAX_MARKET_RESPONSE_BYTES);
    } catch (error) {
      throw new Error(`Render API response could not be read: ${errorMessage(error)}`);
    }
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error('Render API returned invalid JSON');
    }
    if (!response.ok) {
      const code = typeof payload?.error === 'string' ? payload.error : `http_${response.status}`;
      throw new Error(`Render API returned HTTP ${response.status} (${code})`);
    }
    return payload;
  }

  async function fetchMarketItems() {
    const payload = await request('items');
    if (!Array.isArray(payload?.data?.items) || payload.data.items.length === 0) {
      throw new Error('Render API returned an invalid Market item catalog');
    }
    return payload;
  }

  async function fetchMarketOrders(options = {}) {
    const query = normalizeOrderOptions(options);
    const payload = await request('orders', query);
    if (!payload?.data?.item || !Array.isArray(payload.data?.orders?.sell)
      || !Array.isArray(payload.data?.orders?.buy)) {
      throw new Error('Render API returned invalid Market orders');
    }
    if (payload.data.item.slug !== query.slug) {
      throw new Error('Render API returned Market orders for the wrong item');
    }
    return payload;
  }

  return { fetchMarketItems, fetchMarketOrders };
}
