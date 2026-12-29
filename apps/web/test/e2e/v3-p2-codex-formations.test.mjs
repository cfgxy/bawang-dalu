import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function withProofDir(run) {
  const configured = process.env.V3_P2_PROOF_DIR;
  const proofDir = configured ? resolve(configured) : await mkdtemp(join(tmpdir(), 'codex-proof-'));
  await mkdir(proofDir, { recursive: true });
  try { await run(proofDir); }
  finally { if (!configured) await rm(proofDir, { recursive: true, force: true }); }
}

test(`new game and archive codex (${browser})`, async (t) => {
  await withProofDir(async (proofDir) => harness.run(t, SMALL, async (game) => {
    await game.openConfirm();
    assert.equal(await game.get('newgame-step-confirm').isVisible(), true);
    const startBox = await game.get('btn-start-game').boundingBox();
    assert.ok(startBox && startBox.y + startBox.height <= 720, `start button must fit: ${JSON.stringify(startBox)}`);
    assert.equal(await game.get('rule-no-aging-death').isChecked(), true);
    assert.equal(await game.get('rule-no-battle-death').isChecked(), true);
    await game.get('rule-no-aging-death').uncheck();
    await game.get('rule-no-battle-death').uncheck();
    await game.get('rule-resource-tight').check();
    await game.get('rule-resource-abundant').check();
    assert.equal(await game.get('rule-resource-abundant').isChecked(), true);
    await game.get('rule-no-aging-death').check();
    await game.get('rule-no-battle-death').check();
    await game.get('rule-resource-standard').check();
    await game.click('btn-back-title');
    await game.click('btn-open-codex');
    assert.equal(await game.get('modal-codex').isVisible(), true);
    assert.equal(await game.page.locator('[data-testid^="codex-entry-"]').count(), 96);
    assert.doesNotMatch(await game.get('modal-codex').innerText(), /tactic-[a-z-]+/);
    assert.doesNotMatch(await game.get('modal-codex').innerText(), /吕布/);
    await game.fill('codex-search', '曹操');
    assert.ok(await game.page.locator('[data-testid^="codex-entry-"]').count() > 0);
    await game.click('codex-clear');
    const filters = game.get('codex-filter');
    await filters.getByLabel('兵种').selectOption('archer');
    assert.ok(await game.page.locator('[data-testid^="codex-entry-"]').count() > 1);
    await filters.getByLabel('特技').selectOption('strong-bow');
    assert.equal(await game.page.locator('[data-testid^="codex-entry-"]').count(), 1);
    await game.click('codex-clear');
    await game.get('codex-sort').getByLabel('排序字段').selectOption('martial');
    await game.click('codex-sort-dir');
    assert.equal(await game.attr('codex-sort-dir', 'aria-label'), '降序');
    await game.fill('codex-search', 'zz-no-officer-match');
    assert.match(await game.page.locator('.codex-empty').innerText(), /没有匹配人物/);
    await game.click('codex-clear');
    if (browser === 'chromium') await game.page.screenshot({ path: join(proofDir, '06-codex-1280.png'), animations: 'disabled' });
  }));
});

test(`ingame codex secrecy and formation controls (${browser})`, async (t) => {
  await withProofDir(async (proofDir) => harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 2, { scenarioId: 'national-campaign', playerFactionId: 'faction-003', autoAi: true });
    const digest = await game.digest();
    await game.click('btn-open-codex-session');
    assert.equal(await game.get('modal-codex').isVisible(), true);
    assert.equal(await game.digest(), digest);
    const hidden = game.page.locator('.codex-hidden');
    assert.ok(await hidden.count() > 0, 'ingame codex should include hidden and unappeared entries');
    for (const entry of await hidden.all()) assert.match((await entry.innerText()).trim(), /^(未见|未登场)$/);
    await game.fill('codex-search', '曹操');
    assert.equal(await game.digest(), digest, 'opening and filtering the codex must not mutate the game digest');
    assert.equal(await game.page.locator('.codex-hidden').evaluateAll((nodes) => nodes.some((node) => /city-\d+|忠诚|discoveryCityId|recruitable/i.test(node.outerHTML))), false);
    await game.page.keyboard.press('Escape');
    await game.get('modal-codex').waitFor({ state: 'hidden' });
    await game.click('btn-open-codex-session');
    await game.get('modal-codex-close').click();
    await game.city('city-009');
    await game.click('roster-officer-officer-022');
    assert.match(await game.text('officer-trait'), /赤焰/);
    await game.page.keyboard.press('Escape');
    await game.get('officer-detail-card').waitFor({ state: 'hidden' });
    await game.click('roster-officer-officer-022');
    await game.click('officer-detail-close');
    await game.click('dock-military');
    await game.select('input-target-city', 'city-012');
    await game.select('input-officer', 'officer-022');
    await game.fill('input-amount', '100');
    await game.click('btn-open-formation');
    await game.page.keyboard.press('Escape');
    await game.get('formation-drawer').waitFor({ state: 'hidden' });
    await game.click('btn-open-formation');
    await game.get('btn-close-formation').click();
    await game.click('btn-open-formation');
    await game.click('formation-pick-snake');
    const slots = game.page.locator('[data-testid^="formation-slot-"] input');
    const available = game.state.officers.filter((officer) => officer.cityId === 'city-009' && officer.troops > 0).slice(0, 2);
    for (let index = 0; index < await slots.count(); index++) {
      const title = await game.get(`formation-slot-${index}`).innerText();
      if (available.some((officer) => title.startsWith(officer.name))) await slots.nth(index).check();
    }
    await game.click(`formation-commander-officer-022`);
    const expedition = { type: 'dispatchExpedition', factionId: game.playerFactionId, sourceCityId: 'city-009', targetCityId: 'city-012', commanderId: 'officer-022', officerIds: available.map(({ id }) => id), supplyFood: 100, formation: 'snake' };
    await game.command('formation-confirm', expedition);
    assert.ok(game.state.battle, 'expedition should enter a battle');
    await game.click('battle-formation-toggle');
    for (const id of ['formation-fish', 'formation-arrow', 'formation-snake', 'formation-crane', 'formation-round']) assert.equal(await game.get(id).isVisible(), true, id);
    const commanderUnit = game.state.battle.units.find((unit) => unit.officerId === game.state.battle.commanderIds?.[game.playerFactionId]);
    assert.ok(commanderUnit);
    const before = commanderUnit.stamina;
    await game.command('formation-arrow', { type: 'battleChangeFormation', formation: 'arrow' });
    await game.click('battle-formation-toggle');
    assert.equal(await game.attr('formation-arrow', 'aria-pressed'), 'true');
    assert.equal(game.state.battle.units.find((unit) => unit.id === commanderUnit.id).stamina, before - 12);
    const unitBox = await game.page.locator('.battle-unit-strip').boundingBox();
    assert.ok(unitBox && unitBox.height >= 27, `unit strip height: ${JSON.stringify(unitBox)}`);
    if (browser === 'chromium') await game.page.screenshot({ path: join(proofDir, '07-battle-formations-1280.png'), animations: 'disabled' });
  }));
});
