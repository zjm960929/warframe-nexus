import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MARKET_SETTINGS,
  MARKET_CATALOG_STALE_MS,
  MARKET_CATALOG_TTL_MS,
  MarketClientError,
  fetchMarketCatalog,
  fetchMarketOrders,
  formatMarketInteger,
  formatMarketLocale,
  formatMarketPrice,
  loadMarketSettings,
  marketItemUrl,
  normalizeMarketSearchText,
  normalizeMarketSettings,
  readCachedMarketCatalog,
  resolveMarketApiBase,
  saveMarketSettings,
  searchMarketItems,
  selectMarketWhisper,
} from '../public/js/market.js';

const ITEMS = [
  {
    slug: 'forma',
    nameEn: 'Forma',
    nameZh: '塑形块',
    tags: ['resource'],
  },
  {
    slug: 'forma_blueprint',
    nameEn: 'Forma Blueprint',
    nameZh: '塑形块蓝图',
    tags: ['blueprint'],
  },
  {
    slug: 'super_forma',
    nameEn: 'Super Forma',
    nameZh: '超级塑形块',
    tags: ['resource'],
  },
  {
    slug: 'rhino_prime_set',
    nameEn: 'Rhino Prime Set',
    nameZh: 'Rhino Prime 一套',
    tags: ['set', 'prime', 'warframe'],
  },
  {
    slug: 'hollvania_central_mall',
    nameEn: 'Höllvania Central Mall',
    nameZh: '霍瓦尼亚中央商场',
    tags: ['location'],
  },
];

const ORDER = {
  id: 'order-1',
  type: 'sell',
  platinum: 24,
  quantity: 12,
  perTrade: 6,
  trades: 2,
  unitPrice: 4,
  totalValue: 48,
  contactable: true,
  user: {
    ingameName: 'SellerName',
    reputation: 12,
    locale: 'en',
    status: 'ingame',
    lastSeen: '2026-12-27T12:00:00Z',
  },
  whisperEn: '/w SellerName Hi! I want to buy: x6 "Forma" for 24 platinum. (warframe.market via Warframe Nexus)',
  whisperZh: '/w SellerName 你好! 我想以24白金购买: x6 "塑形块"。(warframe.market via Warframe Nexus)',
};

function catalogPayload(overrides = {}) {
  return {
    data: { items: ITEMS },
    meta: {
      source: 'warframe.market',
      integration: 'unofficial',
      apiVersion: '0.25.0',
      catalogVersion: 'catalog-v1',
      fetchedAt: '2026-12-27T12:00:00.000Z',
      versionsFetchedAt: '2026-12-27T12:00:00.000Z',
      stale: false,
      count: ITEMS.length,
      ...overrides,
    },
  };
}

function ordersPayload(overrides = {}) {
  return {
    data: {
      item: ITEMS[0],
      orders: { sell: [ORDER], buy: [] },
      counts: { sell: 1, buy: 0 },
      ...overrides,
    },
    meta: {
      source: 'warframe.market',
      integration: 'unofficial',
      apiVersion: '0.25.0',
      fetchedAt: '2026-12-27T12:00:00.000Z',
      stale: false,
      platform: 'pc',
      crossplay: false,
      playerStatus: 'all',
    },
  };
}

function jsonResponse(payload, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

function withDesktop(value, callback) {
  return Promise.resolve().then(async () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'wfNexusDesktop');
    Object.defineProperty(globalThis, 'wfNexusDesktop', {
      value,
      configurable: true,
      writable: true,
    });
    try {
      return await callback();
    } finally {
      if (previous) Object.defineProperty(globalThis, 'wfNexusDesktop', previous);
      else delete globalThis.wfNexusDesktop;
    }
  });
}

test('market settings default to PC, crossplay off and all player statuses', () => {
  assert.deepEqual(normalizeMarketSettings(undefined), {
    platform: 'pc',
    crossplay: false,
    playerStatus: 'all',
  });
  assert.deepEqual(normalizeMarketSettings({
    platform: 'Switch',
    crossplay: true,
    playerStatus: 'ingame',
  }), {
    platform: 'switch',
    crossplay: false,
    playerStatus: 'ingame',
  });
  assert.deepEqual(normalizeMarketSettings({
    platform: 'vita',
    crossplay: 'yes',
    playerStatus: 'offline',
  }), DEFAULT_MARKET_SETTINGS);

  const storage = createStorage();
  const saved = saveMarketSettings({
    platform: 'ps4',
    crossplay: true,
    playerStatus: 'online',
  }, { storage });
  assert.deepEqual(saved, {
    platform: 'ps4',
    crossplay: true,
    playerStatus: 'online',
  });
  assert.deepEqual(loadMarketSettings({ storage }), saved);
  assert.deepEqual(loadMarketSettings({ storage: createStorage({ 'wf-nexus-market-settings': '{bad' }) }),
    DEFAULT_MARKET_SETTINGS);
  assert.deepEqual(loadMarketSettings({
    storage: {
      getItem() { throw new Error('disabled'); },
      setItem() { throw new Error('disabled'); },
    },
  }), DEFAULT_MARKET_SETTINGS);
});

test('disabled browser storage does not break Market settings or catalog loading', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('storage is disabled');
    },
  });
  try {
    assert.deepEqual(loadMarketSettings(), DEFAULT_MARKET_SETTINGS);
    assert.deepEqual(saveMarketSettings({
      platform: 'xbox',
      crossplay: true,
      playerStatus: 'online',
    }), {
      platform: 'xbox',
      crossplay: true,
      playerStatus: 'online',
    });
    const payload = await fetchMarketCatalog({
      fetchImpl: async () => jsonResponse(catalogPayload()),
      apiBase: 'https://api.test/',
      now: Date.UTC(2026, 11, 27, 12, 0, 0),
    });
    assert.equal(payload.data.items.length, ITEMS.length);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});

test('local search covers Chinese and English names with exact-prefix-substring ordering', () => {
  assert.equal(normalizeMarketSearchText('  Rhino_PRIME__Set  '), 'rhino_prime__set');
  assert.equal(normalizeMarketSearchText('Höllvania'), 'hollvania');
  assert.deepEqual(
    searchMarketItems(ITEMS, 'forma').map((item) => item.slug),
    ['forma', 'forma_blueprint', 'super_forma'],
  );
  assert.deepEqual(
    searchMarketItems(ITEMS, '塑形块').map((item) => item.slug),
    ['forma', 'forma_blueprint', 'super_forma'],
  );
  assert.deepEqual(
    searchMarketItems(ITEMS, 'RHINO PRIME').map((item) => item.slug),
    ['rhino_prime_set'],
  );
  assert.deepEqual(
    searchMarketItems(ITEMS, 'rhino_prime'),
    [],
  );
  assert.deepEqual(searchMarketItems(ITEMS, 'forma_blueprint'), []);
  assert.deepEqual(
    searchMarketItems(ITEMS, 'hollvania').map((item) => item.slug),
    ['hollvania_central_mall'],
  );
  assert.deepEqual(searchMarketItems(ITEMS, 'not-found'), []);
  assert.equal(searchMarketItems(ITEMS, 'forma', 1).length, 1);
  assert.deepEqual(searchMarketItems(ITEMS, '   '), []);
});

test('buy-whisper copy always selects English while sell-whisper copy follows the interface language', () => {
  const sellOrder = {
    type: 'sell',
    whisperEn: '/w Seller Hi! I want to buy: "Forma" for 24 platinum. (warframe.market via Warframe Nexus)',
    whisperZh: '/w Seller 你好! 我想以24白金购买: "塑形块"。(warframe.market via Warframe Nexus)',
  };
  const buyOrder = {
    type: 'buy',
    whisperEn: '/w Buyer Hi! I want to sell: "Forma" for 20 platinum. (warframe.market via Warframe Nexus)',
    whisperZh: '/w Buyer 你好! 我想以20白金出售: "塑形块"。(warframe.market via Warframe Nexus)',
  };
  assert.equal(selectMarketWhisper(sellOrder, 'zh'), sellOrder.whisperEn);
  assert.equal(selectMarketWhisper(sellOrder, 'en'), sellOrder.whisperEn);
  assert.equal(selectMarketWhisper(buyOrder, 'zh'), buyOrder.whisperZh);
  assert.equal(selectMarketWhisper(buyOrder, 'en'), buyOrder.whisperEn);
  assert.equal(selectMarketWhisper({ ...sellOrder, whisperEn: null }, 'zh'), null);
  assert.equal(selectMarketWhisper(null, 'zh'), null);
});

test('price, integer, locale and official URL formatting are deterministic', () => {
  assert.equal(formatMarketPrice(4), '4');
  assert.equal(formatMarketPrice(15.666), '15.67');
  assert.equal(formatMarketPrice(15.6), '15.6');
  assert.equal(formatMarketPrice(0.5), '0.5');
  assert.equal(formatMarketPrice('bad'), '—');
  assert.equal(formatMarketInteger(154116938.9), '154116938');
  assert.equal(formatMarketInteger('bad'), '—');
  assert.match(formatMarketLocale('zh-hans', 'en-US'), /Chinese/i);
  assert.match(formatMarketLocale('fr', 'en-US'), /French/i);
  assert.equal(formatMarketLocale('', 'en-US'), '—');
  assert.equal(marketItemUrl('rhino_prime_set', 'zh'), 'https://warframe.market/zh-hans/items/rhino_prime_set');
  assert.equal(marketItemUrl('rhino_prime_set', 'en'), 'https://warframe.market/en/items/rhino_prime_set');
});

test('API base resolution follows the configured meta, same origin, and standalone boundary', () => {
  const configuredDoc = {
    baseURI: 'https://zjm960929.github.io/warframe-nexus/',
    querySelector: () => ({ content: 'https://render.example' }),
  };
  assert.equal(resolveMarketApiBase(configuredDoc, { protocol: 'https:' }), 'https://render.example/');

  const sameOriginDoc = {
    baseURI: 'https://zjm960929.github.io/warframe-nexus/',
    querySelector: () => null,
  };
  assert.equal(resolveMarketApiBase(sameOriginDoc, { protocol: 'https:' }), 'https://zjm960929.github.io/warframe-nexus/');

  const standaloneDoc = { baseURI: 'file:///C:/test.html', querySelector: () => null };
  assert.throws(
    () => resolveMarketApiBase(standaloneDoc, { protocol: 'file:', href: 'file:///C:/test.html' }),
    (error) => error instanceof MarketClientError && error.code === 'market_api_unavailable',
  );
});

test('catalog fetch caches a successful response for 24 hours and falls back to stale cache for 7 days', async () => {
  const storage = createStorage();
  let now = Date.UTC(2026, 11, 27, 12, 0, 0);
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return jsonResponse(catalogPayload());
  };
  const first = await fetchMarketCatalog({
    fetchImpl,
    apiBase: 'https://api.test/',
    now,
    storage,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.test/api/wfm/items');
  assert.equal(calls[0].options.headers.Accept, 'application/json');
  assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(first.data.items.length, ITEMS.length);
  assert.equal(first.meta.catalogVersion, 'catalog-v1');

  const cached = await fetchMarketCatalog({
    fetchImpl,
    apiBase: 'https://api.test/',
    now: now + 1000,
    storage,
  });
  assert.equal(calls.length, 1);
  assert.equal(cached.meta.cacheStatus, 'local-cache');
  assert.equal(cached.meta.stale, false);
  assert.equal(cached.data.items[0].slug, 'forma');

  now += MARKET_CATALOG_TTL_MS + 1;
  const stale = await fetchMarketCatalog({
    fetchImpl: async () => { throw new Error('offline'); },
    apiBase: 'https://api.test/',
    now,
    storage,
  });
  assert.equal(stale.meta.stale, true);
  assert.equal(stale.meta.cacheStatus, 'local-stale');
  assert.equal(stale.meta.error, 'network_error');
  assert.equal(stale.data.items.length, ITEMS.length);

  const tooOld = readCachedMarketCatalog({
    now: now + MARKET_CATALOG_STALE_MS + 1,
    storage,
  });
  assert.equal(tooOld, null);
});

test('catalog force refresh bypasses local cache and API errors are normalized', async () => {
  const storage = createStorage();
  const now = Date.UTC(2026, 11, 27, 12, 0, 0);
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return jsonResponse(catalogPayload({ catalogVersion: `catalog-v${calls}` }));
  };
  await fetchMarketCatalog({ fetchImpl, apiBase: 'https://api.test/', now, storage });
  const forced = await fetchMarketCatalog({
    fetchImpl,
    apiBase: 'https://api.test/',
    now,
    storage,
    force: true,
  });
  assert.equal(calls, 2);
  assert.equal(forced.meta.catalogVersion, 'catalog-v2');

  await assert.rejects(
    () => fetchMarketCatalog({
      fetchImpl: async () => jsonResponse({
        error: 'market_unavailable',
        message: 'upstream failed',
      }, { status: 502 }),
      apiBase: 'https://api.test/',
      now,
      storage: createStorage(),
    }),
    (error) => error instanceof MarketClientError
      && error.code === 'market_unavailable'
      && error.status === 502,
  );

  await assert.rejects(
    () => fetchMarketCatalog({
      fetchImpl: async () => jsonResponse({ data: { items: [] }, meta: {} }),
      apiBase: 'https://api.test/',
      now,
      storage: createStorage(),
    }),
    (error) => error instanceof MarketClientError && error.code === 'invalid_response',
  );
});

test('order requests send only the selected slug and validated filters', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: new URL(String(url)), options });
    return jsonResponse(ordersPayload());
  };
  const payload = await fetchMarketOrders({
    fetchImpl,
    apiBase: 'https://api.test/',
    slug: 'forma',
    platform: 'ps4',
    crossplay: true,
    playerStatus: 'ingame',
    rank: 0,
    subtype: 'intact',
    search: 'must-not-leave-the-browser',
  });
  assert.equal(calls.length, 1);
  const url = calls[0].url;
  assert.equal(url.pathname, '/api/wfm/orders');
  assert.equal(url.searchParams.get('slug'), 'forma');
  assert.equal(url.searchParams.get('platform'), 'ps4');
  assert.equal(url.searchParams.get('crossplay'), '1');
  assert.equal(url.searchParams.get('status'), 'ingame');
  assert.equal(url.searchParams.has('offline'), false);
  assert.equal(url.searchParams.get('rank'), '0');
  assert.equal(url.searchParams.get('subtype'), 'intact');
  assert.equal(url.searchParams.has('search'), false);
  assert.equal(url.searchParams.has('q'), false);
  assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(payload.data.orders.sell[0].unitPrice, 4);

  const switchCalls = [];
  await fetchMarketOrders({
    fetchImpl: async (url) => {
      switchCalls.push(new URL(String(url)));
      return jsonResponse(ordersPayload());
    },
    apiBase: 'https://api.test/',
    slug: 'forma',
    platform: 'switch',
    crossplay: true,
  });
  assert.equal(switchCalls[0].searchParams.get('crossplay'), '0');
  assert.equal(switchCalls[0].searchParams.get('status'), 'all');
  assert.equal(switchCalls[0].searchParams.get('rank'), null);
  assert.equal(switchCalls[0].searchParams.get('subtype'), null);
});

test('order errors preserve useful codes and malformed payloads are rejected', async () => {
  await assert.rejects(
    () => fetchMarketOrders({
      fetchImpl: async () => jsonResponse({
        error: 'item_not_found',
        message: 'no such item',
      }, { status: 404 }),
      apiBase: 'https://api.test/',
      slug: 'forma',
    }),
    (error) => error instanceof MarketClientError
      && error.code === 'item_not_found'
      && error.status === 404,
  );
  await assert.rejects(
    () => fetchMarketOrders({
      fetchImpl: async () => jsonResponse(ordersPayload({
        orders: { sell: [{ ...ORDER, quantity: 0 }], buy: [] },
      })),
      apiBase: 'https://api.test/',
      slug: 'forma',
    }),
    (error) => error instanceof MarketClientError && error.code === 'invalid_response',
  );
  await assert.rejects(
    () => fetchMarketOrders({
      apiBase: 'https://api.test/',
      slug: 'FORM A',
    }),
    (error) => error instanceof MarketClientError && error.code === 'invalid_slug',
  );
  await assert.rejects(
    () => fetchMarketOrders({
      fetchImpl: async () => jsonResponse(ordersPayload()),
      apiBase: 'https://api.test/',
      slug: 'forma',
      playerStatus: 'offline',
    }),
    (error) => error instanceof MarketClientError && error.code === 'invalid_player_status',
  );
});

test('desktop bridge uses IPC for catalog and orders and reports obsolete preloads', async () => {
  let networkCalls = 0;
  let itemCalls = 0;
  const orderRequests = [];
  await withDesktop({
    isDesktop: true,
    fetchMarketItems: async () => {
      itemCalls += 1;
      return catalogPayload();
    },
    fetchMarketOrders: async (options) => {
      orderRequests.push(options);
      return ordersPayload();
    },
  }, async () => {
    const storage = createStorage();
    const catalog = await fetchMarketCatalog({
      fetchImpl: async () => {
        networkCalls += 1;
        throw new Error('renderer network must not be used');
      },
      storage,
    });
    assert.equal(itemCalls, 1);
    assert.equal(catalog.data.items[0].slug, 'forma');
    const orders = await fetchMarketOrders({
      fetchImpl: async () => {
        networkCalls += 1;
        throw new Error('renderer network must not be used');
      },
      slug: 'forma',
      platform: 'xbox',
      crossplay: true,
      playerStatus: 'online',
      rank: 0,
      subtype: 'intact',
    });
    assert.equal(orders.data.orders.sell.length, 1);
    assert.deepEqual(orderRequests, [{
      slug: 'forma',
      platform: 'xbox',
      crossplay: true,
      playerStatus: 'online',
      rank: 0,
      subtype: 'intact',
    }]);
    assert.equal(networkCalls, 0);
  });

  await withDesktop({ isDesktop: true }, async () => {
    await assert.rejects(
      () => fetchMarketCatalog({ storage: createStorage() }),
      (error) => error instanceof MarketClientError && error.code === 'desktop_update_required',
    );
  });
});
