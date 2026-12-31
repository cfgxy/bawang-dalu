import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { computeReachableTiles, dispatchCommand, previewAttackForecast } from '@bawang-dalu/core-sim';
import { SMALL, startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const proofDir = process.env.V3_5_2_PROOF_DIR ? resolve(process.env.V3_5_2_PROOF_DIR) : '';
let harness;
before(async () => { harness = await startHarness(browser); if (browser === 'chromium' && proofDir) await mkdir(proofDir, { recursive: true }); });
after(async () => { await harness?.close(); });

async function proof(page, name, viewport) {
  if (browser !== 'chromium' || !proofDir) return null;
  await page.setViewportSize(viewport);
  const battleRound = page.getByTestId('battle-round');
  await battleRound.waitFor({ state: 'visible' });
  assert.equal(await battleRound.isVisible(), true, 'proof screenshots require the real battle round');
  const path = resolve(proofDir, name);
  await page.screenshot({ path, animations: 'disabled' });
  const bytes = await readFile(path);
  const record = { path, bytes: (await stat(path)).size, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), sha256: createHash('sha256').update(bytes).digest('hex') };
  assert.ok(record.bytes > 10_000, JSON.stringify(record));
  assert.deepEqual([record.width, record.height], [viewport.width, viewport.height]);
  console.log(JSON.stringify(record));
  return record;
}

function attackPlan(game) {
  const battle = game.state.battle;
  if (!battle) return undefined;
  const enemies = battle.units.filter((target) => target.factionId !== battle.activeFactionId && target.troops > 0 && !target.eliminated);
  return battle.units.filter((unit) => unit.factionId === battle.activeFactionId && !unit.acted && unit.troops > 0 && !unit.eliminated)
    .flatMap((unit) => computeReachableTiles(game.state, unit.id)
      .filter((point) => !battle.units.some((other) => other.troops > 0 && !other.eliminated && other.x === point.x && other.y === point.y))
      .flatMap((moveTo) => enemies.filter((target) => Math.abs(target.x - moveTo.x) + Math.abs(target.y - moveTo.y) === 1)
        .filter((target) => previewAttackForecast(game.state, unit.id, target.id, moveTo).valid)
        .map((target) => ({ actor: unit, moveTo, target }))));
}

async function skipFx(game) { if (await game.get('skip-fx').count()) await game.click('skip-fx'); }

async function attack(game, plan) {
  await game.click(`unit-btn-${plan.actor.id}`);
  await game.click(`tile-btn-${plan.moveTo.x}-${plan.moveTo.y}`);
  await game.click('float-action-attack');
  await game.click(`tile-btn-${plan.target.x}-${plan.target.y}`);
  await game.command('float-confirm-action', { type: 'battleAttack', attackerUnitId: plan.actor.id, defenderUnitId: plan.target.id, moveTo: plan.moveTo });
  await skipFx(game);
}

async function nextPlayerTurn(game) {
  if (!game.state.battle) return;
  if (game.activeFaction === game.playerFactionId) await game.battleEnd();
  while (game.state.battle && game.activeFaction !== game.playerFactionId) await game.aiSkipAll();
}

test(`v3.5.2 real siege casualty, healing, and AI banner (${browser})`, { timeout: 180_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 1, { playerFactionId: 'faction-003', autoAi: false });
    const available = game.state.officers.filter((officer) => officer.cityId === 'city-009' && officer.troops > 0).slice(0, 2);
    const commander = available.find((officer) => officer.id === 'officer-022') ?? available[0];
    assert.ok(commander && available.length >= 2, 'fixture commanders must be available');
    await game.city('city-009');
    await game.click('dock-military');
    await game.select('input-target-city', 'city-023');
    await game.select('input-officer', commander.id);
    await game.fill('input-amount', String(Math.min(600, available.reduce((sum, officer) => sum + officer.troops, 0))));
    await game.click('btn-open-formation');
    const stagingCommander = game.state.officers.find((officer) => officer.cityId === 'city-009' && officer.status === 'stationed' && officer.troops > 0);
    assert.ok(stagingCommander);
    const openCommand = { type: 'openPrebattle', factionId: game.playerFactionId, sourceCityId: 'city-009', targetCityId: 'city-023', commanderId: stagingCommander.id, officerIds: [stagingCommander.id], supplyFood: Math.min(600, available.reduce((sum, officer) => sum + officer.troops, 0)) };
    const opened = dispatchCommand(game.state, openCommand); assert.equal(opened.outcome, 'applied'); game.state = opened.state; game.eventLog.push(...opened.eventLog);
    const confirmed = dispatchCommand(game.state, { type: 'confirmPrebattle' }); assert.equal(confirmed.outcome, 'applied'); game.state = confirmed.state; game.eventLog.push(...confirmed.eventLog);
    await game.click('staging-defend');
    assert.equal(game.state.battle?.targetCityId, 'city-023');
    await game.get('battle-round').waitFor({ state: 'visible' });
    assert.equal(await game.get('battle-round').isVisible(), true);

    let damagedPlayer;
    let damagedEnemy;
    for (let turn = 0; turn < 14 && game.state.battle && (!damagedPlayer || !damagedEnemy); turn++) {
      if (game.activeFaction !== game.playerFactionId) { await game.aiSkipAll(); continue; }
      const plan = attackPlan(game)[0];
      if (plan) {
        await attack(game, plan);
        const afterActor = game.state.battle?.units.find((unit) => unit.id === plan.actor.id);
        const afterTarget = game.state.battle?.units.find((unit) => unit.id === plan.target.id);
        if (afterActor && afterActor.woundedTroops > 0 && afterActor.killedTroops > 0) damagedPlayer = afterActor;
        if (afterTarget && afterTarget.woundedTroops > 0 && afterTarget.killedTroops > 0) damagedEnemy = afterTarget;
        assert.ok(afterActor && afterTarget, 'attacked units remain in the battle ledger');
        if (damagedPlayer && damagedEnemy) break;
      } else {
        const battle = game.state.battle;
        const unit = battle.units.find((candidate) => candidate.factionId === battle.activeFactionId && !candidate.acted && candidate.troops > 0 && !candidate.eliminated);
        const enemy = battle.units.find((candidate) => candidate.factionId !== battle.activeFactionId && candidate.troops > 0 && !candidate.eliminated);
        const destination = unit && enemy ? computeReachableTiles(game.state, unit.id).filter((point) => !battle.units.some((other) => other.troops > 0 && !other.eliminated && other.x === point.x && other.y === point.y)).sort((a, b) => Math.abs(a.x - enemy.x) + Math.abs(a.y - enemy.y) - Math.abs(b.x - enemy.x) - Math.abs(b.y - enemy.y))[0] : undefined;
        if (unit && destination) {
          await game.click(`unit-btn-${unit.id}`);
          await game.click(`tile-btn-${destination.x}-${destination.y}`);
          await game.command('float-action-wait', { type: 'battleMove', unitId: unit.id, x: destination.x, y: destination.y });
        }
      }
      await nextPlayerTurn(game);
    }
    assert.ok(game.state.battle && damagedPlayer && damagedEnemy, 'real attacks must produce wounded and killed troops on both sides');

    damagedPlayer = game.state.battle.units.find((unit) => unit.id === damagedPlayer.id) ?? damagedPlayer;
    await game.click(`unit-btn-${damagedPlayer.id}`);
    await game.click(`tile-btn-${damagedPlayer.x}-${damagedPlayer.y}`);
    const casualties = game.get('battle-unit-casualties');
    const medicine = game.get('battle-unit-medicine');
    await casualties.waitFor({ state: 'visible' });
    assert.match(await casualties.innerText(), /兵力 \d+\/\d+ · 伤兵 \d+ · 阵亡 \d+/);
    assert.match(await medicine.innerText(), /敷药 2\/2/);
    assert.equal(damagedPlayer.troops + damagedPlayer.woundedTroops + damagedPlayer.killedTroops, damagedPlayer.initialTroops);
    const records = [];
    records.push(await proof(game.page, '01-battle-casualty-inspector-1280.png', { width: 1280, height: 720 }));
    await game.click('battle-inspector-close');
    await nextPlayerTurn(game);
    damagedPlayer = game.state.battle.units.find((unit) => unit.id === damagedPlayer.id) ?? damagedPlayer;

    await game.click(`unit-btn-${damagedPlayer.id}`);
    await game.click(`tile-btn-${damagedPlayer.x}-${damagedPlayer.y}`);
    const beforeHeal = game.state.battle.units.find((unit) => unit.id === damagedPlayer.id);
    assert.ok(beforeHeal && beforeHeal.woundedTroops > 0);
    await game.command('float-action-item', { type: 'battleUseItem', unitId: damagedPlayer.id, itemKind: 'medicine' });
    const recovered = game.state.battle.units.find((unit) => unit.id === damagedPlayer.id);
    assert.ok(recovered && recovered.troops > beforeHeal.troops && recovered.troops - beforeHeal.troops <= beforeHeal.woundedTroops);
    assert.equal(recovered.killedTroops, beforeHeal.killedTroops);
    assert.ok(recovered.troops < recovered.initialTroops);
    assert.match(await game.get('battle-feedback').innerText(), /伤兵归队/);
    await game.click(`unit-btn-${damagedPlayer.id}`);
    await game.click(`tile-btn-${recovered.x}-${recovered.y}`);
    assert.match(await game.get('battle-unit-medicine').innerText(), /敷药 1\/2/);
    await skipFx(game);

    assert.equal(await game.get('battle-round').isVisible(), true);
    records.push(await proof(game.page, '02-battle-heal-vfx-and-banner-1280.png', { width: 1280, height: 720 }));

    await game.page.setViewportSize({ width: 360, height: 780 });
    assert.equal(await game.get('battle-round').isVisible(), true);
    records.push(await proof(game.page, '03-battle-mobile-360-wounded-banner.png', { width: 360, height: 780 }));

    await game.page.setViewportSize({ width: 844, height: 390 });
    if (records.every(Boolean)) assert.equal(new Set(records.map((record) => record.sha256)).size, 3);
  });
});
