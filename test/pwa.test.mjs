import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/manifest.json'), 'utf8'));

test('PWA manifest declares installable app metadata and icons', () => {
  assert.equal(manifest.id, './');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.name);
  assert.ok(manifest.short_name);

  const sizes = new Set(manifest.icons.map((icon) => icon.sizes));
  assert.ok(sizes.has('192x192'));
  assert.ok(sizes.has('512x512'));
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));

  for (const icon of manifest.icons) {
    const file = path.join(ROOT, 'public', icon.src);
    assert.ok(fs.existsSync(file), `missing ${icon.src}`);
    const png = fs.readFileSync(file);
    assert.equal(png.subarray(1, 4).toString('ascii'), 'PNG');
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    assert.equal(`${width}x${height}`, icon.sizes);
  }
});

test('service worker avoids pre-caching large OCR and CSV assets', () => {
  const source = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  assert.match(source, /assets\/ocr/);
  assert.match(source, /arbitration-schedule\.csv/);
  assert.match(source, /data\/arbitration\.json/);
  assert.match(source, /data\/kim\.json/);
  assert.match(source, /data\/palette\.json/);
  assert.match(source, /data\/steel-path-incursions\.json/);
  assert.match(source, /data\/terms\.zh\.json/);
  assert.match(source, /shouldBypassCache/);
});

test('service worker precaches both locales, the data version manifest and API version helper for offline first visit use', () => {
  const source = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  for (const entry of ['locales/zh-CN.json', 'locales/en.json', 'data/versions.json', 'js/page-version.js']) {
    assert.ok(source.includes(`'${entry}'`), `missing shell precache entry ${entry}`);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', entry)), `missing ${entry}`);
  }
});

test('language preference is committed only after the target locale loads', () => {
  const source = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
  const start = source.indexOf('async function setLanguage(');
  const end = source.indexOf('\nfunction setRegion(', start);
  const block = source.slice(start, end);
  assert.ok(block.indexOf('await ensureLocaleAndTerms(next)') < block.indexOf('writeStorage(LANG_KEY, next)'));
});
