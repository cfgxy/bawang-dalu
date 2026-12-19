import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { LARGE, SMALL, startHarness } from './browser-harness.mjs';

const scenarioId = 'national-campaign';
const human = 'faction-001';

describe('M3.3 production Chromium UX', () => {
  let harness;
  before(async () => { harness = await startHarness(); });
  after(async () => { await harness?.close(); });
  for (const viewport of [SMALL, LARGE]) test(`24-city map and essential controls at ${viewport.width}×${viewport.height}`, async (t) => {
    await harness.run(t, viewport, async (g) => {
      assert.equal(await g.attr(`scenario-${scenarioId}`, 'aria-pressed'), 'true');
      await g.layout(['btn-start-game', 'btn-open-load', 'faction-choice-faction-006'], { canvas: false });
      await g.start('modernized', 8, { scenarioId, playerFactionId: 'faction-006', aiDifficulty: 'advanced' });
      await g.layout(['btn-save-load', 'btn-new-game', 'city-btn-city-001', 'action-dispatch-expedition', 'action-end-turn']);
      const positions = await g.get('game-canvas').evaluate((canvas) => {
        const map = canvas.getBoundingClientRect();
        const buttons = [...canvas.parentElement.querySelectorAll('button.city-button')];
        const boxes = buttons.map((button) => button.getBoundingClientRect());
        const clipped = []; const overlapping = []; const blocked = [];
        let minClearance = Infinity; let minMargin = Infinity;
        for (const [index, a] of boxes.entries()) {
          const margin = Math.min(a.left - map.left, a.top - map.top, map.right - a.right, map.bottom - a.bottom);
          minMargin = Math.min(minMargin, margin);
          if (margin < 0) clipped.push(index);
          if (!buttons[index].contains(document.elementFromPoint((a.left + a.right) / 2, (a.top + a.bottom) / 2))) blocked.push(index);
          for (const [other, b] of boxes.slice(index + 1).entries()) {
            const dx = Math.max(a.left - b.right, b.left - a.right);
            const dy = Math.max(a.top - b.bottom, b.top - a.bottom);
            minClearance = Math.min(minClearance, Math.max(dx, dy));
            if (dx < 0 && dy < 0) overlapping.push([index, index + 1 + other]);
          }
        }
        return { count: boxes.length, width: map.width, height: map.height, clipped, overlapping, blocked, minClearance, minMargin };
      });
      assert.equal(positions.count, 24);
      assert.deepEqual([positions.clipped, positions.overlapping, positions.blocked], [[], [], []]);
      t.diagnostic(`24 cities, 276 pairs, 0 overlap/clip/block; map=${positions.width}×${positions.height}; min-axis gap=${positions.minClearance.toFixed(2)}px; minimum canvas-edge margin=${positions.minMargin.toFixed(2)}px`);
      await g.city('city-001');
      assert.equal(await g.attr('city-btn-city-001', 'aria-pressed'), 'true');
    });
  });

  test('dashboard batch, registry, navigation, help, speed and storage', async (t) => {
    await harness.run(t, SMALL, async (g) => {
      await g.click('btn-open-tutorial');
      assert.equal(await g.get('tutorial-prev').isDisabled(), true);
      for (let step = 0; step < 3; step++) await g.click('tutorial-next');
      assert.equal(await g.get('tutorial-next').isDisabled(), true);
      await g.click('btn-close-tutorial');
      await g.click('btn-open-help');
      assert.equal(await g.get('modal-help').isVisible(), true);
      await g.click('btn-close-help');
      await g.start('modernized', 8, { scenarioId });
      const baseline = await g.digest();
      await g.click('speed-2x');
      assert.equal(await g.attr('speed-2x', 'aria-pressed'), 'true');
      assert.equal(await g.get('speed-2x').evaluate((element) => getComputedStyle(element).transitionDuration.split(',')[0]), '0.12s');
      await g.click('speed-skip');
      assert.equal(await g.digest(), baseline);
      await g.click('btn-audio-mute');
      assert.equal(await g.attr('btn-audio-mute', 'data-muted'), 'true');
      await g.domestic('developFarm', 'develop-farm');
      await g.click('btn-dashboard');
      assert.equal(await g.get('dashboard-alerts').isVisible(), true);
      await g.click('dashboard-select-own-cities');
      const beforeBatch = await g.digest();
      assert.match(await g.text('dashboard-batch-error'), /命令已用完/);
      await g.click('dashboard-batch-commit');
      assert.equal(await g.digest(), beforeBatch);
      assert.equal(await g.page.locator('[data-testid^="dashboard-select-city-"]:checked').count(), 4);
      await g.click('dashboard-select-batch-fit');
      await g.select('dashboard-batch-kind', 'buildDefense');
      assert.match(await g.text('dashboard-batch-summary'), /金 90/);
      const commands = g.state.cities.filter(({ factionId }) => factionId === human).slice(0, 3).map(({ id }) => ({ type: 'buildDefense', factionId: human, cityId: id }));
      await g.command('dashboard-batch-commit', { type: 'batchDomestic', factionId: human, commands });
      await g.click('dashboard-tab-officers');
      const sigs = await g.get('modal-dashboard').locator('[data-portrait-sig]').evaluateAll((items) => items.map((item) => item.dataset.portraitSig));
      assert.equal(sigs.length, 96);
      assert.equal(new Set(sigs).size, 96);
      await g.click('dashboard-tab-diplomacy');
      assert.equal(await g.get('diplomacy-truce-duration-faction-002').locator('option').count(), 12);
      await g.click('dashboard-tab-cities');
      await g.click('dashboard-jump-city-city-002');
      assert.equal(await g.attr('city-btn-city-002', 'aria-pressed'), 'true');
      await g.click('btn-save-load');
      assert.match(await g.text('autosave-slot-0'), /九州风云/);
      const download = g.page.waitForEvent('download');
      await g.click('btn-export-json');
      const file = await download;
      assert.equal(file.suggestedFilename(), 'national-campaign-save.json');
      assert.equal(JSON.parse(await readFile(await file.path(), 'utf8')).stateDigest, await g.digest());
      assert.equal(await g.slot(), null);
      await g.click('btn-load-autosave-0');
      assert.equal(await g.digest(), baseline);
      assert.equal((await g.page.reload())?.status(), 200);
      await g.click('btn-open-load');
      await g.click('btn-load-autosave-0');
      assert.equal(await g.digest(), baseline);
      assert.equal(await g.attr('btn-audio-mute', 'data-muted'), 'true');
    });
  });
});
