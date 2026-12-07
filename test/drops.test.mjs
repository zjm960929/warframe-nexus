import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/drops.json', import.meta.url), 'utf8'));

test('drop table metadata points at the official source', () => {
  assert.equal(data.meta.source, 'https://www.warframe.com/droptables');
  assert.ok(data.meta.items > 2500, `unexpected item count: ${data.meta.items}`);
  assert.ok(data.meta.records > 40000, `unexpected record count: ${data.meta.records}`);
  assert.ok(data.meta.lastUpdate);
});

test('every drop item has at least one valid source', () => {
  for (const item of data.items) {
    assert.ok(item.en, 'item is missing its English name');
    assert.ok(item.zh, `${item.en} is missing its Chinese display name`);
    assert.ok(Array.isArray(item.sources) && item.sources.length > 0, `${item.en} has no sources`);
    for (const source of item.sources) {
      assert.ok(source.source, `${item.en} has a source without a name`);
      assert.ok(Number.isFinite(source.chance) && source.chance > 0 && source.chance <= 100, `${item.en} has an invalid chance`);
      assert.ok(source.category, `${item.en} has a source without a category`);
      assert.ok(source.categoryZh, `${item.en} has a source without a Chinese category`);
      if (source.dropChance != null) {
        assert.ok(source.dropChance > 0, `${item.en} has an invalid drop chance`);
      }
    }
  }
});

test('common items are searchable by English and Chinese names', () => {
  const forma = data.items.find((item) => item.en === 'Forma');
  assert.ok(forma);
  assert.ok(forma.sources.some((source) => source.chance === 100));

  const serration = data.items.find((item) => item.en === 'Serration');
  assert.ok(serration);
  assert.equal(serration.zh, '膛线');
  assert.ok(serration.sources.some((source) => source.source === 'Nauseous Void Shade'));

  const relic = data.items.find((item) => item.en === 'Axi A21 Relic');
  assert.ok(relic);
  assert.equal(relic.zh, '后纪 A21 遗物');

  const chassis = data.items.find((item) => item.en === 'Excalibur Chassis Blueprint');
  assert.ok(chassis);
  assert.equal(chassis.zh, 'Excalibur 机体 蓝图');

  for (const item of data.items.filter((entry) => /blueprint/i.test(entry.en))) {
    assert.ok(item.zh.endsWith(' 蓝图'), `${item.en} has incorrect Blueprint spacing`);
    assert.ok(!item.zh.includes('  '), `${item.en} has repeated spaces`);
  }

  assert.equal(data.items.find((item) => item.en === '100 Endo').zh, '100 内融核心');
  assert.equal(data.items.find((item) => item.en === '10 × Circuits').zh, '10 × 电路');
  assert.equal(data.items.find((item) => item.en === '1500 Credits Cache').zh, '1500 现金匣');
  assert.equal(data.items.find((item) => item.en === '2 × Forma').zh, '2 × Forma');
  assert.ok(
    data.items.filter((item) => /[\u4e00-\u9fff]/.test(item.zh)).length > data.items.length - 15,
    'too many items are missing Chinese names',
  );
});
