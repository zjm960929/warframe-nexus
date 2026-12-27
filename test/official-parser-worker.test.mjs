import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { fetchOfficialRaw, parseOfficialWorldstate } from '../src/official.mjs';

test('official worldstate parsing succeeds in the isolated worker', { timeout: 30_000 }, async () => {
  const raw = {
    Time: Math.floor(Date.now() / 1000),
    BuildLabel: 'worker-test',
    ProjectPct: [0, 0, 0],
    Tmp: JSON.stringify({ pgr: { ts: 1, en: '' } }),
  };
  const parsed = await parseOfficialWorldstate(JSON.stringify(raw));
  assert.ok(parsed.timestamp instanceof Date);
  assert.ok(Number.isFinite(parsed.timestamp.getTime()));
  assert.ok(Array.isArray(parsed.alerts));
  assert.equal(parsed.buildLabel, 'worker-test');
});

test('China official feed fills parser-only Tmp fields and returns the rewritten raw JSON', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    Time: 1_800_000_000,
    BuildLabel: 'cn-test',
  }), { status: 200, headers: { 'content-type': 'application/json' } });
  try {
    const result = await fetchOfficialRaw({ region: 'cn' });
    const tmp = JSON.parse(result.raw.Tmp);
    assert.equal(tmp.pgr.ts, 1_800_000_000);
    assert.deepEqual(tmp.sfn, {});
    assert.equal(JSON.parse(result.rawText).Tmp, result.raw.Tmp);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a stuck parser worker times out and releases the queue', { timeout: 10_000 }, async () => {
  const raw = {
    Time: Math.floor(Date.now() / 1000),
    BuildLabel: 'worker-timeout-test',
    ProjectPct: [0, 0, 0],
    Tmp: JSON.stringify({ pgr: { ts: 1, en: '' } }),
  };
  let terminated = false;
  const workerFactory = () => {
    const worker = new EventEmitter();
    worker.terminate = async () => {
      terminated = true;
      worker.emit('exit', 1);
    };
    return worker;
  };

  await assert.rejects(
    parseOfficialWorldstate(JSON.stringify(raw), { timeoutMs: 30, workerFactory }),
    /worldstate parser worker timed out/,
  );
  assert.equal(terminated, true);

  const parsed = await parseOfficialWorldstate(JSON.stringify(raw));
  assert.ok(parsed.timestamp instanceof Date);
  assert.equal(parsed.buildLabel, 'worker-timeout-test');
});
