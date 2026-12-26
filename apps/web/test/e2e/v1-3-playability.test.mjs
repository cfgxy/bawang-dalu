import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSave } from '@bawang-dalu/core-sim';
import { SMALL, startHarness, threatenedCapitalSave } from './browser-harness.mjs';

let harness;
const scenarioId = 'national-campaign';
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const rawKeys = /event-[a-z-]+|faction-\d+|city-\d+|officer-\d+|tactic-[a-z-]+|recruitOfficer/;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function screenshot(g, name) {
  if (process.env.V13_SCREENSHOT_DIR && harness.browserName === 'chromium') {
    await g.page.screenshot({ path: resolve(repoRoot, process.env.V13_SCREENSHOT_DIR, name), animations: 'disabled' });
  }
}

function observeBattleMounts(g) {
  return g.page.evaluate(() => {
    window.battleMounts = 0;
    const selector = '[data-testid="battle-round"], [data-testid="modal-pending-duel"]';
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes) for (const node of addedNodes) {
        if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) window.battleMounts++;
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

for (const mode of ['modernized', 'classic']) test(`A1–A5: ${mode} seed 1 reaches February in one click; briefing stays out of the way`, async (t) => {
  await harness.run(t, SMALL, async (g) => {
    await g.page.emulateMedia({ reducedMotion: 'reduce' });
    await g.start(mode, 1, { scenarioId, autoAi: true, defaultMode: mode === 'modernized' });
    await observeBattleMounts(g);
    assert.equal(await g.get('toggle-manual-ai').isChecked(), false);
    await g.layout(['action-dispatch-expedition', 'action-end-turn', 'btn-briefing-jump']);
    assert.equal(await g.get('action-develop-farm').isEnabled(), true);
    await g.city('city-002');
    await g.click('city-tab-personnel');
    const candidate = g.state.officers.find(({ status, discoveryCityId, availableFromYear }) => status === 'inactive'
      && discoveryCityId === 'city-002' && (availableFromYear ?? 200) <= g.state.year);
    assert.ok(candidate && !candidate.discovered);
    await g.select('input-officer', candidate.id);
    assert.equal(await g.get('action-recruit-officer').isEnabled(), false);
    const recruiterId = g.state.cities.find(({ id }) => id === 'city-002').stationedOfficers[0];
    await g.select('input-officer', recruiterId);
    await g.command('action-search-city', { type: 'searchCity', factionId: g.playerFactionId, cityId: 'city-002', officerId: recruiterId });
    assert.equal(g.state.officers.find(({ id }) => id === candidate.id).discovered, true);
    await g.select('input-officer', candidate.id);
    assert.equal(await g.get('action-recruit-officer').isEnabled(), true);
    await g.city('city-001');
    const height = (await g.get('game-canvas').boundingBox()).height;
    const beforeClicks = g.commandClicks;
    await g.end();
    assert.equal(g.commandClicks - beforeClicks, 1);
    assert.equal(await g.text('hud-date'), '200 年 2 月');
    assert.equal(await g.page.evaluate(() => window.battleMounts), 0);
    assert.equal(await g.get('battle-settlement-banner').count(), 0);
    assert.ok(await g.events('event-battle-settlement').count() > 0);
    await g.layout(['action-dispatch-expedition', 'action-end-turn']);
    const brief = g.get('monthly-briefing');
    assert.equal(await brief.evaluate((node) => node.open), false);
    await g.click('btn-briefing-jump');
    assert.equal(await brief.evaluate((node) => node.open), true);
    assert.match(await brief.innerText(), /200 年 2 月/);
    assert.match(await brief.innerText(), /领土变化[\s\S]*损兵[\s\S]*玩家风险[\s\S]*下月建议/);
    assert.ok(await brief.getByTestId('briefing-suggestion').count() <= 3);
    assert.doesNotMatch(await brief.innerText(), rawKeys);
    assert.equal((await g.get('game-canvas').boundingBox()).height, height);
    t.diagnostic(`${harness.browserName} ${mode}: 1 end-turn click, 0 additional clicks, 0 unrelated battle mounts, ${await g.events('event-battle-settlement').count()} background settlements`);
    if (mode === 'modernized') await screenshot(g, '01-briefing-month2-1280x720.png');
  });
});

test('player expedition opens a spaced tactical map and produces a localized settlement', async (t) => {
  await harness.run(t, SMALL, async (g) => {
    await g.start('modernized', 1, { scenarioId, autoAi: true });
    await g.expedition('city-001', 'city-004', 'officer-001');
    assert.equal(await g.get('battle-round').isVisible(), true);
    assert.equal(await g.get('battle-board-9x7').locator('button').count(), 63);
    assert.match(await g.attr('tile-btn-0-1', 'aria-label'), /曹操/);
    assert.match(await g.attr('tile-btn-7-3', 'aria-label'), /中立守军/);
    assert.match(await g.text('battle-troop-trait'), /移动 4 格|降低 10%|射程 2 格/);
    assert.match(await g.text('battle-tactic-description'), /需习得.*消耗 \d+ 体力，持续.*轮/);
    const targetBox = await g.get('battle-input-target').boundingBox();
    const tacticBox = await g.get('battle-input-tactic').boundingBox();
    assert.ok(targetBox && tacticBox && targetBox.y === tacticBox.y && targetBox.x + targetBox.width < tacticBox.x);
    assert.ok(Math.abs(tacticBox.width / targetBox.width - 1.35) < 0.02, 'tactics should have the wider column');
    await screenshot(g, '02-battle-spacing-1280x720.png');
    await g.retreat();
    assert.equal(await g.get('battle-round').count(), 0);
    const settlement = await g.text('battle-settlement-banner');
    const playerName = g.state.factions.find(({ id }) => id === g.playerFactionId).name;
    assert.equal(settlement, `濮阳战斗结算：${playerName}对中立守军，守城方获胜。攻方损兵 15 人，守方损兵 0 人，剩余城防 0。\n收起`);
    assert.doesNotMatch(settlement, rawKeys);
  });
});

test('manual AI persists and a single step can resolve an entire unrelated battle without mounting tactics', async (t) => {
  await harness.run(t, SMALL, async (g) => {
    await g.start('classic', 1, { scenarioId, autoAi: true });
    await g.get('toggle-manual-ai').check();
    g.autoAi = false;
    await observeBattleMounts(g);
    await g.end();
    assert.equal(await g.text('hud-date'), '200 年 1 月');
    let settlementStep = false;
    for (let guard = 0; guard < 30 && g.state.month < 1; guard++) {
      const before = g.commands.length;
      await g.ai('step');
      if (g.commands.length - before > 1) settlementStep = true;
      assert.equal(await g.get('battle-round').count(), 0);
    }
    assert.ok(settlementStep);
    assert.equal(await g.page.evaluate(() => window.battleMounts), 0);
    assert.equal(await g.text('hud-date'), '200 年 2 月');
    await g.page.reload();
    await g.openConfirm({ scenarioId: 'national-campaign', ruleset: 'v2' });
    await g.click('btn-start-game');
    assert.equal(await g.get('toggle-manual-ai').isChecked(), true);
  });
});

test('a genuine enemy siege interrupts auto progression and tactical handoff returns automatically', async (t) => {
  await harness.run(t, SMALL, async (g) => {
    await g.start('modernized', 70, { scenarioId, autoAi: true });
    const save = threatenedCapitalSave();
    await g.click('btn-save-load');
    await g.fill('input-import-json', save);
    await g.click('btn-import-json');
    g.syncState(loadSave(save));
    await g.end();
    assert.equal(await g.get('battle-round').isVisible(), true);
    assert.equal(g.state.battle.targetCityId, 'city-001');
    assert.equal(g.activeFaction, g.playerFactionId);
    assert.equal(await g.get('battle-action-retreat').isEnabled(), true);
    const before = g.commands.length;
    await g.battleEnd();
    assert.ok(g.commands.length - before > 1);
    assert.ok(g.activeFaction === g.playerFactionId || !g.state.battle || g.state.battle.pendingDuel || g.state.ended);
    assert.equal(await g.get('action-ai-step').count(), 0);
  });
});
