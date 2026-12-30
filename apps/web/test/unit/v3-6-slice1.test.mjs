import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
test('dashboard prisoner filtering requires captured status and shows the three explicit actions with chance', () => {
  const dashboard = source('../../src/Dashboard.tsx');
  assert.match(dashboard, /some\(\(officer\) => officer\.captorFactionId === player\.id && officer\.status === 'captured'\)/);
  assert.match(dashboard, /label="劝降登庸"/);
  assert.match(dashboard, /label="释放"/);
  assert.match(dashboard, /label="遣散"/);
  assert.match(dashboard, /成功概率 \{percentage\(preview\.successProbability\)\}/);
});

test('city personnel shortcuts are hidden without prisoners and expose badge, persuade, release, and dismiss actions', () => {
  const tabs = source('../../src/CityCommandTabs.tsx');
  assert.match(tabs, /officer\.status === 'captured' && officer\.captorFactionId === factionId\)\.length > 0/);
  assert.match(tabs, /className="count-badge"/);
  assert.match(tabs, /劝降登庸/);
  assert.match(tabs, /action-release-prisoner-/);
  assert.match(tabs, /action-dismiss-prisoner-/);
});
