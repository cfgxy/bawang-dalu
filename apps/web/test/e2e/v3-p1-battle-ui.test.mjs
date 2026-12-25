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

test(`v3-p1 battle canvas fire metadata and wind controls (${browser})`, async (t) => {
  const configuredDir = process.env.V3_P1_PROOF_DIR ?? process.env.V3_STRATEGIC_PROOF_DIR;
  const keep = Boolean(configuredDir);
  const proofDir = configuredDir ? resolve(configuredDir) : await mkdtemp(join(tmpdir(), 'v3-p1-battle-'));
  await mkdir(proofDir, { recursive: true });
  try {
    const shot = join(proofDir, '03-v3-battle-chaisang-fire-1280.png');
    await harness.run(t, SMALL, async (game) => {
      await game.start('modernized', 2, { scenarioId: 'national-campaign', playerFactionId: 'faction-003', ruleset: 'v3-p1', autoAi: true });
      await game.city('city-009');
      await game.click('dock-military');
      await game.select('input-target-city', 'city-012');
      await game.select('input-officer', 'officer-022');
      await game.fill('input-amount', '100');
      await game.command('action-dispatch-expedition', { type: 'dispatchExpedition', factionId: game.playerFactionId, sourceCityId: 'city-009', targetCityId: 'city-012', commanderId: 'officer-022', troops: 100 });
      assert.equal(await game.get('battle-map-city-012').isVisible(), true);
      assert.equal(await game.get('battle-board-9x7').locator('button').count(), 63);
      for (const id of ['wind-now', 'wind-next', 'supply-left', 'supply-next-cost', 'fire-risk-attacker', 'fire-risk-defender', 'action-wind']) assert.equal(await game.get(id).count() > 0, true, id);
      const tile = game.get('tile-btn-2-3');
      assert.equal(await tile.getAttribute('data-fuel') !== null, true);
      assert.equal(await tile.getAttribute('data-state') !== null, true);
      await game.select('battle-input-tactic', 'tactic-fire');
      const fireTarget = game.page.locator('[data-testid^="tile-btn-"]:not([disabled])').first();
      assert.ok(await fireTarget.count(), 'a legal empty or enemy fuel tile should be available for fire tactic');
      await fireTarget.click();
      assert.equal(await game.page.locator('[data-testid^="tile-btn-"][data-state="burning"]').count() > 0, true, 'seed 2 fire tactic should start a fire on a legal target');
      await game.page.screenshot({ path: shot, animations: 'disabled' });
      const digestBefore = await game.digest();
      if (await game.get('skip-fx').count()) {
        await game.click('skip-fx');
        assert.equal(await game.digest(), digestBefore, 'skip-fx must not issue a simulation command');
      }
    });
    const bytes = await readFile(shot);
    assert.ok((await stat(shot)).size > 10000);
    t.diagnostic(`battle screenshot bytes=${bytes.length} sha256=${createHash('sha256').update(bytes).digest('hex')}`);
  } finally {
    if (!keep) await rm(proofDir, { recursive: true, force: true });
  }
});
