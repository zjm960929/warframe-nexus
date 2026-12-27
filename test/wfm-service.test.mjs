import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TokenBucket,
  WFM_ORDERS_STALE_MS,
  WFM_ORDERS_TTL_MS,
  WFM_VERSIONS_TTL_MS,
  WfmError,
  WfmService,
  normalizeWfmOrder,
  parseWfmOrdersQuery,
  sortWfmOrders,
} from '../src/wfm-service.mjs';

const CATALOG = [
  {
    id: 'item-primed',
    slug: 'primed_continuity',
    tags: ['mod', 'prime'],
    maxRank: 10,
    i18n: {
      en: { name: 'Primed Continuity' },
      'zh-hans': { name: '持久力 Prime' },
    },
  },
  {
    id: 'item-axi',
    slug: 'axi_a1_relic',
    tags: ['relic'],
    subtypes: ['intact', 'exceptional', 'flawless', 'radiant'],
    bulkTradable: true,
    i18n: {
      en: { name: 'Axi A1 Relic' },
      'zh-hans': { name: '后纪 A1 遗物' },
    },
  },
  {
    id: 'item-rhino',
    slug: 'rhino_prime_set',
    tags: ['set', 'prime'],
    i18n: {
      en: { name: 'Rhino Prime Set' },
      'zh-hans': { name: 'Rhino Prime 一套' },
    },
  },
];

function user(ingameName, status, {
  reputation = 0,
  locale = 'en',
  lastSeen = '2026-12-27T12:00:00Z',
} = {}) {
  return { ingameName, status, reputation, locale, lastSeen };
}

function order(id, type, {
  platinum,
  quantity,
  perTrade = 1,
  rank,
  subtype,
  visible = true,
  account = user('DefaultSeller', 'online'),
  cyanStars,
  amberStars,
} = {}) {
  return {
    id,
    type,
    platinum,
    quantity,
    perTrade,
    visible,
    user: account,
    ...(rank !== undefined ? { rank } : {}),
    ...(subtype !== undefined ? { subtype } : {}),
    ...(cyanStars !== undefined ? { cyanStars } : {}),
    ...(amberStars !== undefined ? { amberStars } : {}),
  };
}

const PRIMED_ORDERS = [
  order('sA', 'sell', {
    platinum: 3,
    quantity: 1,
    rank: 0,
    account: user('Alpha', 'ingame', {
      reputation: 10,
      lastSeen: '2026-12-27T09:00:00Z',
    }),
  }),
  order('sB', 'sell', {
    platinum: 3,
    quantity: 1,
    rank: 0,
    account: user('Beta', 'online', {
      reputation: 10,
      locale: 'de',
      lastSeen: '2026-12-27T11:00:00Z',
    }),
  }),
  order('sC', 'sell', {
    platinum: 3,
    quantity: 1,
    rank: 0,
    account: user('Gamma', 'online', {
      reputation: 5,
      lastSeen: '2026-12-27T12:30:00Z',
    }),
  }),
  order('sOffline', 'sell', {
    platinum: 2,
    quantity: 1,
    rank: 0,
    account: user('OfflineCheap', 'offline', {
      reputation: 999,
      lastSeen: '2026-12-20T00:00:00Z',
    }),
  }),
  order('batch', 'sell', {
    platinum: 24,
    quantity: 12,
    perTrade: 6,
    rank: 0,
    account: user('BatchSeller', 'ingame', {
      reputation: 1,
      locale: 'zh-hans',
    }),
  }),
  order('rank10', 'sell', {
    platinum: 20,
    quantity: 1,
    rank: 10,
    account: user('MaxRankSeller', 'online', { reputation: 1 }),
  }),
  order('hidden', 'sell', {
    platinum: 1,
    quantity: 1,
    visible: false,
  }),
  order('invisible', 'sell', {
    platinum: 1,
    quantity: 1,
    account: user('Ghost', 'invisible'),
  }),
  order('badQuantity', 'sell', {
    platinum: 24,
    quantity: 5,
    perTrade: 6,
  }),
  order('missingUser', 'sell', {
    platinum: 1,
    quantity: 1,
    account: null,
  }),
  order('bHigh', 'buy', {
    platinum: 30,
    quantity: 1,
    rank: 10,
    account: user('BuyerHigh', 'ingame'),
  }),
  order('bOnline', 'buy', {
    platinum: 25,
    quantity: 11,
    rank: 10,
    account: user('BuyerOnline', 'online'),
  }),
  order('bOffline', 'buy', {
    platinum: 18,
    quantity: 2,
    rank: 0,
    account: user('BuyerOffline', 'offline'),
  }),
];

const RELIC_ORDERS = [
  order('rIntact', 'sell', {
    platinum: 7,
    quantity: 1,
    subtype: 'intact',
  }),
  order('rRadiant', 'sell', {
    platinum: 12,
    quantity: 1,
    subtype: 'radiant',
  }),
  order('rBuyIntact', 'buy', {
    platinum: 5,
    quantity: 1,
    subtype: 'intact',
  }),
];

function jsonEnvelope(data, {
  apiVersion = '0.25.0',
  status = 200,
  error = null,
  headers = {},
} = {}) {
  return new Response(JSON.stringify({ apiVersion, data, error }), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function createClock() {
  let current = 0;
  const sleeps = [];
  return {
    now: () => current,
    sleep: async (milliseconds) => {
      sleeps.push(milliseconds);
      current += milliseconds;
    },
    advance: (milliseconds) => {
      current += milliseconds;
    },
    sleeps,
  };
}

function createUpstream() {
  const state = {
    calls: [],
    versionCalls: 0,
    itemCalls: 0,
    orderCalls: 0,
    versionsHash: 'hash-1',
    failOrdersStatus: 0,
    htmlOrders: false,
    orderGate: null,
  };
  async function fetchImpl(url, options = {}) {
    const target = String(url);
    state.calls.push({ url: target, headers: options.headers || {} });
    if (target.endsWith('/versions')) {
      state.versionCalls += 1;
      return jsonEnvelope({
        collections: { items: state.versionsHash },
      });
    }
    if (target.endsWith('/items')) {
      state.itemCalls += 1;
      return jsonEnvelope(CATALOG);
    }
    const slug = /\/orders\/item\/([^/?]+)$/.exec(target)?.[1];
    if (slug) {
      state.orderCalls += 1;
      if (state.orderGate) await state.orderGate;
      if (state.htmlOrders) {
        return new Response('<html>challenge</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      if (state.failOrdersStatus) {
        return jsonEnvelope(null, { status: state.failOrdersStatus });
      }
      if (slug === 'rhino_prime_set') {
        return jsonEnvelope(null, { status: 404 });
      }
      if (slug === 'primed_continuity') return jsonEnvelope(PRIMED_ORDERS);
      if (slug === 'axi_a1_relic') return jsonEnvelope(RELIC_ORDERS);
    }
    return jsonEnvelope(null, { status: 404 });
  }
  return { fetchImpl, state };
}

function createService(overrides = {}) {
  const clock = overrides.clock || createClock();
  const upstream = overrides.upstream || createUpstream();
  const service = new WfmService({
    fetchImpl: upstream.fetchImpl,
    apiBase: 'https://wfm.test/v2',
    version: '1.2.3',
    now: clock.now,
    sleep: clock.sleep,
    random: () => 0,
    ...overrides.serviceOptions,
  });
  return { service, upstream, clock };
}

test('token bucket bursts three requests then sustains 2.5 requests per second', async () => {
  const clock = createClock();
  const bucket = new TokenBucket({
    capacity: 3,
    refillPerSecond: 2.5,
    now: clock.now,
    sleep: clock.sleep,
  });
  const acquiredAt = [];
  for (let index = 0; index < 5; index += 1) {
    await bucket.acquire();
    acquiredAt.push(clock.now());
  }
  assert.deepEqual(acquiredAt, [0, 0, 0, 400, 800]);
  assert.deepEqual(clock.sleeps, [400, 400]);
});

test('catalog fetch is single-flight, identifiable, bilingual and cached', async () => {
  const { service, upstream } = createService();
  const [first, second] = await Promise.all([service.getItems(), service.getItems()]);
  assert.equal(upstream.state.versionCalls, 1);
  assert.equal(upstream.state.itemCalls, 1);
  assert.equal(first.meta.stale, false);
  assert.equal(first.meta.catalogVersion, 'hash-1');
  assert.equal(first.meta.apiVersion, '0.25.0');
  assert.equal(second.meta.catalogVersion, 'hash-1');
  assert.equal(first.data.items.length, 3);
  assert.deepEqual(first.data.items[0], {
    slug: 'primed_continuity',
    nameEn: 'Primed Continuity',
    nameZh: '持久力 Prime',
    tags: ['mod', 'prime'],
    maxRank: 10,
  });
  assert.deepEqual(first.data.items[1].subtypes, ['intact', 'exceptional', 'flawless', 'radiant']);
  assert.equal(first.data.items[1].bulkTradable, true);
  const itemCall = upstream.state.calls.find((call) => call.url.endsWith('/items'));
  const versionsCall = upstream.state.calls.find((call) => call.url.endsWith('/versions'));
  assert.equal(itemCall.headers.Language, 'zh-hans');
  assert.equal(
    versionsCall.headers['User-Agent'],
    'WarframeNexus/1.2.3 (+https://github.com/zjm960929/warframe-nexus; zjm960929@outlook.com)',
  );
  assert.equal(versionsCall.headers.Accept, 'application/json');

  const third = await service.getItems();
  assert.equal(third.meta.catalogVersion, 'hash-1');
  assert.equal(upstream.state.versionCalls, 1);
  assert.equal(upstream.state.itemCalls, 1);
});

test('versions TTL is checked before refreshing a changed catalog hash', async () => {
  const { service, upstream, clock } = createService();
  await service.getItems();
  assert.equal(upstream.state.versionCalls, 1);
  assert.equal(upstream.state.itemCalls, 1);

  clock.advance(WFM_VERSIONS_TTL_MS + 1);
  await service.getItems();
  assert.equal(upstream.state.versionCalls, 2);
  assert.equal(upstream.state.itemCalls, 1);

  upstream.state.versionsHash = 'hash-2';
  clock.advance(WFM_VERSIONS_TTL_MS + 1);
  const refreshed = await service.getItems();
  assert.equal(upstream.state.versionCalls, 3);
  assert.equal(upstream.state.itemCalls, 2);
  assert.equal(refreshed.meta.catalogVersion, 'hash-2');
});

test('orders expose item, normalized prices, filters, status defaults and bilingual whispers', async () => {
  const { service, upstream } = createService();
  const payload = await service.getOrders({ slug: 'primed_continuity' });
  assert.equal(payload.meta.platform, 'pc');
  assert.equal(payload.meta.crossplay, false);
  assert.equal(payload.meta.playerStatus, 'all');
  assert.equal(payload.meta.apiVersion, '0.25.0');
  assert.equal(payload.meta.stale, false);
  assert.equal(payload.data.item.nameZh, '持久力 Prime');
  assert.deepEqual(payload.data.orders.sell.map((entry) => entry.id), [
    'sA', 'batch', 'sB', 'sC', 'rank10', 'sOffline',
  ]);
  assert.deepEqual(payload.data.orders.buy.map((entry) => entry.id), ['bHigh', 'bOnline', 'bOffline']);
  assert.equal(payload.data.counts.sell, 6);
  assert.equal(payload.data.counts.buy, 3);

  const batch = payload.data.orders.sell.find((entry) => entry.id === 'batch');
  assert.equal(batch.perTrade, 6);
  assert.equal(batch.unitPrice, 4);
  assert.equal(batch.trades, 2);
  assert.equal(batch.totalValue, 48);
  assert.equal(batch.platinum, 24);
  assert.equal(batch.quantity, 12);
  assert.equal(batch.user.status, 'ingame');
  assert.equal(
    batch.whisperEn,
    '/w BatchSeller Hi! I want to buy: x6 "Primed Continuity (rank 0)" for 24 platinum. (warframe.market via Warframe Nexus)',
  );
  assert.equal(
    batch.whisperZh,
    '/w BatchSeller 你好! 我想以24白金购买: x6 "持久力 Prime (等级 0)"。(warframe.market via Warframe Nexus)',
  );
  const rankZero = payload.data.orders.sell.find((entry) => entry.id === 'sA');
  assert.match(rankZero.whisperEn, /\(rank 0\)/);
  assert.equal(rankZero.user.lastSeen, '2026-12-27T09:00:00Z');
  assert.deepEqual(payload.data.orders.buy[0].user, {
    ingameName: 'BuyerHigh',
    reputation: 0,
    locale: 'en',
    status: 'ingame',
    lastSeen: '2026-12-27T12:00:00Z',
  });
  assert.equal(payload.data.orders.buy[0].user.status, 'ingame');
  assert.equal(
    payload.data.orders.buy[0].whisperEn,
    '/w BuyerHigh Hi! I want to sell: "Primed Continuity (rank 10)" for 30 platinum. (warframe.market via Warframe Nexus)',
  );
  assert.equal(upstream.state.orderCalls, 1);

  const online = await service.getOrders({ slug: 'primed_continuity', playerStatus: 'online' });
  assert.deepEqual(online.data.orders.sell.map((entry) => entry.id), [
    'sA', 'batch', 'sB', 'sC', 'rank10',
  ]);
  assert.deepEqual(online.data.orders.buy.map((entry) => entry.id), ['bHigh', 'bOnline']);
  assert.equal(online.meta.playerStatus, 'online');
  assert.equal(online.data.counts.sell, 5);
  assert.equal(upstream.state.orderCalls, 1);

  const ingame = await service.getOrders({ slug: 'primed_continuity', playerStatus: 'ingame' });
  assert.deepEqual(ingame.data.orders.sell.map((entry) => entry.id), ['sA', 'batch']);
  assert.deepEqual(ingame.data.orders.buy.map((entry) => entry.id), ['bHigh']);
  assert.equal(ingame.meta.playerStatus, 'ingame');
  assert.equal(upstream.state.orderCalls, 1);

  await assert.rejects(
    () => service.getOrders({ slug: 'primed_continuity', playerStatus: 'offline' }),
    (error) => error instanceof WfmError && error.code === 'invalid_status' && error.status === 400,
  );

  const rankTen = await service.getOrders({ slug: 'primed_continuity', rank: 10 });
  assert.deepEqual(rankTen.data.orders.sell.map((entry) => entry.id), ['rank10']);
  assert.deepEqual(rankTen.data.orders.buy.map((entry) => entry.id), ['bHigh', 'bOnline']);
  assert.equal(rankTen.meta.rank, 10);
  assert.equal(upstream.state.orderCalls, 1);

  const relic = await service.getOrders({ slug: 'axi_a1_relic', subtype: 'intact' });
  assert.deepEqual(relic.data.orders.sell.map((entry) => entry.id), ['rIntact']);
  assert.deepEqual(relic.data.orders.buy.map((entry) => entry.id), ['rBuyIntact']);
  assert.equal(relic.meta.subtype, 'intact');
});

test('platform, crossplay and raw cache keys are isolated; switch forces crossplay false', async () => {
  const { service, upstream } = createService();
  await service.getItems();
  await service.getOrders({ slug: 'primed_continuity', platform: 'xbox', crossplay: true });
  await service.getOrders({ slug: 'primed_continuity', platform: 'xbox', crossplay: true });
  const xboxCalls = upstream.state.calls.filter((call) => call.url.includes('/orders/item/primed_continuity'));
  assert.equal(xboxCalls.length, 1);
  assert.equal(xboxCalls[0].headers.Platform, 'xbox');
  assert.equal(xboxCalls[0].headers.Crossplay, 'true');

  const switchResult = await service.getOrders({
    slug: 'primed_continuity',
    platform: 'switch',
    crossplay: true,
  });
  assert.equal(switchResult.meta.crossplay, false);
  const switchCall = upstream.state.calls.filter((call) => call.url.includes('/orders/item/primed_continuity')).at(-1);
  assert.equal(switchCall.headers.Platform, 'switch');
  assert.equal(switchCall.headers.Crossplay, 'false');
});

test('missing items and invalid filters return explicit errors', async () => {
  const { service, upstream } = createService();
  await service.getItems();
  const before = upstream.state.orderCalls;
  await assert.rejects(
    () => service.getOrders({ slug: 'not_in_catalog' }),
    (error) => error instanceof WfmError && error.code === 'item_not_found' && error.status === 404,
  );
  assert.equal(upstream.state.orderCalls, before);
  await assert.rejects(
    () => service.getOrders({ slug: 'primed_continuity', rank: 99 }),
    (error) => error instanceof WfmError && error.code === 'invalid_rank' && error.status === 400,
  );
  await assert.rejects(
    () => service.getOrders({ slug: 'rhino_prime_set', rank: 0 }),
    (error) => error instanceof WfmError && error.code === 'invalid_rank' && error.status === 400,
  );
  await assert.rejects(
    () => service.getOrders({ slug: 'axi_a1_relic', subtype: 'not_a_refinement' }),
    (error) => error instanceof WfmError && error.code === 'invalid_subtype' && error.status === 400,
  );
  await assert.rejects(
    () => service.getOrders({ slug: 'rhino_prime_set' }),
    (error) => error instanceof WfmError && error.code === 'item_not_found' && error.status === 404,
  );
});

test('BFF query parsing validates every parameter and applies safe defaults', () => {
  assert.deepEqual(parseWfmOrdersQuery(new URLSearchParams({
    slug: 'primed_continuity',
    platform: 'XBOX',
    crossplay: '1',
    rank: '0',
    status: 'ingame',
    limit: '25',
  })), {
    slug: 'primed_continuity',
    platform: 'xbox',
    crossplay: true,
    rank: 0,
    subtype: undefined,
    playerStatus: 'ingame',
    limit: 25,
  });
  assert.deepEqual(parseWfmOrdersQuery(new URLSearchParams({
    slug: 'primed_continuity',
  })), {
    slug: 'primed_continuity',
    platform: 'pc',
    crossplay: false,
    rank: undefined,
    subtype: undefined,
    playerStatus: 'all',
    limit: 50,
  });
  assert.equal(parseWfmOrdersQuery(new URLSearchParams({
    slug: 'primed_continuity',
    offline: '1',
  })).playerStatus, 'all');
  assert.equal(parseWfmOrdersQuery(new URLSearchParams({
    slug: 'primed_continuity',
    offline: '0',
  })).playerStatus, 'online');
  assert.equal(parseWfmOrdersQuery(new URLSearchParams({
    slug: 'primed_continuity',
    status: 'online',
    offline: '1',
  })).playerStatus, 'online');
  assert.equal(parseWfmOrdersQuery(new URLSearchParams({
    slug: 'primed_continuity',
    platform: 'switch',
    crossplay: '1',
  })).crossplay, false);
  for (const [query, code] of [
    ['slug=', 'invalid_slug'],
    ['slug=Bad%20Slug', 'invalid_slug'],
    ['slug=primed_continuity&platform=vita', 'invalid_platform'],
    ['slug=primed_continuity&crossplay=2', 'invalid_crossplay'],
    ['slug=primed_continuity&rank=-1', 'invalid_rank'],
    ['slug=primed_continuity&subtype=bad%20key', 'invalid_subtype'],
    ['slug=primed_continuity&offline=yes', 'invalid_offline'],
    ['slug=primed_continuity&status=offline', 'invalid_status'],
    ['slug=primed_continuity&status=contactable', 'invalid_status'],
    ['slug=primed_continuity&limit=51', 'invalid_limit'],
  ]) {
    assert.throws(
      () => parseWfmOrdersQuery(new URLSearchParams(query)),
      (error) => error instanceof WfmError && error.code === code && error.status === 400,
      query,
    );
  }
});

test('order normalization and sorting reject malformed entries and order ties deterministically', () => {
  const good = normalizeWfmOrder(order('good', 'sell', {
    platinum: 24,
    quantity: 12,
    perTrade: 6,
    rank: 0,
    account: user('Seller', 'ingame', { reputation: 10 }),
  }));
  assert.equal(good.unitPrice, 4);
  assert.equal(good.trades, 2);
  assert.equal(good.totalValue, 48);
  assert.equal(good.contactable, true);
  assert.equal(good.user.status, 'ingame');
  assert.equal(normalizeWfmOrder(order('hidden', 'sell', { platinum: 1, quantity: 1, visible: false })), null);
  assert.equal(normalizeWfmOrder(order('invisible', 'sell', {
    platinum: 1,
    quantity: 1,
    account: user('Ghost', 'invisible'),
  })), null);
  assert.equal(normalizeWfmOrder(order('bad', 'sell', { platinum: 24, quantity: 5, perTrade: 6 })), null);
  assert.equal(normalizeWfmOrder({ ...good, user: undefined }), null);

  const orders = [
    good,
    { ...good, id: 'offline', unitPrice: 2, contactable: false, user: { ...good.user, status: 'offline', reputation: 999 } },
    { ...good, id: 'online', unitPrice: 1, contactable: true, user: { ...good.user, status: 'online', reputation: 0 } },
    { ...good, id: 'new', unitPrice: 4, contactable: true, user: { ...good.user, reputation: 10, lastSeen: '2026-12-28T00:00:00Z' } },
  ];
  assert.deepEqual(sortWfmOrders(orders, 'sell').map((entry) => entry.id), ['new', 'good', 'online', 'offline']);
  assert.deepEqual(sortWfmOrders(orders, 'buy'), []);
});

test('orders are single-flight and serve stale data before failing', async () => {
  const { service, upstream, clock } = createService();
  await service.getItems();
  let release;
  upstream.state.orderGate = new Promise((resolve) => {
    release = resolve;
  });
  const first = service.getOrders({ slug: 'primed_continuity' });
  const second = service.getOrders({ slug: 'primed_continuity' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(upstream.state.orderCalls, 1);
  release();
  const [left, right] = await Promise.all([first, second]);
  assert.equal(upstream.state.orderCalls, 1);
  assert.equal(left.meta.stale, false);
  assert.equal(right.meta.stale, false);
  assert.equal(left.data.orders.sell.length, 6);

  clock.advance(WFM_ORDERS_TTL_MS + 1);
  upstream.state.failOrdersStatus = 503;
  const stale = await service.getOrders({ slug: 'primed_continuity' });
  assert.equal(stale.meta.stale, true);
  assert.equal(stale.meta.staleReason, 'upstream_unavailable');
  assert.equal(stale.data.orders.sell.length, 6);
  assert.equal(upstream.state.orderCalls, 3);
  assert.deepEqual(clock.sleeps, [350]);

  clock.advance(WFM_ORDERS_STALE_MS + 1);
  await assert.rejects(
    () => service.getOrders({ slug: 'primed_continuity' }),
    (error) => error instanceof WfmError && error.code === 'upstream_unavailable' && error.status === 502,
  );
});

test('upstream 4xx errors do not retry, while 5xx and non-JSON responses degrade explicitly', async () => {
  const notFound = createService();
  await notFound.service.getItems();
  await assert.rejects(
    () => notFound.service.getOrders({ slug: 'rhino_prime_set' }),
    (error) => error instanceof WfmError && error.code === 'item_not_found',
  );
  assert.equal(notFound.upstream.state.orderCalls, 1);

  const forbidden = createService();
  await forbidden.service.getItems();
  forbidden.upstream.state.failOrdersStatus = 403;
  await assert.rejects(
    () => forbidden.service.getOrders({ slug: 'primed_continuity' }),
    (error) => error instanceof WfmError && error.code === 'upstream_unavailable' && error.upstreamStatus === 403,
  );
  assert.equal(forbidden.upstream.state.orderCalls, 1);

  const challenge = createService();
  await challenge.service.getItems();
  challenge.upstream.state.htmlOrders = true;
  await assert.rejects(
    () => challenge.service.getOrders({ slug: 'primed_continuity' }),
    (error) => error instanceof WfmError && error.code === 'upstream_unavailable',
  );
  assert.equal(challenge.upstream.state.orderCalls, 1);
});
