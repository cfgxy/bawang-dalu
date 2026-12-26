import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startHarness, SMALL } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(browser); });
after(async () => { await harness?.close(); });

test(`v3.2 FE combat surfaces (${browser})`, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 2, { scenarioId: 'national-campaign', ruleset: 'v3-p1', playerFactionId: 'faction-003', autoAi: true });
    await game.city('city-009');
    await game.click('dock-military');
    assert.equal(await game.get('city-tabpanel-military').isVisible(), true);
    assert.equal(await game.get('military-troop-summary').count(), 1);
    assert.equal(await game.get('action-refill-all').count(), 1);
    assert.equal(await game.get('action-refill-officer').count(), 1);
  });
});
