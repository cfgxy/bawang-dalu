import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createGame, previewDuelAction, previewWindAndFire } from '@bawang-dalu/core-sim';
import { reasonLabel } from '../../build/test/labels.js';
import { buildCombatSequence } from '../../build/test/combatSequence.js';

test('combat sequence keeps Chinese tactic names, post-action stamina, counter damage and final gate state', () => {
  const beforeBattle = { width: 11, height: 8, units: [{ id: 'a', officerId: 'oa', x: 1, y: 2, troops: 1000, stamina: 70 }, { id: 'd', officerId: 'od', x: 3, y: 2, troops: 200, stamina: 60, morale: 74 }], gates: [{ x: 4, y: 2, gateHp: 20, maxGateHp: 20 }], traitTriggers: {} };
  const afterBattle = { ...beforeBattle, units: [{ ...beforeBattle.units[0], troops: 860, stamina: 42 }, { ...beforeBattle.units[1], troops: 0, morale: 55 }], gates: [{ x: 4, y: 2, gateHp: 0, maxGateHp: 20 }], traitTriggers: { oa: ['red-flame'] } };
  const previous = { state: { battle: beforeBattle, tactics: [{ id: 'tactic-fire', name: '烽火' }], officers: [{ id: 'oa', name: '周瑜', troopType: 'naval' }, { id: 'od', name: '曹仁', troopType: 'guard' }] }, eventLog: [] };
  const next = { state: { battle: afterBattle, tactics: previous.state.tactics, officers: previous.state.officers }, eventLog: [{ type: 'event-attack-resolve', damage: 200, success: true, chainAssists: ['d'] }] };
  const sequence = buildCombatSequence(previous, next, { type: 'battleAttack', attackerUnitId: 'a', defenderUnitId: 'gate:4,2' }, '1x');
  assert.equal(sequence.cols, 11); assert.equal(sequence.rows, 8);
  assert.equal(sequence.gateBroken, true); assert.equal(sequence.counterDamage, 140); assert.equal(sequence.moraleDelta, 0);
  assert.equal(sequence.staminaAfter, 42); assert.equal(sequence.isFinalBlow, false); assert.deepEqual(sequence.triggeredTraits, ['赤焰']);
  const unitAttack = buildCombatSequence(previous, next, { type: 'battleAttack', attackerUnitId: 'a', defenderUnitId: 'd' }, '1x');
  assert.equal(unitAttack.moraleDelta, -19); assert.equal(unitAttack.counterDamage, 140);
  const final = buildCombatSequence(previous, { state: { battle: null, tactics: previous.state.tactics, officers: previous.state.officers }, eventLog: next.eventLog }, { type: 'battleAttack', attackerUnitId: 'a', defenderUnitId: 'd' }, '1x');
  assert.equal(final.isFinalBlow, true); assert.ok(final.finalBattleSnapshot);
  const tacticNext = { state: { battle: { ...afterBattle, gates: beforeBattle.gates, units: [{ ...afterBattle.units[0], stamina: 31 }, afterBattle.units[1]] }, tactics: previous.state.tactics, officers: previous.state.officers }, eventLog: [{ type: 'event-tactic-resolve', damage: 44, success: false }] };
  const failed = buildCombatSequence(previous, tacticNext, { type: 'battleUseTactic', unitId: 'a', targetUnitId: 'd', tacticId: 'tactic-fire' }, '2x');
  assert.equal(failed.tacticName, '烽火'); assert.equal(failed.staminaAfter, 31); assert.match(failed.text, /烽火 · 计未成 · 尚余体力 31/);
});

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
  assert.match(app, /onDismissFeedback/);
  assert.doesNotMatch(source, /setAttribute\('data-phase', 'settled'\)/);
  assert.match(source, /event\.key !== 'Escape'/);
  assert.match(source, /if \(sequence\) \{ event\.preventDefault\(\); event\.stopImmediatePropagation\(\); dismissSequence\(\); \}/);
  const menuForecast = readFileSync(new URL('../../src/BattleFloatMenu.tsx', import.meta.url), 'utf8');
  assert.match(menuForecast, /previewTacticForecast/);
  assert.ok(menuForecast.includes('目标{valid.length}'));
  assert.match(menuForecast, /必中 100%/);
  assert.match(menuForecast, /命中 \$\{minChance\}%/);
  assert.doesNotMatch(menuForecast, /命中 \$\{range\}/);
  assert.match(source, /tacticForecast\?\.factors\.map/);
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
