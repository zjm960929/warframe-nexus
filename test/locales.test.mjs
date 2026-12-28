import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const readJson = (relative) => JSON.parse(fs.readFileSync(path.join(ROOT, relative), 'utf8'));

const zh = readJson('public/locales/zh-CN.json');
const en = readJson('public/locales/en.json');
const terms = readJson('public/data/terms.zh.json');

test('Chinese and English locale files have the same keys', () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
});

test('locale values are non-empty strings', () => {
  for (const [key, value] of Object.entries(zh)) {
    assert.equal(typeof value, 'string', key);
    assert.ok(value.trim().length > 0, key);
  }
  for (const [key, value] of Object.entries(en)) {
    assert.equal(typeof value, 'string', key);
    assert.ok(value.trim().length > 0, key);
  }
});

test('loading labels use the unified loading text', () => {
  for (const key of ['common.loading', 'live.loading', 'drops.loading']) {
    assert.equal(zh[key], '正在加载数据', key);
    assert.equal(en[key], 'Loading data', key);
  }
});

test('the Chinese navigation trigger uses the concise label', () => {
  assert.equal(zh['nav.menu'], '功能');
  assert.equal(en['nav.menu'], 'Menu');
});

test('Chinese game terms match the current official localization', () => {
  const officialTerms = {
    'alerts.reward': '报酬',
    'archimedea.personal': '个人难度改造',
    'bounty.steel': '钢铁之路',
    'clanWeekly.bonusRegion': '2× 氏族保管库资源加成',
    'drops.columnChance': '掉落率',
    'glyphs.channel.bundle': '商品',
    'glyphs.channel.market': '商店',
    'glyphs.channel.mission': '任务 / 挑战',
    'glyphs.channel.vendor': '集团',
    'glyphs.redeem': '兑换',
    'invasions.reward': '报酬',
    'calendar.type.reward': '报酬',
    'nightwave.daily': '每日挑战',
    'nightwave.ends': '本系列结束',
    'nightwave.season': '系列 {season}',
    'nightwave.weekly': '每周挑战',
    'riven.stat.damageCorpus': '对 Corpus 伤害',
    'riven.stat.damageGrineer': '对 Grineer 伤害',
    'section.fissuresSteel': '虚空裂缝（钢铁之路）',
    'todo.bird3': '鸟三商店：执刑官源力石',
    'todo.circuitSteel': '无尽回廊（钢铁之路）',
    'todo.descendiaSteel': '沉沦之地（钢铁之路）',
    'todo.holdfastsStanding': '坚守者声望',
    'todo.natahgasa': '娜塔喀萨商店',
    'todo.solarisStanding': '索拉里斯联盟声望',
    'todo.steelMeridian': '钢铁防线商店',
  };
  for (const [key, value] of Object.entries(officialTerms)) {
    assert.equal(zh[key], value, key);
  }
});

test('every feature has bilingual card copy and keywords', () => {
  for (const id of ['live', 'arbitration', 'riven', 'market', 'glyphs', 'palette', 'kim', 'drops']) {
    for (const key of ['name', 'desc', 'keywords']) {
      assert.ok(zh[`feature.${id}.${key}`], `zh feature.${id}.${key}`);
      assert.ok(en[`feature.${id}.${key}`], `en feature.${id}.${key}`);
    }
  }
});

test('Market disclosure, copy feedback and filter labels are bilingual', () => {
  for (const key of [
    'nav.market',
    'market.title',
    'market.disclaimer',
    'market.searchPlaceholder',
    'market.copyBuy',
    'market.copySell',
    'market.copySuccess',
    'market.emptyTitle',
    'market.platform.switch',
    'market.crossplayUnavailable',
  ]) {
    assert.ok(zh[key], `zh ${key}`);
    assert.ok(en[key], `en ${key}`);
  }
});

test('term dictionary has the expected core maps', () => {
  for (const key of ['Assassination', 'Capture', 'Defense', 'Excavation', 'Survival', 'Spy', 'Void Cascade']) {
    assert.ok(terms.missionTypes[key], key);
  }
  assert.equal(terms.regions.Earth, '地球');
  assert.equal(terms.regions.Cetus, '希图斯');
  assert.equal(terms.regions['Cambion Drift'], '魔胎之境');
  assert.equal(terms.tiers.Axi, '后纪');
  assert.equal(terms.states.night, '黑夜');
  assert.equal(terms.strings['tenno united alert'], 'Tenno 联合警报');
  assert.equal(terms.strings.fieldron, '电磁力场装置');
  assert.equal(terms.strings['detonite injector'], '爆燃喷射器');
  assert.equal(terms.strings['mutagen mass'], '突变原聚合物');
  assert.equal(terms.conquest.conditions.EMPBlackHole.name, '迷人弧犬');
  assert.equal(terms.bountyTypes['cleanse the land'], '清净之地');
  assert.equal(terms.charMap, undefined);
});

test('term dictionary contains no unresolved placeholder values', () => {
  for (const [key, value] of Object.entries(terms.strings)) {
    assert.equal(typeof value, 'string', key);
    assert.ok(!value.includes('[PH]'), `${key} has a PH placeholder`);
    assert.ok(!/[|<>]/.test(value), `${key} has a placeholder token`);
  }
  for (const [key, value] of Object.entries(terms.internalNames)) {
    assert.equal(typeof value, 'string', key);
    assert.ok(!/[<>]/.test(value), `${key} has unresolved markup`);
  }
});
