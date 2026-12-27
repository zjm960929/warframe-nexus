import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (relativePath) => readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8');

const index = read('public/index.html');
const css = read('public/assets/css/styles.css');
const glyphs = read('public/js/pages/glyphs.js');
const drops = read('public/js/pages/drops.js');
const app = read('public/js/app.js');
const live = read('public/js/pages/live.js');
const riven = read('public/js/pages/riven.js');

test('the page opts into OS text scaling without fixing the root or base text size in pixels', () => {
  assert.match(index, /<meta name="text-scale" content="scale">/);
  assert.doesNotMatch(css, /\bhtml\s*\{[^}]*font-size\s*:/);
  assert.doesNotMatch(css, /\bbody\s*\{[^}]*font-size\s*:\s*16px/);
  assert.match(css, /@media \(max-width: 480px\) \{[\s\S]*?\bbody\s*\{[^}]*font-size:\s*0\.9375rem/);
});

test('native dialogs use a level-one heading for their primary title', () => {
  assert.match(app, /el\('h1', \{ id: 'color-dialog-title'/);
  assert.match(glyphs, /el\('h1', \{ id: 'glyph-dialog-title'/);
  assert.match(live, /el\('h1', \{\s*id: 'green-screen-dialog-title'/);
  assert.match(css, /\.color-dialog__title h1\s*\{/);
  assert.match(app, /el\('h2', \{ class: 'color-contrast__title'/);
  assert.match(app, /el\('h2', \{\s*class: 'color-dialog__group-title'/);
  assert.match(app, /renderColorGroup = \(group, headingTag = 'h2'\)/);
  assert.match(app, /renderColorGroup\(group, 'h3'\)/);
});

test('custom theme colors remain hidden behind the release flag', () => {
  assert.match(index, /window\.__WF_NEXUS_CUSTOM_THEME_COLORS_ENABLED__ = false;/);
  assert.match(index, /<div class="header-switch" hidden>\s*<button[^>]*id="color-customize"[^>]*hidden/);
  assert.match(app, /const CUSTOM_THEME_COLORS_ENABLED = globalThis\.__WF_NEXUS_CUSTOM_THEME_COLORS_ENABLED__ === true;/);
  assert.match(app, /if \(!CUSTOM_THEME_COLORS_ENABLED \|\| !colorCustomizeButton\) return;/);
});

test('Riven result panels do not duplicate the nested table region landmark name', () => {
  assert.doesNotMatch(riven, /class: 'panel riven-results__panel',\s*attrs: \{ 'aria-labelledby'/);
  assert.match(riven, /class: 'riven-table-wrap',\s*tabindex: 0,\s*attrs: \{ role: 'region', 'aria-labelledby': captionId \}/);
});

test('glyph copy feedback is a separate live status for both success and failure', () => {
  assert.match(glyphs, /class: 'glyph-copy-status'/);
  assert.match(glyphs, /glyphs\.copyError/);
  assert.match(glyphs, /if \(message === lastGlyphCopyMessage\) message \+= '\\u00A0'/);
  assert.doesNotMatch(glyphs, /copy\.textContent\s*=/);
});

test('drop-rate details are inline text rather than extra static tab stops', () => {
  assert.equal(drops.match(/tabindex:\s*'0'/g)?.length, 1);
  assert.match(drops, /class: 'drops-table__chance-cell',\s*dataset: \{ label: i18n\.t\('drops\.columnChance'\) \}/);
  assert.match(drops, /drops\.table__breakdown|drops-table__breakdown/);
});

test('drop tables adapt by container width and selected states keep a non-color cue', () => {
  assert.match(css, /\.drops-table-scroll\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(css, /@container \(max-width: 40rem\) \{[\s\S]*?\.drops-table tbody td::before\s*\{[^}]*content:\s*attr\(data-label\)/);
  assert.match(css, /\.switch-group button\.is-active\s*\{[^}]*text-decoration:\s*underline/);
  assert.match(css, /\.glyph-chip\.is-active\s*\{[^}]*text-decoration:\s*underline/);
  assert.match(css, /\.drops-mode-button\.is-active\s*\{[^}]*text-decoration:\s*underline/);
});

test('light-theme faint text and trader currencies use contrast-safe theme tokens', () => {
  assert.equal(css.match(/--text-faint:\s*#596269/g)?.length, 2);
  assert.doesNotMatch(css, /#e7b85c|#e8c76a/);
  assert.match(css, /\.trader-price--ducats\s*\{[^}]*color:\s*var\(--gold\)/);
  assert.match(css, /\.trader-price--credits\s*\{[^}]*color:\s*var\(--blue\)/);
});

test('site navigation collapses into a native popover when its links do not fit', () => {
  assert.match(index, /<button[^>]*id="nav-menu-button"[^>]*popovertarget="nav-list"/);
  assert.match(index, /<ul[^>]*id="nav-list"[^>]*popover="auto"/);
  assert.doesNotMatch(index, /nav-scroll-hint|nav-more/);
  assert.match(app, /Object\.hasOwn\(HTMLElement\.prototype, 'popover'\)/);
  assert.match(app, /navList\.addEventListener\('toggle'/);
  assert.match(app, /navList\.setAttribute\('popover', 'auto'\)/);
  assert.match(css, /\.nav-list\[popover\]\s*\{[^}]*position:\s*fixed/);
  assert.match(css, /\.nav-list\[popover\] a\[aria-current="page"\]\s*\{/);
});

test('text-entry controls keep a one-rem minimum on every pointer type', () => {
  assert.match(css, /font-size:\s*max\(1rem, 1em\) !important;/);
  assert.match(css, /\/\* Keep text controls at least 16px on every device; this also prevents iOS focus zoom\. \*\//);
  assert.match(css, /input:not\(\[type='checkbox'\]\):not\(\[type='radio'\]\):not\(\[type='range'\]\):not\(\[type='color'\]\):not\(\[type='file'\]\):not\(\[type='hidden'\]\),\s*select,\s*textarea\s*\{\s*font-size:\s*max\(1rem, 1em\) !important;\s*\}/);
});

test('phone header keeps the brand title on its own row above the social links', () => {
  assert.match(css, /keep the brand title on its own row[\s\S]*?\.brand-lockup\s*\{[^}]*inline-size:\s*100%;[^}]*flex-wrap:\s*wrap;/);
  assert.match(css, /\.brand\s*\{[^}]*flex:\s*1 1 100%;/);
  assert.match(css, /\.brand-social\s*\{[^}]*justify-content:\s*flex-start;/);
});
