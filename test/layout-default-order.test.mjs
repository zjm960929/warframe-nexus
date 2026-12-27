import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../public/js/pages/live.js', import.meta.url), 'utf8');

function arrayBlock(name) {
  const match = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\n\\];`).exec(source);
  assert.ok(match, `${name} should exist`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
}

test('Clan Weekly Initiative follows Temporal Archimedea in the default layout', () => {
  const layout = arrayBlock('DEFAULT_LAYOUT');
  assert.equal(layout.indexOf('clanWeekly'), layout.indexOf('archimedeaTemporal') + 1);
  assert.equal(layout[layout.indexOf('clanWeekly') + 1], 'steelPathShop');
});

test('saved v14 default layouts migrate to the v15 Clan Weekly Initiative position', () => {
  assert.match(source, /const LAYOUT_VERSION = '15';/);
  const previous = arrayBlock('PREVIOUS_DEFAULT_LAYOUT_V14');
  const current = arrayBlock('DEFAULT_LAYOUT');
  assert.equal(previous.indexOf('clanWeekly'), previous.indexOf('archon') + 1);
  assert.notDeepEqual(previous, current);
  assert.match(source, /const knownDefaults = \[\s*PREVIOUS_DEFAULT_LAYOUT_V14,/);
});
