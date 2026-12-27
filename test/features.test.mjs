import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES, featureByPath, featureById } from '../public/js/features.js';

test('worldstate uses the live feature id and route path', () => {
  const feature = featureByPath('live');
  assert.ok(feature);
  assert.equal(feature.id, 'live');
  assert.equal(featureById('live').path, 'live');
  assert.equal(featureByPath('live'), feature);
  assert.equal(featureById('live'), feature);
});

test('glyph archive is an available feature route', () => {
  const feature = featureByPath('glyphs');
  assert.ok(feature);
  assert.equal(feature.id, 'glyphs');
  assert.equal(feature.available, true);
  assert.equal(featureById('glyphs'), feature);
});

test('KIM messenger is available at the kim route', () => {
  const feature = featureByPath('kim');
  assert.ok(feature);
  assert.equal(feature.id, 'kim');
  assert.equal(feature.available, true);
  assert.equal(featureById('kim'), feature);
  assert.equal(featureByPath('messenger'), null);
});

test('Market is an available feature route immediately after the Riven calculator', () => {
  const feature = featureByPath('market');
  assert.ok(feature);
  assert.equal(feature.id, 'market');
  assert.equal(feature.available, true);
  assert.equal(featureById('market'), feature);
  const available = FEATURES.filter((feature) => feature.available).map((feature) => feature.id);
  assert.equal(available.indexOf('market'), available.indexOf('riven') + 1);
});

test('drop table follows Market in shared navigation order', () => {
  const available = FEATURES.filter((feature) => feature.available).map((feature) => feature.id);
  assert.equal(available.indexOf('drops'), available.indexOf('market') + 1);
});
