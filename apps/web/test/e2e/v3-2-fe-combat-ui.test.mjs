import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { after, before, test } from 'node:test';
import { officerCarryCap, previewCommand } from '@bawang-dalu/core-sim';
import { startHarness, SMALL } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(browser); });
after(async () => { await harness?.close(); });

async function startNational(game) {
  await game.start('modernized', 2, { scenarioId: 'national-campaign', ruleset: 'v3-p1', playerFactionId: 'faction-003', autoAi: true });
}

async function openMilitary(game, cityId = 'city-009') {
  await game.city(cityId);
  await game.click('dock-military');
  assert.equal(await game.get('city-tabpanel-military').isVisible(), true);
}

async function enterSiege(game) {
  const source = 'city-009';
  const target = 'city-023';
  const commander = game.state.officers.find((officer) => officer.cityId === source && officer.troops > 0);
  assert.ok(commander, 'source city must have an officer available for the siege proof');
  await game.select('input-target-city', target);
  await game.select('input-officer', commander.id);
  await game.fill('input-amount', Math.min(180, commander.troops));
  await game.expedition(source, target, commander.id, Math.min(180, commander.troops));
  assert.equal(Boolean(game.state.battle), true, 'expedition should open a battle');
  assert.equal(await game.get(`battle-map-${target}`).isVisible(), true);
}

test(`v3.2 FE combat UI (${browser})`, async (t) => {
  const proofDir = process.env.V3_2_PROOF_DIR && browser === 'chromium' ? resolve(process.env.V3_2_PROOF_DIR) : null;
  if (proofDir) await mkdir(proofDir, { recursive: true });
  await harness.run(t, SMALL, async (game) => {
    await startNational(game);
    await openMilitary(game);
    const summary = await game.text('military-troop-summary');
    assert.match(summary, /城池预备守军池：\d+ 人/);
    const stationed = game.state.officers.filter((officer) => officer.cityId === 'city-009');
    for (const officer of stationed) assert.match(summary, new RegExp(`${officer.name} \\d+/${officerCarryCap(officer)}`));
    assert.equal(await game.get('action-refill-all').count(), 1);
    assert.equal(await game.get('action-refill-officer').count(), 1);
    const under = stationed.find((officer) => officer.troops < officerCarryCap(officer));
    if (under) {
      await game.select('input-officer', under.id);
      const refill = { type: 'refillCityTroops', factionId: game.playerFactionId, cityId: 'city-009', officerId: under.id };
      if (previewCommand(game.state, refill).valid) await game.command('action-refill-officer', refill);
    }
    if (proofDir) await game.page.screenshot({ path: join(proofDir, '01-military-refill-1280x720.png'), animations: 'disabled' });
    await enterSiege(game);
    const unitButtons = game.page.locator('[data-testid^="unit-btn-"]');
    assert.ok(await unitButtons.count() >= 2, 'siege should expose at least two live unit cards');
    const firstUnit = unitButtons.first();
    assert.match(await firstUnit.innerText(), /[械矢] \d+\/\d+/);
    assert.match(await firstUnit.innerText(), /药 ×\d+/);
    const firstBox = await firstUnit.boundingBox();
    assert.ok(firstBox, 'first unit card must have a geometry box');
    for (const child of await firstUnit.locator(':scope > *').all()) {
      const childBox = await child.boundingBox();
      if (!childBox) continue;
      assert.ok(childBox.y >= firstBox.y - 1 && childBox.y + childBox.height <= firstBox.y + firstBox.height + 1,
        `unit child overflow: ${JSON.stringify({ childBox, firstBox })}`);
    }
    const secondBox = await unitButtons.nth(1).boundingBox();
    assert.ok(secondBox && firstBox.y + firstBox.height <= secondBox.y + 1,
      `unit cards overlap: ${JSON.stringify({ firstBox, secondBox })}`);
    for (const id of ['supply-left', 'defender-supply-left', 'battle-toggle-danger', 'battle-tile-terrain-bar']) assert.equal(await game.get(id).isVisible(), true, id);
    assert.equal(await game.attr('battle-toggle-danger', 'aria-pressed'), 'false');
    await game.click('battle-toggle-danger');
    assert.equal(await game.attr('battle-toggle-danger', 'aria-pressed'), 'true');
    const board = await game.get('battle-map-city-023').boundingBox();
    const terrainBar = await game.get('battle-tile-terrain-bar').boundingBox();
    assert.ok(board && terrainBar && terrainBar.y >= board.y + board.height - 2, 'terrain summary must sit below the board');
    assert.equal(await game.page.locator('[data-testid^="battle-gate-hp-"]').count(), game.state.battle.gates?.length ?? 0);
    assert.equal(await game.page.locator('.tile-caption').count(), game.state.battle.gates?.length ?? 0);
    assert.equal(await game.get('battle-action-item').count(), 1);
    assert.equal(await game.get('battle-fe-forecast').count(), 1);
    assert.equal(await game.get('battle-preview-box').count(), 1, 'v3 forecast has one unified preview box');
    assert.equal(await game.get('battle-fe-forecast').locator('[data-testid="battle-preview-box"]').count(), 1);
    assert.equal(await game.get('battle-map-template').innerText().then((text) => text.includes('军粮')), false, 'map title does not repeat attacker supply');
    assert.equal(await game.get('battle-supply').count(), 0, 'v3 uses the attacker supply strip');
    assert.match(await game.text('battle-fe-forecast'), /伤害|可攻击目标/);
    await game.click('battle-preview-tactic');
    assert.equal(await game.get('battle-preview-tactic').getAttribute('aria-pressed'), 'true');
    assert.match(await game.text('battle-preview-box'), /计谋影响范围/);
    await game.click('battle-preview-attack');
    assert.equal(await game.get('battle-preview-attack').getAttribute('aria-pressed'), 'true');
    if (proofDir) {
      await game.page.screenshot({ path: join(proofDir, '02-fe-siege-board-1280x720.png'), animations: 'disabled' });
      await game.page.screenshot({ path: join(proofDir, '03-siege-1280x720.png'), animations: 'disabled' });
    }
    await game.page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await game.get('battle-toggle-danger').isVisible(), true);
    assert.equal(await game.get('battle-tile-terrain-bar').isVisible(), true);
    const mobileBoard = await game.get('battle-map-city-023').boundingBox();
    const mobileTerrain = await game.get('battle-tile-terrain-bar').boundingBox();
    const inspector = await game.get('inspector-panel').boundingBox();
    const mobileScrollHeight = await game.page.evaluate(() => document.documentElement.scrollHeight);
    assert.ok(mobileScrollHeight <= 844, `portrait battle must not grow the page: ${mobileScrollHeight}`);
    const windBounds = await game.page.locator('.v3-wind-strip, .wind-strip').first().evaluate((wind) => ({ rect: wind.getBoundingClientRect().toJSON(), style: { display: getComputedStyle(wind).display, flexWrap: getComputedStyle(wind).flexWrap, width: getComputedStyle(wind).width }, children: [...wind.children].map((item) => item.getBoundingClientRect().toJSON()) }));
    for (const item of windBounds.children) assert.ok(item.right <= 390, `wind item overflows portrait viewport: ${JSON.stringify({ item, windBounds })}`);
    assert.ok(mobileBoard && mobileBoard.width >= 320, `portrait board must remain readable: ${JSON.stringify(mobileBoard)}`);
    assert.ok(inspector && inspector.height > 0, 'portrait command rail must remain visible');
    const lastCommand = game.page.locator('.inspector [data-testid^="action-"]').last();
    if (await lastCommand.count()) {
      await lastCommand.scrollIntoViewIfNeeded();
      const commandBox = await lastCommand.boundingBox();
      const inspectorAfterScroll = await game.get('inspector-panel').boundingBox();
      assert.ok(commandBox && inspectorAfterScroll && commandBox.y >= inspectorAfterScroll.y - 1 && commandBox.y + commandBox.height <= inspectorAfterScroll.y + inspectorAfterScroll.height + 1,
        `last command must be reachable inside the inspector: ${JSON.stringify({ commandBox, inspectorAfterScroll })}`);
    }
    const hudBox = await game.page.locator('.hud').boundingBox();
    const hudButtons = await game.page.locator('.hud .hud-actions button').all();
    assert.ok(hudBox, 'mobile HUD must have a measurable box');
    await game.click('btn-hud-menu');
    for (const button of hudButtons) {
      assert.equal(await button.isVisible(), true, 'secondary HUD actions must be visible in the mobile menu');
      const buttonBox = await button.boundingBox();
      assert.ok(buttonBox && buttonBox.x >= 0 && buttonBox.x + buttonBox.width <= 390 && buttonBox.y >= 0 && buttonBox.y + buttonBox.height <= 844,
        `HUD menu button must stay in the viewport: ${JSON.stringify({ buttonBox, hudBox })}`);
    }
    await game.page.keyboard.press('Escape');
    for (const id of ['battle-toggle-danger', 'defender-supply-left']) {
      const box = await game.get(id).boundingBox();
      assert.ok(box && box.x + box.width <= 391,
        `${id} must remain fully visible on the right: ${JSON.stringify(box)}`);
    }
    assert.ok(mobileBoard && mobileTerrain && mobileBoard.y + mobileBoard.height <= mobileTerrain.y + 4,
      `mobile board must end above terrain bar: ${JSON.stringify({ mobileBoard, mobileTerrain })}`);
    assert.ok(mobileTerrain && inspector && mobileTerrain.y + mobileTerrain.height <= inspector.y + 1,
      `terrain bar must end before inspector: ${JSON.stringify({ mobileTerrain, inspector })}`);
    if (proofDir) {
      await game.page.screenshot({ path: join(proofDir, '03-fe-siege-390x844.png'), animations: 'disabled' });
      await game.page.screenshot({ path: join(proofDir, '04-siege-390x844.png'), animations: 'disabled' });
    }
    await game.page.setViewportSize({ width: 844, height: 390 });
    const landscapeBoard = await game.get('battle-map-city-023').boundingBox();
    const landscapeInspector = await game.get('inspector-panel').boundingBox();
    const landscapeDanger = await game.get('battle-toggle-danger').boundingBox();
    assert.ok(landscapeBoard && landscapeBoard.height >= 180 && landscapeBoard.width >= 230,
      `landscape board must remain playable: ${JSON.stringify(landscapeBoard)}`);
    assert.ok(landscapeBoard && landscapeInspector && landscapeBoard.x + landscapeBoard.width <= landscapeInspector.x + 1,
      `landscape board must end before inspector: ${JSON.stringify({ landscapeBoard, landscapeInspector })}`);
    assert.ok(landscapeDanger && landscapeDanger.y + landscapeDanger.height <= 390,
      `landscape danger control must remain visible: ${JSON.stringify(landscapeDanger)}`);
    const landscapeScrollHeight = await game.page.evaluate(() => document.documentElement.scrollHeight);
    assert.ok(landscapeScrollHeight <= 390,
      `landscape page must fit viewport: ${landscapeScrollHeight}`);
    t.diagnostic(`layout=${JSON.stringify({ mobile: { scrollHeight: mobileScrollHeight }, landscape: { board: landscapeBoard, scrollHeight: landscapeScrollHeight } })}`);
    if (proofDir) {
      await game.page.screenshot({ path: join(proofDir, '04-fe-siege-844x390.png'), animations: 'disabled' });
      await game.page.screenshot({ path: join(proofDir, '05-siege-844x390.png'), animations: 'disabled' });
    }
  });
  if (proofDir) {
    const proofs = [];
    for (const name of ['01-military-refill-1280x720.png', '02-fe-siege-board-1280x720.png', '03-fe-siege-390x844.png']) {
      const path = join(proofDir, name);
      const bytes = await readFile(path);
      proofs.push({ name, size: (await stat(path)).size, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
    assert.ok(proofs.every(({ size }) => size > 10000), `proof bytes: ${JSON.stringify(proofs)}`);
    t.diagnostic(`proof=${JSON.stringify(proofs)}`);
  }
});
