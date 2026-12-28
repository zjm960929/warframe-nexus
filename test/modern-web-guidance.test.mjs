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
const todo = read('public/js/pages/todo.js');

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
  assert.match(index, /<button[^>]*aria-label="功能"[^>]*data-i18n-aria-label="nav\.menu"/);
  assert.match(index, /class="nav-menu-button__label" data-i18n="nav\.menu">功能<\/span>/);
  assert.match(index, /<div class="header-inner">[\s\S]*?id="nav-menu-button"[\s\S]*?<div class="site-nav-shell is-collapsed">/);
  assert.doesNotMatch(index, /<div class="site-nav-shell is-collapsed">[\s\S]*?<button class="nav-menu-button"/);
  assert.match(index, /<ul[^>]*id="nav-list"[^>]*popover="auto"/);
  assert.doesNotMatch(index, /nav-scroll-hint|nav-more/);
  assert.match(app, /Object\.hasOwn\(HTMLElement\.prototype, 'popover'\)/);
  assert.match(app, /navList\.addEventListener\('toggle'/);
  assert.match(app, /navList\.setAttribute\('popover', 'auto'\)/);
  assert.match(app, /navMenuButton\.hidden = fits;/);
  assert.match(app, /--nav-popover-right/);
  assert.match(css, /\.nav-list\[popover\]\s*\{[^}]*position:\s*fixed/);
  assert.match(css, /\.nav-list\[popover\][^{]*\{[^}]*inset-inline-end:\s*anchor\(--nav-menu-button right\)/);
  assert.match(css, /\.nav-list\[popover\] a\[aria-current="page"\]\s*\{/);
});

test('the navigation trigger moves to the top right and shortens on narrow headers', () => {
  assert.match(css, /\.header-inner\s*\{[^}]*container-name:\s*page-header;[^}]*container-type:\s*inline-size;/);
  assert.match(css, /@container page-header \(max-width:\s*18rem\)\s*\{[\s\S]*?\.nav-menu-button__label\s*\{[^}]*display:\s*none;/);
  assert.match(css, /@container page-header \(max-width:\s*18rem\)\s*\{[\s\S]*?\.nav-menu-button\s*\{[^}]*min-inline-size:\s*2\.5rem;/);
  assert.match(
    css,
    /\.header-inner\s*\{[^}]*grid-template-areas:\s*"brand menu"\s*"controls controls";/,
  );
  assert.match(css, /\.nav-menu-button\s*\{[^}]*grid-area:\s*menu;[^}]*justify-self:\s*end;/);
  assert.match(css, /\.site-nav-shell\.is-collapsed,\s*\.site-nav-shell\.is-collapsed \.site-nav\s*\{[^}]*min-block-size:\s*0;/);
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

test('the Market disclaimer uses natural wrapping without per-breakpoint rules', () => {
  assert.match(css, /\.market-disclaimer p\s*\{[^}]*text-wrap:\s*wrap;/);
  assert.doesNotMatch(css, /@media[^{]*\{[^}]*\.market-disclaimer/);
});

test('page headings use one shared gap before their first content block', () => {
  assert.match(css, /--page-gap:\s*1rem;/);
  assert.match(css, /--page-heading-gap:\s*1\.6rem;/);
  assert.match(
    css,
    /\.page-heading,\s*\.glyph-hero\s*\{[^}]*margin-bottom:\s*calc\(var\(--page-heading-gap\)\s*-\s*var\(--page-gap,\s*0rem\)\);/,
  );
  for (const page of [
    'live-page',
    'arb-page',
    'todo-page',
    'market-page',
    'palette-page',
    'glyph-page',
    'kim-page',
    'drops-page',
    'placeholder-page',
    'riven-page',
  ]) {
    const rule = css.match(new RegExp(`\\.${page}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
    assert.match(rule, /gap:\s*var\(--page-gap\);/, `${page} needs to consume the page gap token`);
  }
  assert.equal(css.match(/--page-gap\s*:/g)?.length, 1, 'page gap must have one shared definition');
  for (const heading of ['kim-heading', 'palette-heading', 'market-heading']) {
    assert.doesNotMatch(
      css,
      new RegExp(`\\.${heading}\\s*\\{[^}]*margin-bottom:\\s*0;`),
      `${heading} must not override the shared heading gap`,
    );
  }
  assert.match(css, /\.home--minimal\s*\{[^}]*gap:\s*var\(--page-heading-gap\)/);
});

test('drop and glyph first modules do not add spacing inside the shared page gap', () => {
  assert.match(css, /\.drops-search\s*\{[^}]*margin-top:\s*0;/);
  assert.doesNotMatch(css, /\.glyph-hero\s*\{[^}]*padding-bottom:/);
});

test('page modules and primary search boxes share the base corner radius', () => {
  const rules = [
    /(?:^|\n)\.panel\s*\{([^{}]*)\}/,
    /(?:^|\n)\.glyph-controls\s*\{([^{}]*)\}/,
    /(?:^|\n)\.search-form\s*\{([^{}]*)\}/,
    /(?:^|\n)\.glyph-search__input\s*\{([^{}]*)\}/,
    /(?:^|\n)\.palette-search__input\s*\{([^{}]*)\}/,
    /(?:^|\n)\.kim-search__input\s*\{([^{}]*)\}/,
    /(?:^|\n)\.riven-trade__search\s*\{([^{}]*)\}/,
    /(?:^|\n)\.nav-list\[popover\]\s*\{([^{}]*)\}/,
  ];
  for (const pattern of rules) {
    const rule = css.match(pattern)?.[1] ?? '';
    assert.match(rule, /border-radius:\s*var\(--radius\);/, pattern.source);
  }
  assert.doesNotMatch(css, /var\(--radius-md\)/);
});

test('primary page panels inherit the standard surface and padding', () => {
  assert.match(css, /--panel-padding:\s*1\.15rem;/);
  assert.match(css, /:root\s*\{[^}]*--panel-padding:\s*0\.9rem;/);
  assert.equal(css.match(/--panel-padding\s*:/g)?.length, 2, 'panel padding must only change through its shared token');
  assert.match(css, /\.panel\s*\{[^}]*padding:\s*var\(--panel-padding\);[^}]*background:\s*var\(--surface\);/);
  assert.match(css, /\.glyph-controls\s*\{[^}]*padding:\s*var\(--panel-padding\);/);
  for (const panel of [
    'todo-panel',
    'riven-mode-panel',
    'kim-panel',
    'palette-target-panel',
    'palette-library-panel',
    'palette-view-panel',
    'market-item-panel',
  ]) {
    const rule = css.match(new RegExp(`\\.${panel}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
    assert.doesNotMatch(
      rule,
      /(?:background|padding|border-radius|box-shadow|border):/,
      `${panel} must not override the shared panel surface`,
    );
  }
});

test('primary search bars and inline search fields share height and surface', () => {
  assert.match(css, /--search-field-height:\s*3rem;/);
  assert.match(css, /\.search-form\s*\{[^}]*min-block-size:\s*var\(--search-field-height\);/);
  assert.match(css, /\.search-input\s*\{[^}]*min-block-size:\s*calc\(var\(--search-field-height\)\s*-\s*2px\);/);
  assert.match(css, /\.riven-select\s*\{[^}]*min-height:\s*var\(--search-field-height\);/);
  for (const field of ['glyph-search__input', 'palette-search__input', 'kim-search__input']) {
    const rule = css.match(new RegExp(`\\.${field}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
    assert.match(rule, /min-block-size:\s*var\(--search-field-height\);/);
    assert.match(rule, /background:\s*var\(--surface\);/);
  }
});

test('coarse pointers receive 44px targets from one centralized rule', () => {
  assert.equal(css.match(/@media \(pointer: coarse\)/g)?.length, 1);
  const coarse = css.match(/@media \(pointer: coarse\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(coarse, /min-block-size:\s*44px !important;/);
  assert.match(coarse, /min-inline-size:\s*44px !important;/);
  for (const selector of ['button,', "[role='option'],", 'select,', 'textarea,', '.brand,', '.home-social-link,', '.palette-check,', '.riven-toggle,', '.market-check,', '.drops-meta a']) {
    assert.ok(coarse.includes(selector), selector);
  }
  assert.match(coarse, /input:not\(\[type='checkbox'\]\):not\(\[type='radio'\]\):not\(\[type='file'\]\):not\(\[type='hidden'\]\)/);
  assert.match(coarse, /\.palette-swatch,\s*\.palette-swatch:hover\s*\{[^}]*transform:\s*none;/);
});

test('Nightwave cards can shrink and wrap when text is enlarged', () => {
  assert.match(css, /\.challenge-list\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/);
  assert.match(css, /\.challenge__head\s*\{[^}]*flex-wrap:\s*wrap;/);
  assert.match(css, /\.challenge__head strong\s*\{[^}]*min-inline-size:\s*0;[^}]*overflow-wrap:\s*anywhere;/);
  assert.match(css, /\.challenge__foot\s*\{[^}]*flex-wrap:\s*wrap;/);
});

test('todo tables use a caption as their accessible name', () => {
  const start = todo.indexOf("class: 'todo-table'");
  const tableStart = todo.slice(start, start + 260);
  assert.match(tableStart, /el\('caption', \{ class: 'visually-hidden', text: tableLabel \}\)/);
  assert.doesNotMatch(tableStart, /'aria-label': tableLabel/);
});

test('manual theme changes keep browser theme-color metadata in sync', () => {
  assert.match(app, /const themeColorMetas = \[\.\.\.document\.querySelectorAll\('meta\[name="theme-color"\]'\)\]/);
  assert.match(app, /function syncThemeColorMetadata\(theme\)\s*\{/);
  assert.match(app, /syncThemeColorMetadata\(normalized\);/);
});

test('dark-theme faint text uses the contrast-safe tinted-background token', () => {
  assert.equal(css.match(/--text-faint:\s*#909aa3;/g)?.length, 2);
});
