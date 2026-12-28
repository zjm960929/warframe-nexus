import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const live = readFileSync(new URL('../public/js/pages/live.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/assets/css/styles.css', import.meta.url), 'utf8');

test('rotation cards use cycle palette variables while reset cards stay unchanged', () => {
  assert.match(live, /from '\.\.\/cycle-backgrounds\.js'/);
  assert.match(live, /resolveCycleColors\(cycle\.id, cycle\.state, 'current'\)/);
  assert.match(live, /resolveCycleColors\(cycle\.id, nextState, 'next'\)/);
  assert.match(live, /cycleStyleVariables\(currentColors, nextColors\)/);
  assert.match(live, /'cycle-card cycle-card--state'/);
  assert.match(live, /'cycle-card cycle-card--reset'/);
  assert.match(live, /cycle-state-badge--current/);
  assert.match(live, /cycle-state-badge--next/);
  const renderCycles = live.slice(live.indexOf('function renderCycles'), live.indexOf('function bountyDescription'));
  assert.doesNotMatch(renderCycles, /badge\(stateLabel, 'gold'\)|badge\(cycleStateLabel\(i18n, nextState\), 'blue'\)/);
});

test('cycle card styles theme the rotation card without touching reset colors', () => {
  assert.match(css, /\.cycle-card--state\s*\{[^}]*background:\s*var\(--cycle-current-bg\)/);
  assert.match(css, /\.cycle-card--state \.cycle-card__next\s*\{[^}]*background:\s*var\(--cycle-next-bg/);
  assert.match(css, /\.cycle-card--state \.cycle-state-badge--current\s*\{[^}]*background:\s*var\(--cycle-current-badge-bg\)/);
  assert.match(css, /\.cycle-card--state \.cycle-state-badge--next\s*\{[^}]*background:\s*var\(--cycle-next-badge-bg\)/);
  assert.match(css, /html\[data-theme="dark"\] \.cycle-card--state\s*\{/);
  assert.match(css, /html:not\(\[data-theme="light"\]\) \.cycle-card--state\s*\{/);
  assert.match(css, /\.cycle-card--reset\s*\{[^}]*background:\s*var\(--accent-soft\)/);
  assert.doesNotMatch(css, /\.cycle-card--state \.cycle-card__next \.label\s*\{[^}]*opacity\s*:/);
  assert.match(css, /\.countdown\.is-ended\s*\{[^}]*color:\s*var\(--danger\)/);
  assert.doesNotMatch(css, /\.cycle-card--state \.countdown\.is-ended/);
});
