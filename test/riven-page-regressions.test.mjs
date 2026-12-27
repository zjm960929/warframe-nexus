import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const source = fs.readFileSync(
  new URL('../public/js/pages/riven.js', import.meta.url),
  'utf8',
);

test('Riven image handling does not reference the removed viewerOpen variable', () => {
  assert.equal(/\bviewerOpen\b/.test(source), false);
});

test('Riven OCR failures are announced inline instead of blocking the page with a browser alert', () => {
  assert.doesNotMatch(source, /\bwindow\.alert\s*\(/);
  assert.match(source, /scanStatus\.classList\.remove\('visually-hidden'\)/);
  assert.match(source, /scanStatus\.classList\.add\('is-error'\)/);
});

test('Riven validation synchronizes field-level invalid state and descriptions', () => {
  assert.match(source, /function syncAnalysisFieldErrors\(notices\)/);
  assert.match(source, /setAttribute\('aria-invalid'/);
  assert.match(source, /setAttribute\('aria-describedby', describedBy\)/);
});
