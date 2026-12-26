import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createGame, previewDuelAction, previewWindAndFire } from '@bawang-dalu/core-sim';

test('v3 fire and wind previews expose deterministic HUD data without sampling randomness', () => {
  const state = createGame('modernized', 14, { scenarioId: 'national-campaign', ruleset: 'v3-p1' });
  const preview = previewWindAndFire(state);
  assert.equal(preview.effectiveWind, null);
  assert.equal(preview.activeFires.length, 0);
  assert.equal(preview.projectedNextSupplyCost, 0);
});

test('v3 battle UI carries per-tile fire state and tactical command controls', () => {
  const source = readFileSync(new URL('../../src/BattleView.tsx', import.meta.url), 'utf8');
  for (const id of ['wind-now', 'wind-next', 'supply-left', 'supply-next-cost', 'fire-risk-attacker', 'fire-risk-defender', 'action-wind', 'action-water-quench', 'action-douse', 'data-fuel=', 'data-effective-fuel=', 'data-state=', 'data-ttl=', 'skip-fx', 'melee-stage']) assert.ok(source.includes(id), `${id} should be wired into the battle view`);
  assert.match(source, /isGate && gate && gate\.gateHp > 0 && <span className="tile-caption"/);
  assert.match(source, /intent === 'water-quench' \? view\.waterQuenchTiles/);
  assert.match(source, /intent === 'douse' \? view\.douseTiles/);
  const canvas = readFileSync(new URL('../../src/GameCanvas.tsx', import.meta.url), 'utf8');
  assert.match(canvas, /selectable\.has\(pointKey\(tile\)\)/);
  assert.match(canvas, /ctx\.translate\(x2, y2\)/);
  const panel = readFileSync(new URL('../../src/StrategicPanel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /battle-map-preview-\$\{formationTarget\.id\}/);
});

test('duel preview only permits an action during an active duel and keeps the UI skip separate', () => {
  const state = createGame('modernized', 7, { scenarioId: 'national-campaign', ruleset: 'v3-p1' });
  assert.equal(previewDuelAction(state, 'steady').valid, false);
  const source = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
  assert.match(source, /data-testid="skip-fx"/);
  assert.match(source, /data-testid="duel-resolve-rest"/);
  assert.match(source, /data-testid="duel-resolve-confirm"/);
});

test('v3 trait descriptions match commerce and adjacent commander rules', () => {
  const labels = readFileSync(new URL('../../src/labels.ts', import.meta.url), 'utf8');
  assert.match(labels, /statecraft: '每月首次亲自发展商贸，额外 \+2/);
  assert.doesNotMatch(labels, /statecraft: '[^']*季收/);
  assert.match(labels, /'tiger-guard': '相邻己方主将每战首次受普击/);
});
