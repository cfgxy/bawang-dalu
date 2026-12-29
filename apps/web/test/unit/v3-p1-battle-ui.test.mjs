import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createGame, previewDuelAction, previewWindAndFire } from '@bawang-dalu/core-sim';
import { reasonLabel } from '../../build/test/labels.js';

test('v3 fire and wind previews expose deterministic HUD data without sampling randomness', () => {
  const state = createGame('modernized', 14);
  const preview = previewWindAndFire(state);
  assert.equal(preview.effectiveWind, null);
  assert.equal(preview.activeFires.length, 0);
  assert.equal(preview.projectedNextSupplyCost, 0);
});

test('battle UI uses a full-stage float menu and move-aware target flow', () => {
  const source = readFileSync(new URL('../../src/BattleView.tsx', import.meta.url), 'utf8');
  for (const id of ['wind-now', 'wind-next', 'supply-left', 'supply-next-cost', 'battle-target-banner', 'battle-float-forecast', 'battle-global-bar', 'battle-unit-inspector', 'battleWait', 'moveTo', 'computeMovementPath', '城门 · 守方攻+10% / 减伤20%', 'melee-stage']) assert.ok(source.includes(id), `${id} should be wired into the battle view`);
  const menu = readFileSync(new URL('../../src/BattleFloatMenu.tsx', import.meta.url), 'utf8');
  for (const id of ['battle-float-menu', 'float-action-attack', 'float-action-tactic', 'float-action-duel', 'float-action-item', 'float-action-extinguish', 'float-action-wait', 'float-action-cancel', 'float-tactic-wind']) assert.ok(menu.includes(id), `${id} should be present in the float menu`);
  assert.match(source, /previewAttackForecast\(state, actor\.id, unitId\)/);
  assert.match(source, /moveTo \? \{ moveTo \} : \{\}/);
  const canvas = readFileSync(new URL('../../src/GameCanvas.tsx', import.meta.url), 'utf8');
  assert.match(canvas, /selectable\.has\(pointKey\(tile\)\)/);
  assert.match(canvas, /ctx\.translate\(x2, y2\)/);
  assert.match(canvas, /overlays\.previewPath/);
  assert.match(canvas, /overlays\.moveTo/);
  const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /battle-fe-layout/);
  assert.doesNotMatch(app, /legacy-battle-panel/);
  const panel = readFileSync(new URL('../../src/FormationDrawer.tsx', import.meta.url), 'utf8');
  assert.match(panel, /battle-map-preview-\$\{target\.id\}/);
});

test('duel preview only permits an action during an active duel and keeps the UI skip separate', () => {
  const state = createGame('modernized', 7);
  assert.equal(previewDuelAction(state, 'steady').valid, false);
  const source = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
  assert.match(source, /data-testid="skip-fx"/);
  assert.match(source, /data-testid="duel-resolve-rest"/);
  assert.match(source, /data-testid="duel-resolve-confirm"/);
});

test('floating combat actions validate real tactic targets and keep soft range separate from selectable targets', () => {
  const source = readFileSync(new URL('../../src/BattleView.tsx', import.meta.url), 'utf8');
  const menu = readFileSync(new URL('../../src/BattleFloatMenu.tsx', import.meta.url), 'utf8');
  assert.match(menu, /const hasTacticTarget = \(tactic: Tactic\) => tactic\.id === 'tactic-fire'/);
  assert.match(menu, /targetPoint: \{ x: tile\.x, y: tile\.y \}/);
  assert.match(menu, /targetUnitId: unit\.id/);
  assert.match(menu, /reasonLabel/);
  assert.doesNotMatch(menu, /preview\?\.reason|\{check\.reason\}/);
  assert.match(menu, /float-action-tactic[\s\S]*tactics\.some\(hasTacticTarget\)/);
  assert.match(source, /if \(playerPreview\(session, \{ type: 'battleUseTactic'[\s\S]*targetSet\.add\(pointKey\(tile\)\)/);
  assert.match(source, /previewAttackForecast\(state, actor\.id, id, moveTo \?\? undefined\)\.valid/);
});

test('all command refusal reasons are localized and Chinese reasons pass through unchanged', () => {
  const reasons = new Set();
  for (const name of ['battle', 'strategic', 'v3Fire', 'v3Previews']) {
    const source = readFileSync(new URL(`../../../../packages/core-sim/src/${name}.ts`, import.meta.url), 'utf8');
    const file = ts.createSourceFile(`${name}.ts`, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'illegal') {
        const reason = node.arguments[1];
        if (reason && ts.isStringLiteral(reason)) reasons.add(reason.text);
      }
      if (ts.isReturnStatement(node) && node.expression) {
        if (ts.isStringLiteral(node.expression)) reasons.add(node.expression.text);
        if (ts.isObjectLiteralExpression(node.expression)) {
          for (const property of node.expression.properties) {
            if (ts.isPropertyAssignment(property) && property.name.getText(file).replaceAll(/["']/g, '') === 'reason' && ts.isStringLiteral(property.initializer)) reasons.add(property.initializer.text);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  const englishReasons = [...reasons].filter((reason) => /[a-z]/i.test(reason) && !/[\u4e00-\u9fff]/.test(reason));
  assert.ok(englishReasons.length > 0, 'reason extraction should find command refusals');
  for (const reason of englishReasons) assert.notEqual(reasonLabel(reason), '此命令不符合当前规则。', `${reason} needs a specific Chinese label`);
  for (const reason of ['当前没有可攻击目标', '城门有守将驻守，须先击退守将']) assert.equal(reasonLabel(reason), reason);
});

test('v3 trait descriptions match commerce and adjacent commander rules', () => {
  const labels = readFileSync(new URL('../../src/labels.ts', import.meta.url), 'utf8');
  assert.match(labels, /statecraft: '每月首次亲自发展商贸，额外 \+2/);
  assert.doesNotMatch(labels, /statecraft: '[^']*季收/);
  assert.match(labels, /'tiger-guard': '相邻己方主将每战首次受普击/);
});
