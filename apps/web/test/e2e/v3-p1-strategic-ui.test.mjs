import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

test(`v3-p1 default strategic shell and immediate command result (${browser})`, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    assert.equal(await game.attr('ruleset-v3-p1', 'aria-pressed'), 'true');
    await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', ruleset: 'v3-p1', autoAi: true });
    for (const id of ['layer-factions', 'layer-supply', 'layer-forces', 'layer-roads', 'atlas-zoom-in', 'atlas-zoom-out', 'atlas-fit', 'atlas-locate']) {
      assert.equal(await game.get(id).isVisible(), true, `${id} should be visible`);
    }
    assert.equal(await game.get('city-card').isVisible(), true);
    assert.equal(await game.get('action-end-turn').count(), 1);
    await game.click('dock-domestic');
    assert.equal(await game.get('inspector-panel').getAttribute('data-open'), 'true');
    await game.domestic('developFarm', 'develop-farm');
    assert.equal(await game.get('result-card').isVisible(), true);
    assert.equal(await game.get('result-card').getAttribute('data-scene'), 'farm');
    assert.equal(await game.get('repeat-command').isVisible(), true);
  });
});
