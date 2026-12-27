import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clanWeeklyRewardPercents } from '../public/js/clan-weekly.js';

const locales = Object.fromEntries(
  ['en', 'zh-CN'].map((locale) => [
    locale,
    JSON.parse(readFileSync(new URL(`../public/locales/${locale}.json`, import.meta.url), 'utf8')),
  ]),
);

test('Clan weekly vault thresholds display as 25%, 50%, 75% and 100%', () => {
  const rewards = [500, 1000, 1500, 2000].map((pointsRequired) => ({ pointsRequired }));
  assert.deepEqual(clanWeeklyRewardPercents(rewards), [25, 50, 75, 100]);
});

test('Clan weekly progress percentages tolerate missing or invalid thresholds', () => {
  assert.deepEqual(clanWeeklyRewardPercents([
    { pointsRequired: null },
    { pointsRequired: 0 },
    { pointsRequired: 'not-a-number' },
    { pointsRequired: 2000 },
  ]), [null, null, null, 100]);
  assert.deepEqual(clanWeeklyRewardPercents([]), []);
});

test('Clan Weekly Initiative uses the official name and percentage reward copy', () => {
  assert.equal(locales.en['section.clanWeekly'], 'Clan Weekly Initiative');
  assert.equal(locales.en['section.clanWeekly'], locales.en['todo.clanWeekly']);
  assert.equal(locales['zh-CN']['section.clanWeekly'], '氏族每周倡议');
  assert.equal(locales['zh-CN']['section.clanWeekly'], locales['zh-CN']['todo.clanWeekly']);
  for (const locale of Object.values(locales)) {
    assert.equal(locale['clanWeekly.reward'], '{count} × {item}');
    assert.equal(locale['clanWeekly.weekly'], undefined);
    assert.equal(locale['clanWeekly.updatedAt'], undefined);
  }
});
