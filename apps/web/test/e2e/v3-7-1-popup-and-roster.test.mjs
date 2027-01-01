import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { startHarness, threatenedCapitalSave } from './browser-harness.mjs';
import { computeFactionOrderBudget, createGame, deserializeSave, dispatchCommand, serializeSave } from '@bawang-dalu/core-sim';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const proofDir = process.env.V3_7_1_PROOF_DIR ? resolve(process.env.V3_7_1_PROOF_DIR) : null;
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function capture(page, name, width, height) {
  if (browser !== 'chromium' || !proofDir) return;
  await mkdir(proofDir, { recursive: true });
  const path = join(proofDir, name);
  await page.screenshot({ path, animations: 'disabled' });
  const bytes = await readFile(path);
  console.log(`${name} bytes=${bytes.length} sha256=${createHash('sha256').update(bytes).digest('hex')}`);
  assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, `${width}x${height}`);
  assert.ok(bytes.length > 10 * 1024, `${name} must exceed 10 KB`);
}

async function inspectPopup(page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-testid="result-card"]');
    const inspector = document.querySelector('.inspector');
    const hud = document.querySelector('.hud');
    const centerHit = (element) => { const r = element.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === element || element.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); };
    const rect = card.getBoundingClientRect(); const h = hud.getBoundingClientRect();
    return { bounds: rect.top >= 0 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
      overflow: document.documentElement.scrollWidth > innerWidth,
      hudOverlapArea: Math.max(0, Math.min(rect.right, h.right) - Math.max(rect.left, h.left)) * Math.max(0, Math.min(rect.bottom, h.bottom) - Math.max(rect.top, h.top)),
      resultZ: Number.parseInt(getComputedStyle(card).zIndex, 10),
      inspectorZ: Number.parseInt(getComputedStyle(inspector).zIndex, 10),
      hitTitle: centerHit(card.querySelector('.result-heading strong')),
      hitBody: centerHit(card.querySelector('.result-values')),
      hitDismiss: centerHit(card.querySelector('[data-testid=\"result-dismiss\"]')) };
  });
}

function oneOrderSave() {
  const state = createGame('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001' });
  const faction = state.factions.find(({ id }) => id === 'faction-001');
  faction.ordersUsedThisTurn = computeFactionOrderBudget(state, faction.id).orderCap - 1;
  faction.commandsRemaining = 1;
  return serializeSave(state);
}

function wavePrebattleSave() {
  let state = deserializeSave(threatenedCapitalSave()).state;
  const human = state.factions.find(({ id }) => id === 'faction-001');
  const attacker = state.factions.find(({ id }) => id === 'faction-006');
  const target = state.cities.find(({ id }) => id === 'city-001');
  const source = state.cities.find(({ id }) => id === 'city-022');
  assert.ok(human && attacker && target && source);
  state.activeFactionId = attacker.id;
  for (const officer of state.officers.filter(({ cityId }) => cityId === target.id)) officer.troops = 100;
  const reinforcements = state.officers.filter(({ cityId, factionId }) => cityId === 'city-002' && factionId === human.id).slice(0, 2);
  for (const officer of reinforcements) {
    state.cities.find(({ id }) => id === 'city-002').stationedOfficers = state.cities.find(({ id }) => id === 'city-002').stationedOfficers.filter((id) => id !== officer.id);
    target.stationedOfficers.push(officer.id);
    officer.cityId = target.id;
    officer.troops = 100;
  }
  const opened = dispatchCommand(state, { type: 'openPrebattle', factionId: attacker.id, sourceCityId: source.id, targetCityId: target.id, commanderId: 'officer-056', officerIds: ['officer-056'] });
  assert.equal(opened.outcome, 'applied');
  state = opened.state;
  const defenders = target.stationedOfficers.slice(0, 4);
  const updated = dispatchCommand(state, { type: 'updatePrebattle', selectedOfficerIds: defenders, commanderId: defenders[0] });
  assert.equal(updated.outcome, 'applied');
  state = updated.state;
  const confirmed = dispatchCommand(state, { type: 'confirmPrebattle' });
  assert.equal(confirmed.outcome, 'applied');
  state = confirmed.state;
  for (const unit of state.battle.units.filter(({ factionId }) => factionId === human.id)) {
    unit.troops = 0;
    unit.eliminated = true;
  }
  state = dispatchCommand(state, { type: 'battleEndTurn' }).state;
  state = dispatchCommand(state, { type: 'battleEndTurn' }).state;
  assert.equal(state.phase, 'prebattle');
  assert.equal(state.prebattle.mode, 'wave');
  assert.ok(state.prebattle.excludedOfficerIds.length > 0);
  assert.ok(state.prebattle.selectedOfficerIds.length >= 2);
  return serializeSave(state);
}

test(`v3.7.1 popup layering and prebattle roster (${browser})`, { timeout: 180_000 }, async (t) => {
  for (const [width, height, shot] of [[360,780,'01-mobile-360-search-result-popup.png'],[390,844,null],[844,390,'02-landscape-844-search-result-popup.png'],[1280,720,'03-desktop-1280-search-result-popup.png']]) {
    await harness.run(t, { width, height }, async (game) => {
      await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: false });
      await game.city('city-001'); await game.openAction('personnel', 'search-city');
      await game.command('action-search-city', { type: 'searchCity', factionId: game.playerFactionId, cityId: 'city-001' });
      await game.get('result-card').waitFor({ state: 'visible' });
      if (shot) await capture(game.page, shot, width, height);
      const checks = await inspectPopup(game.page);
      assert.equal(checks.bounds, true); assert.equal(checks.overflow, false); assert.equal(checks.hudOverlapArea, 0);
      assert.ok(checks.resultZ > checks.inspectorZ, `ResultCard z-index ${checks.resultZ} must exceed inspector ${checks.inspectorZ}`);
      assert.equal(checks.hitTitle, true); assert.equal(checks.hitBody, true); assert.equal(checks.hitDismiss, true);
      const dialog = await game.page.evaluateHandle(() => { const item = document.createElement('dialog'); item.innerHTML = '<button>close</button>'; document.body.append(item); item.showModal(); return item; });
      await dialog.evaluate((item) => item.querySelector('button').focus());
      await game.page.keyboard.press('Escape');
      assert.equal(await dialog.evaluate((item) => item.open), false, 'native dialog consumes Escape before ResultCard');
      await dialog.evaluate((item) => item.remove());
      assert.equal(await game.get('result-card').isVisible(), true, 'ResultCard remains after native dialog closes');
      const escapeSelect = await game.page.evaluateHandle(() => { const item = document.createElement('select'); item.innerHTML = '<option>one</option><option>two</option>'; document.querySelector('[data-testid="result-card"]').append(item); item.focus(); return item; });
      await game.page.keyboard.press('Escape');
      assert.equal(await game.get('result-card').isVisible(), true, 'focused select keeps ResultCard open on Escape');
      await escapeSelect.evaluate((item) => item.remove());
      await game.page.keyboard.press('Escape');
      await game.get('result-card').waitFor({ state: 'detached' });
      assert.equal(await game.get('strategic-action').count(), 1, 'L3 drawer remains open after result dismissal');
      await game.openAction('domestic', 'develop-farm');
      await game.command('action-develop-farm', { type: 'developFarm', factionId: game.playerFactionId, cityId: 'city-001' });
      await game.get('result-card').waitFor({ state: 'visible' });
      const popupChecks = await inspectPopup(game.page);
      assert.equal(popupChecks.hitDismiss, true);
      assert.equal(popupChecks.hudOverlapArea, 0);
      assert.ok(popupChecks.resultZ > popupChecks.inspectorZ);
      await game.page.keyboard.press('Escape');
      await game.get('result-card').waitFor({ state: 'detached' });
    });
  }

  for (const [width, height, shot] of [[360,780,'04-mobile-360-prebattle-roster-toggle.png'],[1280,720,'05-desktop-1280-prebattle-roster-toggle.png']]) {
    await harness.run(t, { width, height }, async (game) => {
      await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: false });
      const reinforcementIds = game.state.cities.find(({ id }) => id === 'city-002').stationedOfficers.slice(0, 2);
      for (const officerId of reinforcementIds) {
        await game.page.getByTestId('city-btn-city-002').evaluate((element) => element.click()); await game.openAction('personnel', 'move-officer');
        await game.select('move-officer-select', officerId); await game.select('move-target', 'city-001');
        await game.command('action-move-officer', { type: 'moveOfficer', factionId: game.playerFactionId, officerId, toCityId: 'city-001', withTroops: false });
        if (await game.get('result-card').count()) { await game.page.keyboard.press('Escape'); await game.get('result-card').waitFor({ state: 'detached' }); }
      }
      await game.city('city-001'); await game.openAction('military', 'expedition');
      await game.select('expedition-target', 'city-022'); await game.click('btn-open-formation');
      await game.get('staging-select-commander-only').click();
      assert.equal(await game.text('staging-count'), '1 / 5');
      const commanderButton = game.page.locator('.staging-officer-actions button[aria-pressed="true"]').first();
      await commanderButton.click();
      await game.page.locator('.staging-officer.is-deployed [data-testid^="staging-officer-check-"]').first().click();
      assert.equal(await game.attr('staging-count', 'data-selected'), '0');
      await game.get('staging-select-commander-only').click();
      assert.equal(await game.attr('staging-count', 'data-selected'), '1', 'commander-only recovers from zero selections');
      assert.equal(await game.page.locator('.staging-officer-actions button[aria-pressed="true"]').count(), 1);
      const reserve = game.page.locator('.staging-officer.is-reserve').first();
      assert.equal(await reserve.locator('.staging-fields').isVisible(), false);
      await game.get('staging-select-top5').click();
      assert.equal(await game.attr('staging-count', 'data-selected'), String(Math.min(5, await game.page.locator('[data-testid^="staging-officer-check-"]').count())));
      const stationedCount = await game.page.locator('[data-testid^="staging-officer-check-"]').count();
      assert.ok(stationedCount >= 6, `edge setup requires at least six stationed officers; got ${stationedCount}`);
      await game.get('staging-select-commander-only').click();
      assert.equal(await game.attr('staging-count', 'data-selected'), '1');
      await game.get('staging-select-top5').click();
      assert.equal(await game.attr('staging-count', 'data-selected'), '5');
      assert.equal(await game.page.locator('.staging-officer-actions button[aria-pressed="true"]').count(), 1);
      await game.page.locator('[data-testid^="staging-officer-check-"][aria-pressed="false"]').first().click();
      assert.equal(await game.get('staging-limit-error').isVisible(), true);
      await game.get('staging-select-commander-only').click();
      await game.get('staging-select-top5').click();
      await game.get('staging-select-commander-only').click();
      assert.equal(await game.attr('staging-count', 'data-selected'), '1');
      await game.page.locator('[data-testid^="staging-officer-check-"][aria-pressed="false"]').first().click();
      assert.equal(await game.attr('staging-count', 'data-selected'), '2');
      const deployedNames = await game.page.locator('.staging-officer.is-deployed [data-testid^="staging-officer-check-"]').evaluateAll((els) => els.map((el) => [...el.querySelectorAll(':scope > span')].find((span) => span.querySelector('small'))?.childNodes[0]?.textContent?.trim()));
      const reserveNames = await game.page.locator('.staging-officer.is-reserve [data-testid^="staging-officer-check-"]').evaluateAll((els) => els.map((el) => [...el.querySelectorAll(':scope > span')].find((span) => span.querySelector('small'))?.childNodes[0]?.textContent?.trim()));
      const reserveIds = await game.page.locator('.staging-officer.is-reserve').evaluateAll((els) => els.map((el) => el.getAttribute('data-testid').replace('staging-officer-', '')));
      if (shot) await capture(game.page, shot, width, height);
      await game.click('staging-confirm');
      await game.get('battle-round').waitFor({ state: 'visible' });
      const battleUnits = game.page.locator('.battle-unit-strip [data-testid^="unit-btn-"]');
      const battleRoster = await game.page.locator('.battle-unit-strip').innerText();
      const renderedPlayerBattleUnitCount = deployedNames.filter((name) => battleRoster.includes(name)).length;
      assert.equal(renderedPlayerBattleUnitCount, 2, 'confirmed two-officer expedition must render exactly two player battle units');
      assert.equal(reserveNames.filter((name) => battleRoster.includes(name)).length, 0);
      const sourceCity = game.state.cities.find(({ id }) => id === 'city-001');
      assert.ok(sourceCity);
      assert.ok(reserveIds.every((id) => sourceCity.stationedOfficers.includes(id)), 'unselected officers remain stationed in 许昌');
    });
  }
});

test(`v3.7.1 final-order search popup Escape priority (${browser})`, { timeout: 60_000 }, async (t) => {
  await harness.run(t, { width: 1280, height: 720 }, async (game) => {
    await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: false });
    const save = oneOrderSave();
    await game.click('btn-save-load');
    await game.fill('input-import-json', save);
    await game.click('btn-import-json');
    game.syncState(deserializeSave(save).state);
    await game.page.setViewportSize({ width: 360, height: 780 });
    await game.city('city-001');
    await game.openAction('personnel', 'search-city');
    await game.command('action-search-city', { type: 'searchCity', factionId: game.playerFactionId, cityId: 'city-001' });
    assert.equal(game.state.factions.find(({ id }) => id === game.playerFactionId).commandsRemaining, 0, '寻访名士 consumes the final order');
    assert.equal(await game.text('result-command-remaining'), '余令 0');
    const checks = await inspectPopup(game.page);
    assert.equal(checks.hudOverlapArea, 0);
    assert.ok(checks.resultZ > checks.inspectorZ);
    assert.equal(checks.hitTitle && checks.hitBody && checks.hitDismiss, true);
    await game.page.keyboard.press('Escape');
    await game.get('result-card').waitFor({ state: 'detached' });
    assert.equal(await game.get('strategic-action').count(), 1, 'L3 search drawer remains open after ResultCard dismissal');
  });
});

test(`v3.7.1 wave roster excludes officers from prior waves (${browser})`, { timeout: 60_000 }, async (t) => {
  await harness.run(t, { width: 1280, height: 720 }, async (game) => {
    await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: false });
    const save = wavePrebattleSave();
    const waveState = deserializeSave(save).state;
    const excluded = waveState.prebattle.excludedOfficerIds;
    const eligible = waveState.cities.find(({ id }) => id === waveState.prebattle.targetCityId).stationedOfficers.filter((id) => !excluded.includes(id));
    assert.ok(excluded.length > 0);
    assert.ok(eligible.length >= 2);
    await game.click('btn-save-load');
    await game.fill('input-import-json', save);
    await game.click('btn-import-json');
    game.syncState(waveState);
    assert.equal(await game.attr('prebattle-staging', 'data-mode'), 'wave');
    for (const id of excluded) {
      assert.equal(await game.get(`staging-officer-${id}`).count(), 0, `excluded officer ${id} must not render in wave roster`);
      assert.equal(await game.get(`staging-officer-check-${id}`).count(), 0, `excluded officer ${id} must not be selectable`);
    }
    await game.get('staging-select-commander-only').click();
    assert.equal(await game.attr('staging-count', 'data-selected'), '1');
    let selected = await game.page.locator('.staging-officer.is-deployed').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid').replace('staging-officer-', '')));
    assert.equal(selected.length, 1);
    assert.ok(selected.every((id) => eligible.includes(id)));
    await game.get('staging-select-top5').click();
    assert.equal(await game.attr('staging-count', 'data-selected'), String(Math.min(5, eligible.length)));
    selected = await game.page.locator('.staging-officer.is-deployed').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid').replace('staging-officer-', '')));
    assert.ok(selected.every((id) => eligible.includes(id) && !excluded.includes(id)));
  });
});
