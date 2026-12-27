import { parentPort, workerData } from 'node:worker_threads';
import 'reflect-metadata';

const originalFetch = globalThis.fetch;
let blockedRequests = 0;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input?.url || '';
  if (!url.startsWith('https://api.warframe.com/')) {
    blockedRequests += 1;
    return new Response('{}', {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  }
  return originalFetch(input, init);
};

const quietLogger = { debug() {}, info() {}, warn() {}, error() {} };

try {
  const { default: WorldState } = await import('warframe-worldstate-parser');
  const data = await WorldState.build(workerData.rawText, { locale: 'en', logger: quietLogger });
  parentPort.postMessage({ ok: true, data, blockedRequests });
} catch (error) {
  parentPort.postMessage({
    ok: false,
    error: { message: error?.message || String(error), stack: error?.stack || '' },
  });
}
