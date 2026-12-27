import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeWorldstateData } from '../src/official.mjs';

test('worldstate sanitization removes lookalike domains but keeps official Warframe links', () => {
  const sanitized = sanitizeWorldstateData({
    lookalike: 'https://evilwarframe.com/phish',
    trusted: 'https://warframe.com/trusted',
    cdn: 'https://cdn.warframe.com/image.png',
    suffixAttack: 'https://warframe.com.attacker.example/fake',
    external: 'https://example.com/external',
    note: 'not a url',
  });
  assert.deepEqual(sanitized, {
    trusted: 'https://warframe.com/trusted',
    cdn: 'https://cdn.warframe.com/image.png',
    note: 'not a url',
  });
});
