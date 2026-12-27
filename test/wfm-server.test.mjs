import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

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
];

const ORDERS = [
  {
    id: 'sell-batch',
    type: 'sell',
    platinum: 24,
    quantity: 12,
    perTrade: 6,
    rank: 0,
    visible: true,
    user: {
      ingameName: 'BatchSeller',
      status: 'ingame',
      reputation: 12,
      locale: 'en',
      lastSeen: '2026-12-27T12:00:00Z',
    },
  },
  {
    id: 'sell-offline',
    type: 'sell',
    platinum: 2,
    quantity: 1,
    perTrade: 1,
    rank: 0,
    visible: true,
    user: {
      ingameName: 'OfflineSeller',
      status: 'offline',
      reputation: 99,
      locale: 'en',
      lastSeen: '2026-12-20T12:00:00Z',
    },
  },
];

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function waitForServer(child, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => {
      reject(new Error(`Server did not start within ${timeoutMs}ms: ${output}`));
    }, timeoutMs);
    const onData = (chunk) => {
      output += chunk.toString();
      if (!output.includes('warframe-nexus running at')) return;
      clearTimeout(timer);
      child.stdout.off('data', onData);
      resolve();
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (chunk) => { output += chunk.toString(); });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited with ${code}: ${output}`));
    });
  });
}

function startMockWfm() {
  const state = {
    requests: [],
  };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url || '/', 'http://127.0.0.1');
    state.requests.push({
      path: url.pathname,
      headers: { ...request.headers },
    });
    const send = (status, payload) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(payload));
    };
    if (url.pathname === '/versions') {
      send(200, { apiVersion: '0.25.0', data: { collections: { items: 'hash-1' } }, error: null });
      return;
    }
    if (url.pathname === '/items') {
      send(200, { apiVersion: '0.25.0', data: CATALOG, error: null });
      return;
    }
    if (url.pathname === '/orders/item/primed_continuity') {
      send(200, { apiVersion: '0.25.0', data: ORDERS, error: null });
      return;
    }
    send(404, { apiVersion: '0.25.0', data: null, error: { request: ['not_found'] } });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, state, port: server.address().port });
    });
  });
}

test('WFM BFF routes validate queries, normalize orders, cache the catalog, and map errors', async () => {
  const upstream = await startMockWfm();
  const port = await freePort();
  const childEnv = { ...process.env };
  for (const key of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'NODE_USE_ENV_PROXY', 'ALL_PROXY', 'all_proxy']) {
    delete childEnv[key];
  }
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: {
      ...childEnv,
      PORT: String(port),
      HOST: '127.0.0.1',
      WF_WFM_API_BASE: `http://127.0.0.1:${upstream.port}`,
      WF_NEXUS_STATS_FILE: 'off',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    await waitForServer(child);
    const upstreamRequestCount = (pathname) => upstream.state.requests.filter((request) => request.path === pathname).length;

    const globalSnapshotResponse = await fetch(`${base}/data/worldstate.json`);
    assert.equal(globalSnapshotResponse.status, 200);
    assert.match(globalSnapshotResponse.headers.get('content-type') || '', /^application\/json/);
    const globalSnapshot = await globalSnapshotResponse.json();
    assert.equal(globalSnapshot.meta.static, true);
    assert.equal(typeof globalSnapshot.data, 'object');
    const cnSnapshotResponse = await fetch(`${base}/data/worldstate-cn.json`);
    assert.equal(cnSnapshotResponse.status, 200);
    const cnSnapshot = await cnSnapshotResponse.json();
    assert.equal(cnSnapshot.meta.region, 'cn');
    assert.equal(cnSnapshot.meta.static, true);

    const itemsResponse = await fetch(`${base}/api/wfm/items`);
    assert.equal(itemsResponse.status, 200);
    assert.equal(itemsResponse.headers.get('x-wf-cache'), 'fresh');
    assert.equal(itemsResponse.headers.get('cache-control'), 'public, max-age=300, stale-while-revalidate=600');
    const items = await itemsResponse.json();
    assert.equal(items.meta.catalogVersion, 'hash-1');
    assert.equal(items.meta.apiVersion, '0.25.0');
    assert.equal(items.meta.stale, false);
    assert.equal(items.data.items.length, 1);
    assert.equal(items.data.items[0].nameZh, '持久力 Prime');
    assert.equal(items.data.items[0].maxRank, 10);
    assert.equal(upstreamRequestCount('/versions'), 1);
    assert.equal(upstreamRequestCount('/items'), 1);
    const itemUpstreamRequest = upstream.state.requests.find((request) => request.path === '/items');
    assert.equal(itemUpstreamRequest.headers.language, 'zh-hans');
    assert.match(
      itemUpstreamRequest.headers['user-agent'],
      /^WarframeNexus\/\d+\.\d+\.\d+[^ ]* \(\+https:\/\/github\.com\/zjm960929\/warframe-nexus; zjm960929@outlook\.com\)$/,
    );

    const cachedItems = await fetch(`${base}/api/wfm/items`);
    assert.equal(cachedItems.status, 200);
    assert.equal(upstreamRequestCount('/versions'), 1);
    assert.equal(upstreamRequestCount('/items'), 1);

    const ordersResponse = await fetch(`${base}/api/wfm/orders?slug=primed_continuity&platform=pc&crossplay=0&status=ingame`);
    assert.equal(ordersResponse.status, 200);
    assert.equal(ordersResponse.headers.get('x-wf-cache'), 'fresh');
    assert.equal(ordersResponse.headers.get('cache-control'), 'no-store');
    const orders = await ordersResponse.json();
    assert.equal(orders.meta.source, 'warframe.market');
    assert.equal(orders.meta.integration, 'unofficial');
    assert.equal(orders.meta.playerStatus, 'ingame');
    assert.equal(orders.data.orders.sell.length, 1);
    const sell = orders.data.orders.sell[0];
    assert.equal(sell.user.ingameName, 'BatchSeller');
    assert.equal(sell.unitPrice, 4);
    assert.equal(sell.trades, 2);
    assert.equal(sell.totalValue, 48);
    assert.equal(
      sell.whisperEn,
      '/w BatchSeller Hi! I want to buy: x6 "Primed Continuity (rank 0)" for 24 platinum. (warframe.market via Warframe Nexus)',
    );
    assert.equal(
      sell.whisperZh,
      '/w BatchSeller 你好! 我想以24白金购买: x6 "持久力 Prime (等级 0)"。(warframe.market via Warframe Nexus)',
    );
    const orderUpstreamRequest = upstream.state.requests.find((request) => request.path === '/orders/item/primed_continuity');
    assert.equal(orderUpstreamRequest.headers.platform, 'pc');
    assert.equal(orderUpstreamRequest.headers.crossplay, 'false');
    assert.equal(upstreamRequestCount('/orders/item/primed_continuity'), 1);

    const allResponse = await fetch(`${base}/api/wfm/orders?slug=primed_continuity&platform=pc&crossplay=0&status=all`);
    assert.equal(allResponse.status, 200);
    const all = await allResponse.json();
    assert.equal(all.meta.playerStatus, 'all');
    assert.deepEqual(
      all.data.orders.sell.map((order) => order.user.ingameName),
      ['BatchSeller', 'OfflineSeller'],
    );

    const onlineResponse = await fetch(`${base}/api/wfm/orders?slug=primed_continuity&platform=pc&crossplay=0&status=online`);
    assert.equal(onlineResponse.status, 200);
    const online = await onlineResponse.json();
    assert.equal(online.meta.playerStatus, 'online');
    assert.deepEqual(
      online.data.orders.sell.map((order) => order.user.ingameName),
      ['BatchSeller'],
    );

    const legacyOnlineResponse = await fetch(`${base}/api/wfm/orders?slug=primed_continuity&platform=pc&crossplay=0&offline=0`);
    assert.equal(legacyOnlineResponse.status, 200);
    const legacyOnline = await legacyOnlineResponse.json();
    assert.equal(legacyOnline.meta.playerStatus, 'online');
    assert.deepEqual(
      legacyOnline.data.orders.sell.map((order) => order.user.ingameName),
      ['BatchSeller'],
    );

    const legacyAllResponse = await fetch(`${base}/api/wfm/orders?slug=primed_continuity&platform=pc&crossplay=0&offline=1`);
    assert.equal(legacyAllResponse.status, 200);
    const legacyAll = await legacyAllResponse.json();
    assert.equal(legacyAll.meta.playerStatus, 'all');
    assert.deepEqual(
      legacyAll.data.orders.sell.map((order) => order.user.ingameName),
      ['BatchSeller', 'OfflineSeller'],
    );
    assert.equal(upstreamRequestCount('/orders/item/primed_continuity'), 1);

    for (const [query, errorCode] of [
      ['slug=Bad%20Slug', 'invalid_query'],
      ['slug=primed_continuity&platform=vita', 'invalid_query'],
      ['slug=primed_continuity&rank=99', 'invalid_query'],
      ['slug=primed_continuity&subtype=bad%20key', 'invalid_query'],
      ['slug=primed_continuity&status=offline', 'invalid_query'],
      ['slug=primed_continuity&limit=51', 'invalid_query'],
    ]) {
      const response = await fetch(`${base}/api/wfm/orders?${query}`);
      assert.equal(response.status, 400, query);
      assert.equal((await response.json()).error, errorCode, query);
    }

    const missing = await fetch(`${base}/api/wfm/orders?slug=unknown_item`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error, 'item_not_found');
    assert.equal(upstreamRequestCount('/orders/item/unknown_item'), 0);

    const post = await fetch(`${base}/api/wfm/items`, { method: 'POST' });
    assert.equal(post.status, 405);
    const unknownApi = await fetch(`${base}/api/wfm/not-a-route`);
    assert.equal(unknownApi.status, 404);
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await new Promise((resolve) => {
        child.once('exit', resolve);
        setTimeout(resolve, 2_000).unref();
      });
    }
    await new Promise((resolve) => upstream.server.close(resolve));
  }
});
