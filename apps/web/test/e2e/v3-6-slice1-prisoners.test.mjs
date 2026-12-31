import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { computeFactionOrderBudget, createGame, serializeSave } from '@bawang-dalu/core-sim';
import { SMALL, startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

test(`personnel dock shows prisoner shortcuts and live success odds (${browser})`, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    const state = createGame('modernized', 736, { scenarioId: 'national-campaign' });
    const faction = state.factions.find((item) => item.id === 'faction-001');
    const city = state.cities.find((item) => item.factionId === faction.id && item.stationedOfficers.length < 4);
    const enemy = state.factions.find((item) => item.id !== faction.id && !item.ended);
    const prisoner = state.officers.find((item) => item.factionId === enemy.id && item.id !== enemy.rulerOfficerId && item.id !== enemy.successorOfficerId && item.status !== 'dead');
    for (const place of state.cities) place.stationedOfficers = place.stationedOfficers.filter((id) => id !== prisoner.id);
    prisoner.status = 'captured'; prisoner.captorFactionId = faction.id; prisoner.cityId = null;
    for (const owner of state.factions) { const budget = computeFactionOrderBudget(state, owner.id); owner.orderCap = budget.orderCap; owner.commandsRemaining = budget.availableOrders; }
    await game.page.evaluate((save) => localStorage.setItem('bawang-dalu:save', save), serializeSave(state));
    await game.click('btn-open-load');
    await game.click('btn-load-local');
    game.syncState(state);
    await game.city(city.id);
    await game.click('dock-personnel');
    assert.match(await game.text('city-tabpanel-personnel'), new RegExp(`己方俘虏.*1`));
    assert.equal(await game.get(`action-persuade-prisoner-${prisoner.id}`).count(), 1);
    assert.match(await game.text(`action-persuade-prisoner-${prisoner.id}`), /成功率 \d+%/);
    assert.equal(await game.get(`action-release-prisoner-${prisoner.id}`).count(), 1);
    assert.equal(await game.get(`action-dismiss-prisoner-${prisoner.id}`).count(), 1);
  });
});
