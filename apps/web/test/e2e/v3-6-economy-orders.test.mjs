import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

test(`HUD order budget and dynamic levy preview (${browser})`, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 736, { playerFactionId: 'faction-001' });
    assert.ok(Number(await game.text('hud-orders-available')) >= 0);
    assert.ok(Number(await game.text('hud-orders-limit')) > 0);
    assert.ok(Number(await game.text('hud-idle-officers')) > 0);
    await game.click('hud-orders-help');
    assert.match(await game.page.locator('[data-testid="hud-commands"]').innerText(), /min\(城数×5 - 已用, 待命将\)/);
    await game.page.keyboard.press('Escape');
    assert.equal(await game.get('hud-orders-help').getAttribute('aria-expanded'), 'false');
    await game.city('city-001');
    await game.openAction('military', 'levy');
    const eligible = game.state.officers.filter((item) => item.cityId === 'city-001' && item.factionId === game.playerFactionId && item.status === 'stationed' && !item.actedStrategicThisTurn).sort((a, b) => b.baseAttributes.command - a.baseAttributes.command);
    assert.ok(eligible.length > 1);
    const select = game.get('levy-officer-select');
    assert.equal(await select.isVisible(), true);
    await game.select('levy-officer-select', eligible[0].id);
    const firstCap = Number(await game.text('levy-cap'));
    const firstGold = Number(await game.text('levy-cost-gold'));
    await game.select('levy-officer-select', eligible[1].id);
    const secondCap = Number(await game.text('levy-cap'));
    assert.notEqual(firstCap, secondCap);
    assert.ok(firstGold >= 0);
    assert.ok(Number(await game.text('levy-cost-food')) >= 0);
  });
});
