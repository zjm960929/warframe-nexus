import test from 'node:test';
import assert from 'node:assert/strict';
import { readResponseTextLimited } from '../src/response-limit.mjs';

test('bounded response reading rejects oversized Content-Length before reading', async () => {
  const response = new Response('small', { headers: { 'content-length': '999999' } });
  await assert.rejects(readResponseTextLimited(response, 100, 'too large'), /too large/);
});

test('bounded response reading enforces the byte limit on streamed responses', async () => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('a'.repeat(60)));
      controller.enqueue(encoder.encode('b'.repeat(60)));
      controller.close();
    },
  });
  const response = new Response(stream);
  await assert.rejects(readResponseTextLimited(response, 100, 'stream too large'), /stream too large/);
});

test('bounded response reading decodes chunks at exact UTF-8 byte limit', async () => {
  const text = '亚瑟 · 拉沙利';
  const bytes = new TextEncoder().encode(text);
  const response = new Response(bytes);
  assert.equal(await readResponseTextLimited(response, bytes.byteLength), text);
});
