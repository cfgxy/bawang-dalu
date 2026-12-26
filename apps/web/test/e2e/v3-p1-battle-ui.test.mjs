import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';
import { computeReachableTiles, previewCommand } from '@bawang-dalu/core-sim';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

test(`v3-p1 battle canvas fire metadata and wind controls (${browser})`, async (t) => {
  const configuredDir = process.env.V3_P1_PROOF_DIR ?? process.env.V3_STRATEGIC_PROOF_DIR;
  const keep = Boolean(configuredDir);
  const proofDir = configuredDir ? resolve(configuredDir) : await mkdtemp(join(tmpdir(), 'v3-p1-battle-'));
  await mkdir(proofDir, { recursive: true });
  try {
    const shot = join(proofDir, '03-v3-battle-chaisang-fire-1280.png');
    const enterBattle = async (game, officerId, multi = false, targetCityId = 'city-012') => {
      await game.start('modernized', 2, { scenarioId: 'national-campaign', playerFactionId: 'faction-003', ruleset: 'v3-p1', autoAi: true });
      await game.city('city-009');
      await game.click('dock-military');
      await game.select('input-target-city', targetCityId);
      await game.select('input-officer', officerId);
      await game.fill('input-amount', '100');
      await game.click('btn-open-formation');
      assert.equal(await game.get('formation-drawer').isVisible(), true);
      const preview = game.get(`battle-map-preview-${targetCityId}`);
      assert.equal(await preview.count(), 1, `formation preview count; target=${await game.get('input-target-city').inputValue()} rules=${await game.page.locator('.shell').getAttribute('data-ruleset')} scenario=${await game.page.locator('.shell').getAttribute('data-scenario')}`);
      assert.equal(await preview.isVisible(), true);
      const previewPixels = await preview.evaluate((canvas) => {
        const ctx = canvas.getContext('2d');
        return [...ctx.getImageData(0, 0, canvas.width, canvas.height).data].filter((value, index) => index % 4 !== 3 && value !== 0).length;
      });
      assert.ok(previewPixels > 1000, `formation map should contain painted terrain (${previewPixels})`);
      const slots = game.page.locator('[data-testid^="formation-slot-"] input');
      const available = game.state.officers.filter((officer) => officer.cityId === 'city-009' && officer.troops > 0);
      const selectedIds = multi ? available.slice(0, 5).map(({ id }) => id) : [officerId];
      for (let index = 0; index < await slots.count(); index++) {
        const label = await game.get(`formation-slot-${index}`).innerText();
        const officer = available.find((item) => label.startsWith(item.name));
        const shouldCheck = Boolean(officer && selectedIds.includes(officer.id));
        if (shouldCheck && !await slots.nth(index).isChecked()) await slots.nth(index).check();
        if (!shouldCheck && await slots.nth(index).isChecked()) await slots.nth(index).uncheck();
      }
      await game.click(`formation-commander-${officerId}`);
      await game.command('formation-confirm', { type: 'dispatchExpedition', factionId: game.playerFactionId, sourceCityId: 'city-009', targetCityId, commanderId: officerId, officerIds: selectedIds, supplyFood: 100 });
    };
    const approachEnemy = async (game, desired = 'attack') => {
      for (let attempt = 0; attempt < 12; attempt++) {
        const battle = game.state.battle;
        assert.ok(battle, 'battle should remain active while approaching');
        const own = battle.units.find((unit) => unit.factionId === battle.activeFactionId && !unit.acted && unit.troops > 0);
        const enemies = battle.units.filter((unit) => unit.factionId && unit.factionId !== battle.activeFactionId && unit.troops > 0);
        assert.ok(own && enemies.length, 'approach requires live opposing units');
        const target = enemies.find((enemy) => previewCommand(game.state, desired === 'duel'
          ? { type: 'battleChallengeDuel', challengerUnitId: own.id, challengedUnitId: enemy.id }
          : { type: 'battleAttack', attackerUnitId: own.id, defenderUnitId: enemy.id }).valid);
        if (target) return { own, target };
        const points = computeReachableTiles(game.state, own.id);
        const point = points.map((candidate) => ({ candidate, distance: Math.min(...enemies.map((enemy) => Math.abs(enemy.x - candidate.x) + Math.abs(enemy.y - candidate.y))) }))
          .sort((a, b) => a.distance - b.distance)[0]?.candidate;
        assert.ok(point, 'approaching unit should have a reachable tile');
        await game.click(`unit-btn-${own.id}`);
        await game.click('battle-mode-move');
        await game.command(`tile-btn-${point.x}-${point.y}`, { type: 'battleMove', unitId: own.id, x: point.x, y: point.y });
        await game.command('battle-action-end-turn', { type: 'battleEndTurn' });
      }
      assert.fail(`could not approach a valid ${desired} target: ${JSON.stringify(game.state.battle?.units)}`);
    };
    await harness.run(t, SMALL, async (game) => {
      await enterBattle(game, 'officer-021');
      assert.equal(await game.get('battle-map-city-012').isVisible(), true);
      const water = game.state.battle.tiles.map((candidate) => ({ candidate, command: { type: 'battleQuenchWater', unitId: game.state.battle.units[0].id, x: candidate.x, y: candidate.y } }))
        .find(({ command }) => previewCommand(game.state, command).valid);
      assert.ok(water, 'seed 2 should allow prewetting a dry target tile');
      await game.click('action-water-quench');
      assert.equal(await game.attr('action-water-quench', 'aria-pressed'), 'true');
      await game.click(`tile-btn-${water.candidate.x}-${water.candidate.y}`);
      assert.equal(await game.attr(`tile-btn-${water.candidate.x}-${water.candidate.y}`, 'data-state'), 'wet');
      assert.equal(await game.attr(`tile-btn-${water.candidate.x}-${water.candidate.y}`, 'data-effective-fuel'), '0');
    });
    await harness.run(t, SMALL, async (game) => {
      await enterBattle(game, 'officer-022');
      await game.page.setViewportSize({ width: 844, height: 390 });
      const readyUnit = game.state.battle.units.find((unit) => unit.factionId === game.state.battle.activeFactionId && !unit.acted && unit.troops > 0);
      assert.ok(readyUnit, 'a ready unit should be available for compact tile confirmation');
      const move = game.state.battle.tiles.map((candidate) => ({ candidate, command: { type: 'battleMove', unitId: readyUnit.id, x: candidate.x, y: candidate.y } }))
        .find(({ command }) => previewCommand(game.state, command).valid);
      assert.ok(move, 'compact viewport should have one reachable tile for confirmation');
      await game.click('battle-mode-move');
      await game.click(`tile-btn-${move.candidate.x}-${move.candidate.y}`);
      assert.equal(await game.get('battle-tile-confirm').isVisible(), true);
      const confirmBox = await game.get('battle-tile-confirm').getByRole('button', { name: `确认（${move.candidate.x},${move.candidate.y}）` }).boundingBox();
      assert.ok(confirmBox && confirmBox.height >= 44, `compact confirmation touch target ${JSON.stringify(confirmBox)}`);
      await game.get('battle-tile-confirm').getByRole('button', { name: '取消' }).click();
    });
    await harness.run(t, SMALL, async (game) => {
      await enterBattle(game, 'officer-022', true);
      assert.equal(await game.get('battle-map-city-012').isVisible(), true);
      assert.match(await game.text('battle-map-template'), /一城一图 · 柴桑/);
      assert.equal(await game.get('battle-board-9x7').locator('button').count(), 63);
      assert.ok(await game.page.locator('[data-testid^="unit-btn-"]').count() >= 2, 'multi-officer expedition should show at least two units');
      const unitListBox = await game.page.locator('.unit-list').boundingBox();
      assert.ok(unitListBox && unitListBox.height >= 80, `unit list height ${JSON.stringify(unitListBox)}`);
      for (const id of ['wind-now', 'wind-next', 'supply-left', 'supply-next-cost', 'fire-risk-attacker', 'fire-risk-defender', 'action-wind', 'action-water-quench', 'action-douse']) assert.equal(await game.get(id).isVisible(), true, id);
      const boardBox = await game.get('battle-map-city-012').boundingBox();
      const inspectorBox = await game.get('inspector-panel').boundingBox();
      assert.ok(boardBox.x + boardBox.width <= inspectorBox.x + 1, `board right ${boardBox.x + boardBox.width} overlaps inspector x ${inspectorBox.x}`);
      for (const id of ['action-water-quench', 'action-douse']) {
        const box = await game.get(id).boundingBox();
        assert.ok(box.y + box.height <= await game.page.evaluate(() => innerHeight), `${id} must fit in viewport`);
      }
      assert.equal(await game.get('battle-gate-hp').count(), 0, 'Chaisang has no gate durability summary');
      assert.equal(await game.page.locator('.tile-caption').count(), 0, 'no gate captions on Chaisang map');
      assert.ok((await game.get('wind-override').count()) <= 1);
      const tile = game.get('tile-btn-2-3');
      assert.equal(await tile.getAttribute('data-fuel') !== null, true);
      assert.equal(await tile.getAttribute('data-state') !== null, true);
      await game.select('battle-input-tactic', 'tactic-fire');
      await game.click('battle-preview-tactic');
      const fireUnit = game.state.battle.units.find((unit) => unit.officerId === 'officer-022' && unit.factionId === game.state.battle.activeFactionId && !unit.acted && unit.troops > 0);
      assert.ok(fireUnit, `fire commander available: ${JSON.stringify(game.state.battle.units)}`);
      await game.click(`unit-btn-${fireUnit.id}`);
      const fire = fireUnit && game.state.battle.tiles.map((candidate) => ({ candidate, command: { type: 'battleUseTactic', unitId: fireUnit.id, tacticId: 'tactic-fire', targetPoint: { x: candidate.x, y: candidate.y } } }))
        .find(({ command }) => previewCommand(game.state, command).valid);
      assert.ok(fire, `fire target available; units=${JSON.stringify(game.state.battle.units)} learned=${JSON.stringify(game.state.officers.find(({ id }) => id === fireUnit?.officerId)?.tacticIds)}`);
      await game.command(`tile-btn-${fire.candidate.x}-${fire.candidate.y}`, fire.command);
      assert.equal(await game.page.locator('[data-testid^="tile-btn-"][data-state="burning"]').count() > 0, true, 'seed 2 fire tactic should start a fire on a legal target');
      assert.ok((await game.get('wind-override').count()) <= 1);
      await game.page.screenshot({ path: shot, animations: 'disabled' });
      if (process.env.V3_UI_AUDIT_PROOF_DIR) {
        const proofDir = resolve(process.env.V3_UI_AUDIT_PROOF_DIR);
        await mkdir(proofDir, { recursive: true });
        await game.page.screenshot({ path: join(proofDir, '09-battle-1280x720.png'), animations: 'disabled' });
        await game.page.setViewportSize({ width: 390, height: 844 });
        await game.page.screenshot({ path: join(proofDir, '08-battle-390x844.png'), animations: 'disabled' });
        await game.page.setViewportSize(SMALL);
      }
      const digestBefore = await game.digest();
      if (await game.get('skip-fx').count()) {
        await game.click('skip-fx');
        assert.equal(await game.digest(), digestBefore, 'skip-fx must not issue a simulation command');
      }
    });
    const meleeShot = join(proofDir, '05-v3-melee-stage-1280.png');
    await harness.run(t, SMALL, async (game) => {
      await enterBattle(game, 'officer-022', true, 'city-023');
      const { own: attacker, target: defender } = await approachEnemy(game, 'attack');
      const command = { type: 'battleAttack', attackerUnitId: attacker.id, defenderUnitId: defender.id };
      assert.equal(previewCommand(game.state, command).valid, true, `seeded melee preview: ${previewCommand(game.state, command).reason}`);
      await game.select('battle-input-target', defender.id);
      await game.command('battle-action-attack', command);
      assert.equal(await game.get('melee-stage').isVisible(), true);
      assert.equal(await game.get('melee-queue-attacker').isVisible(), true);
      assert.equal(await game.get('melee-queue-defender').isVisible(), true);
      assert.equal(await game.page.locator('[data-testid^="melee-unit-"]').count(), 2);
      assert.doesNotMatch(await game.text('melee-stage'), /\b(naval|mobile|guard|archer)\b/i);
      await game.page.screenshot({ path: meleeShot, animations: 'disabled' });
      const digest = await game.digest();
      await game.click('skip-fx');
      assert.equal(await game.digest(), digest, 'melee skip-fx is purely presentational');
    });

    const duelShot = join(proofDir, '04-v3-inline-duel-1280.png');
    await harness.run(t, SMALL, async (game) => {
      await enterBattle(game, 'officer-022', true, 'city-023');
      const { own: challenger, target: challenged } = await approachEnemy(game, 'duel');
      const offer = { type: 'battleChallengeDuel', challengerUnitId: challenger.id, challengedUnitId: challenged.id };
      assert.equal(previewCommand(game.state, offer).valid, true, `seeded duel preview: ${previewCommand(game.state, offer).reason}`);
      await game.select('battle-input-target', challenged.id);
      await game.command('battle-action-duel', offer);
      assert.equal(await game.get('modal-pending-duel').evaluate((node) => node.tagName), 'SECTION');
      assert.match(await game.text('modal-pending-duel'), /士气 −8/);
      await game.command('duel-accept', { type: 'battleRespondDuel', response: 'accept' });
      assert.equal(await game.get('modal-active-duel').evaluate((node) => node.tagName), 'SECTION');
      const duelPortraits = game.page.locator('[data-testid="modal-active-duel"] .officer-portrait');
      assert.equal(await duelPortraits.count(), 2);
      assert.equal(await duelPortraits.evaluateAll((images) => images.every((image) => image.complete && image.naturalWidth > 0)), true);
      for (const portrait of await duelPortraits.all()) assert.equal((await portrait.boundingBox()).width, 140);
      await game.command('duel-action-steady', { type: 'duelAction', factionId: game.playerFactionId, action: 'steady' });
      await game.page.screenshot({ path: duelShot, animations: 'disabled' });
      if (process.env.V3_UI_AUDIT_PROOF_DIR) {
        const proofDir = resolve(process.env.V3_UI_AUDIT_PROOF_DIR);
        await mkdir(proofDir, { recursive: true });
        await game.page.setViewportSize({ width: 390, height: 844 });
        await game.page.screenshot({ path: join(proofDir, '10-duel-390x844.png'), animations: 'disabled' });
        await game.page.setViewportSize(SMALL);
      }
      const digest = await game.digest();
      await game.click('skip-fx');
      assert.equal(await game.digest(), digest, 'duel skip-fx is purely presentational');
      await game.click('duel-resolve-rest');
      assert.equal(await game.get('duel-resolve-confirm').isVisible(), true);
      await game.page.keyboard.press('Escape');
      assert.equal(await game.get('duel-resolve-confirm').count(), 0);
      assert.equal(await game.digest(), digest, 'Escape only closes the resolve confirmation');
      await game.click('duel-resolve-rest');
      await game.command('duel-resolve-confirm', { type: 'duelAction', factionId: game.playerFactionId, action: 'steady', skipToEnd: true });
    });
    const screenshots = [];
    for (const name of ['03-v3-battle-chaisang-fire-1280.png', '04-v3-inline-duel-1280.png', '05-v3-melee-stage-1280.png']) {
      const path = join(proofDir, name); const bytes = await readFile(path); const size = (await stat(path)).size;
      assert.ok(size > 10000, `${name} should exceed 10 KB`);
      screenshots.push({ name, size, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
    assert.equal(new Set(screenshots.map(({ sha256 }) => sha256)).size, screenshots.length, 'all battle screenshots must differ');
    t.diagnostic(`battle screenshots=${JSON.stringify(screenshots)}`);
  } finally {
    if (!keep) await rm(proofDir, { recursive: true, force: true });
  }
});
