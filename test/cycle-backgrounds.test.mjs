import test from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio } from '../public/js/custom-colors.js';
import {
  CYCLE_STATE_COLORS,
  DEFAULT_CYCLE_COLORS,
  resolveCycleColors,
  cycleForegroundFor,
  cycleStyleVariables,
} from '../public/js/cycle-backgrounds.js';

const HEX = /^#[0-9a-f]{6}$/;
const EXPECTED_STATES = {
  cetus: ['day', 'night'],
  vallis: ['warm', 'cold'],
  cambion: ['fass', 'vome'],
  zariman: ['corpus', 'grineer'],
  duviri: ['anger', 'envy', 'fear', 'joy', 'sorrow'],
  hollvania: ['autumn', 'fall', 'spring', 'summer', 'winter'],
};

function allPaletteEntries() {
  const entries = [];
  for (const [destinationId, states] of Object.entries(CYCLE_STATE_COLORS)) {
    for (const [state, entry] of Object.entries(states)) {
      entries.push({ key: `${destinationId}.${state}`, entry });
    }
  }
  for (const [role, entry] of Object.entries(DEFAULT_CYCLE_COLORS)) {
    entries.push({ key: `default.${role}`, entry });
  }
  return entries;
}

test('cycle palette covers every destination state with valid light and dark colors', () => {
  assert.deepEqual(Object.keys(CYCLE_STATE_COLORS).sort(), Object.keys(EXPECTED_STATES).sort());
  for (const [destinationId, states] of Object.entries(EXPECTED_STATES)) {
    assert.deepEqual(Object.keys(CYCLE_STATE_COLORS[destinationId]).sort(), states.sort());
  }
  assert.deepEqual(CYCLE_STATE_COLORS.cetus.day, {
    bg: { light: '#e5e7eb', dark: '#5b6b7d' },
    badge: { light: '#475569', dark: '#dbeafe' },
  });
  assert.deepEqual(CYCLE_STATE_COLORS.cambion.fass.bg, { light: '#f6dfd4', dark: '#6f3b2c' });
  assert.deepEqual(CYCLE_STATE_COLORS.cambion.vome.badge, { light: '#0369a1', dark: '#bae6fd' });
  assert.deepEqual(CYCLE_STATE_COLORS.hollvania.summer.bg, { light: '#f5dcd8', dark: '#6e3838' });
  assert.deepEqual(CYCLE_STATE_COLORS.hollvania.autumn.badge, { light: '#854d0e', dark: '#fde68a' });
  for (const { key, entry } of allPaletteEntries()) {
    for (const part of ['bg', 'badge']) {
      assert.match(entry[part].light, HEX, `${key}.${part}.light`);
      assert.match(entry[part].dark, HEX, `${key}.${part}.dark`);
    }
  }
});

test('cycle palette resolution falls back per current and next role', () => {
  assert.equal(resolveCycleColors('cetus', 'day'), CYCLE_STATE_COLORS.cetus.day);
  assert.equal(resolveCycleColors('cetus', 'day', 'next'), CYCLE_STATE_COLORS.cetus.day);
  assert.equal(resolveCycleColors('unknown', 'day', 'current'), DEFAULT_CYCLE_COLORS.current);
  assert.equal(resolveCycleColors('cetus', 'unknown', 'current'), DEFAULT_CYCLE_COLORS.current);
  assert.equal(resolveCycleColors('unknown', 'day', 'next'), DEFAULT_CYCLE_COLORS.next);
  assert.equal(resolveCycleColors('cetus', 'unknown', 'next'), DEFAULT_CYCLE_COLORS.next);
});

test('hollvania fall uses the autumn palette', () => {
  assert.deepEqual(CYCLE_STATE_COLORS.hollvania.fall, CYCLE_STATE_COLORS.hollvania.autumn);
  assert.equal(resolveCycleColors('hollvania', 'fall'), CYCLE_STATE_COLORS.hollvania.autumn);
});

test('cycle foregrounds keep every card and badge at AA contrast', () => {
  for (const { key, entry } of allPaletteEntries()) {
    for (const part of ['bg', 'badge']) {
      for (const theme of ['light', 'dark']) {
        const background = entry[part][theme];
        const foreground = cycleForegroundFor(background);
        const ratio = contrastRatio(foreground, background);
        assert.ok(ratio >= 4.5, `${key}.${part}.${theme} contrast ${ratio}`);
      }
    }
  }
  assert.equal(cycleForegroundFor('#e5e7eb'), '#1c2429');
  assert.equal(cycleForegroundFor('#374151'), '#f6f3ec');
});

test('cycle style variables cover current and next backgrounds, foregrounds, and badges', () => {
  const current = resolveCycleColors('cetus', 'day', 'current');
  const next = resolveCycleColors('cetus', 'night', 'next');
  assert.deepEqual(cycleStyleVariables(current, next), {
    '--cycle-current-bg-light': '#e5e7eb',
    '--cycle-current-bg-dark': '#5b6b7d',
    '--cycle-current-fg-light': '#1c2429',
    '--cycle-current-fg-dark': '#f6f3ec',
    '--cycle-current-badge-light': '#475569',
    '--cycle-current-badge-dark': '#dbeafe',
    '--cycle-current-badge-fg-light': '#f6f3ec',
    '--cycle-current-badge-fg-dark': '#1c2429',
    '--cycle-next-bg-light': '#374151',
    '--cycle-next-bg-dark': '#283750',
    '--cycle-next-fg-light': '#f6f3ec',
    '--cycle-next-fg-dark': '#f6f3ec',
    '--cycle-next-badge-light': '#c7d2fe',
    '--cycle-next-badge-dark': '#a5b4fc',
    '--cycle-next-badge-fg-light': '#1c2429',
    '--cycle-next-badge-fg-dark': '#1c2429',
  });
  const onlyCurrent = cycleStyleVariables(current);
  assert.equal(Object.hasOwn(onlyCurrent, '--cycle-next-bg-light'), false);
});
