import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createMarketClient } from '../electron/wfm-client.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const CATALOG = {
  data: {
    items: [
      {
        slug: 'forma',
        nameEn: 'Forma',
        nameZh: '塑形块',
        tags: ['resource'],
      },
    ],
  },
  meta: { catalogVersion: 'catalog-v1', stale: false },
};

const ORDERS = {
  data: {
    item: CATALOG.data.items[0],
    orders: { sell: [], buy: [] },
    counts: { sell: 0, buy: 0 },
  },
  meta: { stale: false },
};

test('desktop Market bridge requests only the project Render BFF with page version', async () => {
  const calls = [];
  const client = createMarketClient({
    renderApiBase: 'https://render.example',
    pageVersion: '1.3.7',
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(String(url)), options });
      return new Response(JSON.stringify(CATALOG), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  const payload = await client.fetchMarketItems();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.origin, 'https://render.example');
  assert.equal(calls[0].url.pathname, '/api/wfm/items');
  assert.equal(calls[0].url.searchParams.get('v'), '1.3.7');
  assert.equal(calls[0].options.headers.Accept, 'application/json');
  assert.equal(calls[0].options.headers['User-Agent'], 'warframe-nexus-desktop');
  assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(payload.data.items[0].slug, 'forma');
});

test('desktop Market orders validate input and forward validated filters', async () => {
  const calls = [];
  const client = createMarketClient({
    renderApiBase: 'https://render.example/',
    pageVersion: '1.3.7',
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(String(url)), options });
      return new Response(JSON.stringify(ORDERS), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  await client.fetchMarketOrders({
    slug: 'forma',
    platform: 'xbox',
    crossplay: true,
    playerStatus: 'ingame',
    rank: 0,
    subtype: 'intact',
    search: 'not-forwarded',
  });
  const { url, options } = calls[0];
  assert.equal(url.pathname, '/api/wfm/orders');
  assert.equal(url.searchParams.get('slug'), 'forma');
  assert.equal(url.searchParams.get('platform'), 'xbox');
  assert.equal(url.searchParams.get('crossplay'), '1');
  assert.equal(url.searchParams.get('status'), 'ingame');
  assert.equal(url.searchParams.has('offline'), false);
  assert.equal(url.searchParams.get('rank'), '0');
  assert.equal(url.searchParams.get('subtype'), 'intact');
  assert.equal(url.searchParams.get('v'), '1.3.7');
  assert.equal(url.searchParams.has('search'), false);
  assert.equal(options.cache, 'no-store');

  await assert.rejects(() => client.fetchMarketOrders({ slug: 'bad slug' }), /valid item slug/i);
  await assert.rejects(
    () => client.fetchMarketOrders({ slug: 'forma', platform: 'vita' }),
    /Unsupported Market platform/,
  );
  await assert.rejects(
    () => client.fetchMarketOrders({ slug: 'forma', playerStatus: 'offline' }),
    /Unsupported Market player status/,
  );
  assert.equal(calls.length, 1);
});

test('desktop Market bridge rejects HTTP errors, malformed data and wrong-item responses', async () => {
  const errorClient = createMarketClient({
    renderApiBase: 'https://render.example',
    fetchImpl: async () => new Response(JSON.stringify({
      error: 'item_not_found',
      message: 'missing',
    }), { status: 404, headers: { 'Content-Type': 'application/json' } }),
  });
  await assert.rejects(
    () => errorClient.fetchMarketOrders({ slug: 'forma' }),
    /HTTP 404 \(item_not_found\)/,
  );

  const malformedClient = createMarketClient({
    renderApiBase: 'https://render.example',
    fetchImpl: async () => new Response(JSON.stringify({ data: { items: [] } }), { status: 200 }),
  });
  await assert.rejects(() => malformedClient.fetchMarketItems(), /invalid Market item catalog/);

  const wrongItemClient = createMarketClient({
    renderApiBase: 'https://render.example',
    fetchImpl: async () => new Response(JSON.stringify({
      ...ORDERS,
      data: { ...ORDERS.data, item: { ...ORDERS.data.item, slug: 'rhino_prime_set' } },
    }), { status: 200 }),
  });
  await assert.rejects(
    () => wrongItemClient.fetchMarketOrders({ slug: 'forma' }),
    /wrong item/,
  );
});

test('desktop Market bridge reports Render timeouts', async () => {
  const client = createMarketClient({
    renderApiBase: 'https://render.example',
    renderTimeoutMs: 20,
    fetchImpl: (_url, options) => new Promise((_resolve, reject) => {
      const guard = setTimeout(() => reject(new Error('mock timeout signal did not fire')), 1000);
      options.signal.addEventListener('abort', () => {
        clearTimeout(guard);
        reject(options.signal.reason);
      }, { once: true });
    }),
  });
  await assert.rejects(
    () => client.fetchMarketItems(),
    /timed out after 20ms/,
  );
});

test('desktop preload and main process wire the Market IPC bridge', async () => {
  const preload = await fs.readFile(path.join(ROOT, 'electron/preload.cjs'), 'utf8');
  const main = await fs.readFile(path.join(ROOT, 'electron/main.mjs'), 'utf8');
  assert.match(preload, /fetchMarketItems:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('wf-nexus:market-items'\)/);
  assert.match(preload, /fetchMarketOrders:\s*\(options = \{\}\)[\s\S]*?wf-nexus:market-orders/);
  assert.match(main, /import \{ createMarketClient \} from '\.\/wfm-client\.mjs';/);
  assert.match(main, /ipcMain\.handle\('wf-nexus:market-items'/);
  assert.match(main, /ipcMain\.handle\('wf-nexus:market-orders'/);
});
