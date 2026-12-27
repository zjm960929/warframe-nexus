/**
 * Read a fetch Response body as text with a hard byte limit. Content-Length is
 * rejected before reading when present; streaming responses are counted while
 * reading and cancelled as soon as they exceed the limit.
 */
export async function readResponseTextLimited(response, maxBytes, message = 'Response is unexpectedly large') {
  const limit = Math.max(1, Number(maxBytes) || 0);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > limit) {
    try { await response.body?.cancel?.(); } catch { /* best effort */ }
    throw new Error(message);
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > limit) throw new Error(message);
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        try { await reader.cancel(); } catch { /* best effort */ }
        throw new Error(message);
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* already closed */ }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}
