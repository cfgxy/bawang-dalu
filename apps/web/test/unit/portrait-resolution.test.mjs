import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createGame } from '@bawang-dalu/core-sim';
import { OfficerPortrait, resolvePortraitEntry } from '../../build/test/assets/OfficerPortrait.js';
import { portraitManifest } from '../../build/test/assets/portraitManifest.js';

const render = (officer, props = {}) => renderToStaticMarkup(createElement(OfficerPortrait, { officer, ...props }));

test('the 96 portrait manifest names are unique and all national officers match by exact id and name', () => {
  assert.equal(portraitManifest.length, 96);
  assert.equal(new Set(portraitManifest.map(({ name }) => name)).size, 96);
  const national = createGame('classic', 1, { scenarioId: 'national-campaign' });
  assert.equal(national.officers.length, 96);
  for (const officer of national.officers) {
    const expected = portraitManifest.find(({ id }) => id === officer.id);
    assert.ok(expected, officer.id);
    assert.equal(expected.name, officer.name, officer.id);
    assert.equal(resolvePortraitEntry(officer), expected, officer.id);
    assert.match(render(officer), new RegExp(`data-portrait-src="\\./portraits/${officer.id}\\.webp"`));
  }
  assert.equal(new Set(national.officers.map((officer) => resolvePortraitEntry(officer)?.id)).size, 96);
});

test('national officers resolve the legacy-name manifest entries by exact name', () => {
  const expected = [
    ['曹操', 'officer-001'], ['夏侯惇', 'officer-002'], ['荀彧', 'officer-003'],
    ['郭嘉', 'officer-004'], ['许褚', 'officer-006'], ['刘备', 'officer-051'],
    ['关羽', 'officer-052'], ['张飞', 'officer-053'], ['赵云', 'officer-054'],
    ['简雍', 'officer-056'], ['诸葛亮', 'officer-061'], ['庞统', 'officer-063'],
  ];
  const state = createGame('classic', 1, { scenarioId: 'national-campaign' });
  assert.equal(state.officers.length, 96);
  for (const [name, id] of expected) {
    const officer = state.officers.find((candidate) => candidate.name === name);
    assert.ok(officer, name);
    const entry = resolvePortraitEntry(officer);
    assert.equal(entry?.id, id, name);
    assert.equal(entry?.name, name, name);
    const markup = render(officer, { historical: false });
    assert.match(markup, new RegExp(`data-portrait-src="\\./portraits/${id}\\.webp"`));
    assert.match(markup, new RegExp(`alt="${name}，`));
    assert.match(markup, /data-portrait-mode="webp"/);
  }
});

test('unknown officers render the SVG fallback with stable identifying attributes', () => {
  const officer = { ...createGame('classic', 1).officers[0], id: 'unknown-001', name: '未知将领' };
  assert.equal(resolvePortraitEntry(officer), null);
  const markup = render(officer);
  assert.match(markup, /<svg/);
  assert.match(markup, /data-officer-id="unknown-001"/);
  assert.match(markup, /data-portrait-mode="svg"/);
  assert.match(markup, /aria-label="未知将领肖像"/);
});
