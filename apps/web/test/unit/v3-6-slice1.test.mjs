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

test('strategic prisoner action exposes persuade, release, and dismiss commands in the focused view', () => {
  const panel = source('../../src/StrategicPanel.tsx');
  assert.match(panel, /action === 'prisoners'/);
  assert.match(panel, /action-persuade-prisoner-/);
  assert.match(panel, /action-release-prisoner-/);
  assert.match(panel, /action-dismiss-prisoner-/);
});
