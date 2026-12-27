import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../electron/main.mjs', import.meta.url), 'utf8');

test('desktop renderer resources carry a restrictive CSP and no-sniff headers', () => {
  assert.match(source, /'Content-Security-Policy': APP_CSP/);
  assert.match(source, /"object-src 'none'"/);
  assert.match(source, /"connect-src 'self'"/);
  assert.match(source, /'X-Content-Type-Options': 'nosniff'/);
});

test('desktop renderer blocks non-local schemes and denies unneeded permissions', () => {
  assert.match(source, /rendererOwnedSchemes = new Set\(\['wfnexus:', 'devtools:'/);
  assert.doesNotMatch(source, /urls: \['http:\/\/\*\/\*', 'https:\/\/\*\/\*'\]/);
  assert.match(source, /setPermissionRequestHandler/);
  assert.match(source, /setPermissionCheckHandler/);
  assert.match(source, /clipboard-sanitized-write/);
});
