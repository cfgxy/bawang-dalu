import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, stat, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { createGame } from '@bawang-dalu/core-sim';
import { SMALL, startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function withProofDir(run) {
  const configured = process.env.V3_P2_PROOF_DIR;
  const proofDir = configured ? resolve(configured) : await mkdtemp(join(tmpdir(), 'custom-proof-'));
  await mkdir(proofDir, { recursive: true });
  try { await run(proofDir); }
  finally { if (!configured) await rm(proofDir, { recursive: true, force: true }); }
}

test(`custom faction wizard and rear delegation (${browser})`, async (t) => {
  await withProofDir(async (proofDir) => harness.run(t, SMALL, async (game) => {
    await game.click('btn-open-custom-faction');
    await game.fill('custom-name-input', '穿越者');
    await game.click('custom-next');
    assert.equal(await game.get('custom-step-flag').isVisible(), true);
    await game.click('custom-flag-2-wave');
    await game.click('custom-next');
    assert.equal(await game.get('custom-points').innerText(), '剩余点数：0');
    await game.click('custom-next');
    await game.click('custom-site-city-012');
    await game.click('custom-next');
    await game.click('custom-next');
    assert.equal(await game.get('custom-step-preview').isVisible(), true);
    const preview = await game.get('custom-step-preview').innerText();
    assert.match(preview, /柴桑/);
    assert.doesNotMatch(preview, /宛城/);
    assert.doesNotMatch(preview, /\b(tight|standard|abundant)\b/i);
    assert.match(preview, /标准 100%/);
    const colors = await game.page.locator('.custom-wizard').evaluate((root) => ({ heading: getComputedStyle(root.querySelector('h2')).color, background: getComputedStyle(root).backgroundColor }));
    assert.notEqual(colors.heading, colors.background);
    if (browser === 'chromium') await game.page.screenshot({ path: join(proofDir, '08-custom-wizard-1280.png'), animations: 'disabled' });
    await game.click('btn-custom-start');
    game.state = createGame('modernized', 1, { scenarioId: 'national-campaign', customFaction: { name: '穿越者', flagColor: 2, flagPattern: 5, attributes: { martial: 70, intellect: 70, command: 70, defense: 70, politics: 70, charisma: 70 }, siteCityId: 'city-012', retainers: ['cavalry', 'civil'] } });
    game.playerFactionId = game.state.factions.find(({ player }) => player).id;
    game.eventLog = [...game.state.events];
    assert.equal(game.state.factions.length, 7);
    assert.equal(game.state.cities.length, 24);
    const custom = game.state.customFactionMeta;
    assert.ok(custom);
    assert.equal(game.state.cities.find(({ id }) => id === 'city-012').factionId, custom.factionId);
    assert.equal(game.state.officers.filter(({ id }) => id.startsWith('custom-officer-')).length, 3);
    assert.doesNotMatch(await game.page.locator('body').innerText(), /custom-faction-007|custom-officer-/);
    await game.city('city-012');
    await game.openAction('personnel', 'search-city');
    const searchers = game.state.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === 'city-012' && officer.factionId === game.playerFactionId);
    const hiddenName = game.state.officers.find((officer) => officer.status === 'inactive' && !officer.discovered && officer.discoveryCityId === 'city-009')?.name;
    await game.select('search-officer-select', searchers[0].id);
    const first = await game.command('action-search-city', { type: 'searchCity', factionId: game.playerFactionId, cityId: 'city-012', officerId: searchers[0].id });
    assert.equal(first.find((event) => event.type === 'event-search-empty')?.refundGold, 4);
    assert.match(await game.get('search-clue').innerText(), /实付 20 金/);
    assert.match(await game.get('search-clue').innerText(), /返还 4 金/);
    const clueBounds = await game.get('search-clue').boundingBox();
    const resultBounds = await game.get('result-card').boundingBox();
    assert.ok(clueBounds && resultBounds && clueBounds.y + clueBounds.height <= resultBounds.y + resultBounds.height + 1, 'search clue must fit inside result card');
    await game.click('result-dismiss');
    await game.select('search-officer-select', searchers[1].id);
    await game.command('action-search-city', { type: 'searchCity', factionId: game.playerFactionId, cityId: 'city-012', officerId: searchers[1].id });
    await game.click('result-dismiss');
    await game.select('search-officer-select', searchers[2].id);
    const third = await game.command('action-search-city', { type: 'searchCity', factionId: game.playerFactionId, cityId: 'city-012', officerId: searchers[2].id });
    const clue = third.find((event) => event.type === 'event-search-empty')?.clueCityId;
    assert.equal(clue, 'city-009');
    assert.match(await game.get('search-clue').innerText(), /情报线索：/);
    if (hiddenName) assert.doesNotMatch(await game.get('search-clue').innerText(), new RegExp(hiddenName));
    await game.openAction('intel', 'rear-delegation');
    assert.equal(await game.get('rear-policy').isVisible(), true);
    assert.equal(await game.page.getByText('当前暂无符合条件的后方城池').isVisible(), true);
    assert.ok(await game.page.locator('[data-testid^="rear-city-"]').count() > 0);
    assert.equal(await game.get('rear-city-city-012').isVisible(), true);
    assert.equal(await game.page.locator('[data-testid="rear-set-city-012"]').count(), 0);
    assert.equal(await game.get('rear-recall-all').isVisible(), true);
    await game.select('rear-policy', 'grain');
    assert.equal(await game.page.locator('[data-testid="rear-set-city-012"]').count(), 0);
    assert.equal(await game.get('rear-recall-all').isVisible(), true);
    if (browser === 'chromium') {
      const path = join(proofDir, '09-rear-delegation-1280.png');
      await game.page.screenshot({ path, animations: 'disabled' });
      const bytes = await readFile(path);
      t.diagnostic(JSON.stringify({ file: path, bytes: (await stat(path)).size, sha256: createHash('sha256').update(bytes).digest('hex') }));
    }
  }));
});
