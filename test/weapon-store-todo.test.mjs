import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (relativePath) => readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8');

const live = read('public/js/pages/live.js');
const todo = read('public/js/pages/todo.js');
const zhLocale = JSON.parse(read('public/locales/zh-CN.json'));
const enLocale = JSON.parse(read('public/locales/en.json'));

test('worldstate makes both weapon-shop modules completable', () => {
  const block = live.match(/const COMPLETABLE_MODULES = new Set\(\[[\s\S]*?\]\);/)?.[0] ?? '';
  assert.match(block, /'tenetWeapons'/);
  assert.match(block, /'codaWeapons'/);
});

test('Todo adds both weapon shops as limited tasks with their own resets', () => {
  const shops = [
    {
      id: 'tenet-weapons',
      storeKey: 'tenet',
      localeKey: 'todo.tenetWeaponsShop',
      zh: '信条武器商店',
      en: 'Tenet Weapon Shop',
    },
    {
      id: 'coda-weapons',
      storeKey: 'coda',
      localeKey: 'todo.codaWeaponsShop',
      zh: '终幕武器商店',
      en: 'Coda Weapon Shop',
    },
  ];

  for (const shop of shops) {
    const block = todo.match(new RegExp(`add\\(\\{\\s*id: '${shop.id}',[\\s\\S]*?\\n\\s*\\}\\);`))?.[0] ?? '';
    assert.match(block, /type: 'limited'/);
    assert.match(block, new RegExp(`title: i18n\\.t\\('${shop.localeKey}'\\)`));
    assert.match(block, new RegExp(`end: resolveWeaponStoreReset\\('${shop.storeKey}', remoteWeaponStores\\)`));
    assert.equal(zhLocale[shop.localeKey], shop.zh);
    assert.equal(enLocale[shop.localeKey], shop.en);
  }
});
