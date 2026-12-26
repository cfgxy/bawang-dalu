import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LARGE, SMALL, startHarness } from './browser-harness.mjs';

let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
async function screenshot(g, name) {
  if (process.env.M42_SCREENSHOT_DIR && harness.browserName === 'chromium') {
    await g.page.screenshot({ path: resolve(repoRoot, process.env.M42_SCREENSHOT_DIR, `${name}.png`), animations: 'disabled' });
  }
}

for (const viewport of [SMALL, LARGE]) test(`M4.2 safe city cards and officer shortcut at ${viewport.width}×${viewport.height}`, async (t) => {
  await harness.run(t, viewport, async (g) => {
    assert.equal(await g.get('screen-title').isVisible(), true);
    await g.click('btn-title-new-game');
    assert.match(await g.page.locator('.historical-note').innerText(), /剧本编排.*原创示意/);
    if (viewport === LARGE) await screenshot(g, '01-campaign');
    await g.page.reload();
    await g.start('modernized', 8, { scenarioId: 'national-campaign' });
    if (viewport === LARGE) await screenshot(g, '02-strategic-map');
    const card = g.get('city-hover-card');
    const cityHeading = g.get('inspector-city');
    const headingTop = await cityHeading.evaluate((node) => node.getBoundingClientRect().top);
    let floated = 0;
    const fallback = [];
    for (const city of g.state.cities) {
      const button = g.get(`city-btn-${city.id}`);
      await button.hover();
      assert.equal(await card.isVisible(), true, city.name);
      assert.ok((await card.textContent()).includes(city.name));
      if (!city.factionId) assert.equal(await card.locator('[data-front="neutral"]').innerText(), '无主待占');
      const geometry = await card.evaluate((element) => {
        const map = document.querySelector('.map-art').getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        const inset = Math.min(rect.left - map.left, rect.top - map.top, map.right - rect.right, map.bottom - rect.bottom);
        const collision = [...document.querySelectorAll('.city-overlay button')].some((button) => {
          const b = button.getBoundingClientRect();
          return rect.left < b.right && rect.right > b.left && rect.top < b.bottom && rect.bottom > b.top;
        });
        const x = map.left + map.width / 2, y = map.top + map.height / 2;
        return { floating: element.classList.contains('city-hover-card'), width: rect.width, inset, collision,
          center: x > rect.left && x < rect.right && y > rect.top && y < rect.bottom,
          pointerEvents: getComputedStyle(element).pointerEvents };
      });
      assert.equal(geometry.pointerEvents, 'none');
      if (geometry.floating) {
        floated++;
        assert.ok(geometry.inset >= 11.99 && geometry.width <= 248 && !geometry.collision && !geometry.center, JSON.stringify(geometry));
      } else {
        assert.equal(await g.get('inspector-panel').getByTestId('city-hover-card').count(), 1);
        assert.equal(await cityHeading.evaluate((node) => node.getBoundingClientRect().top), headingTop, 'fallback must not shift the inspector');
        const overlap = await card.evaluate((element) => {
          const card = element.getBoundingClientRect();
          return [...element.closest('.inspector').querySelectorAll('button[data-testid^="action-"]')].some((button) => {
            const b = button.getBoundingClientRect();
            return card.left < b.right && card.right > b.left && card.top < b.bottom && card.bottom > b.top;
          });
        });
        assert.equal(overlap, false, 'fallback must not overlay command buttons');
        if (viewport === SMALL && fallback.length === 0) await screenshot(g, '05-hover-1280x720');
        fallback.push(city.name);
      }
      await button.click();
      assert.equal(await button.getAttribute('aria-pressed'), 'true', city.name);
    }
    t.diagnostic(`${harness.browserName} ${viewport.width}×${viewport.height}: ${floated}/24 floating, ${24 - floated}/24 side summaries (${fallback.join('、')}), 24/24 clickable`);
    assert.ok(floated > 0);
    await g.page.mouse.move(0, 0);
    await g.get('city-btn-city-001').focus();
    assert.equal(await card.isVisible(), true);
    assert.match(await card.innerText(), /许昌.*都城/);
    if (viewport === SMALL && fallback.length === 0) await screenshot(g, '05-hover-1280x720');
    await g.page.keyboard.press('Enter');
    assert.equal(await g.text('inspector-city'), '许昌');
    const select = g.get('input-officer');
    assert.deepEqual(await select.locator('optgroup').evaluateAll((nodes) => nodes.map((node) => node.label)), ['本城驻将', '在野名贤', '他城驻将／出征中']);
    const target = g.get('input-target-city');
    assert.deepEqual(await target.locator('optgroup').evaluateAll((nodes) => nodes.map((node) => node.label)), ['直连相邻城池', '同州域城池', '远方城池']);
    assert.match(await target.locator('optgroup option').first().textContent(), /官道/);
    assert.equal(await g.get('input-equipment').locator('option').first().textContent(), '青龙偃月刀 · 兵刃 · 武＋8 · 随身·关羽');
    const chip = g.get('roster-officer-officer-003');
    await chip.click();
    assert.equal(await select.inputValue(), 'officer-003');
    const detail = g.get('officer-detail-card');
    assert.match(await detail.innerText(), /荀彧.*文若/);
    assert.match(await detail.getByTestId('officer-bio').innerText(), /吾之子房.*王佐之风/);
    assert.equal(await detail.locator('progress').count(), 6);
    assert.equal(await detail.locator('.officer-detail-portrait .officer-portrait').getAttribute('width'), '80');
    if (viewport === LARGE) await screenshot(g, '03-officer-detail');
    await g.click('officer-detail-close');
    assert.equal(await detail.count(), 0);
    assert.ok(await chip.evaluate((node) => node === document.activeElement));
    await chip.click();
    await g.get('officer-detail-close').focus();
    await g.page.keyboard.press('Escape');
    assert.equal(await detail.count(), 0);
    assert.ok(await chip.evaluate((node) => node === document.activeElement));
    await g.click('btn-dashboard');
    await g.click('dashboard-tab-officers');
    await g.fill('dashboard-filter-query', '文若');
    assert.equal(await g.page.locator('.officer-card').count(), 1);
    assert.equal(await g.page.locator('.officer-card progress').count(), 6);
  });
});

for (const mode of ['classic', 'modernized']) test(`M4.2 direct movement, duel theater and mode gate (${mode})`, async (t) => {
  await harness.run(t, SMALL, async (g) => {
    await g.start(mode, 8);
    for (const id of ['panel-batch-domestic', 'panel-delegation', 'action-undo']) assert.equal(await g.get(id).count(), Number(mode === 'modernized'));
    await g.expedition('city-002', 'city-003', 'officer-004');
    assert.equal(await g.get('battle-preview-box').count(), Number(mode === 'modernized'));
    assert.equal(await g.attr('battle-mode-move', 'aria-pressed'), 'false');
    assert.equal(await g.attr('tile-btn-2-1', 'data-reachable'), 'true');
    await g.command('tile-btn-2-1', { type: 'battleMove', unitId: 'unit-attacker', x: 2, y: 1 });
    assert.equal(await g.events('event-move-commit').count(), 1);
    assert.equal(await g.attr('battle-mode-move', 'aria-pressed'), 'false');
    await g.click('btn-new-game');
    await g.start(mode, 2);
    await g.expedition('city-001', 'city-005', 'officer-001');
    await g.command('battle-action-duel', { type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' });
    const duel = g.get('modal-pending-duel');
    const duelPortraits = duel.locator('img.officer-portrait[width="64"]');
    assert.equal(await duelPortraits.count(), 2);
    assert.equal(await duelPortraits.evaluateAll((nodes) => nodes.every((node) => node.complete && node.naturalWidth === 256)), true);
    assert.match(await duel.innerText(), /孟德/);
    assert.match(await duel.innerText(), /体力与防御亦影响胜负/);
    for (const index of [0, 1]) assert.ok(Number(await g.attr(`duel-martial-${index}`, 'value')) > 0);
    await g.page.keyboard.press('Escape');
    assert.equal(await duel.isVisible(), true);
    if (mode === 'modernized') await screenshot(g, '04-duel');
    await g.command('duel-decline', { type: 'battleRespondDuel', response: 'decline' });
    assert.equal(await duel.count(), 0);
  });
});

test('M4.2 combat feedback reflects actual resolution, speed and reduced motion', async (t) => {
  await harness.run(t, SMALL, async (g) => {
    await g.page.emulateMedia({ reducedMotion: 'reduce' });
    await g.start('modernized', 6);
    await g.expedition('city-001', 'city-005', 'officer-001');
    await g.click('speed-2x');
    await g.tactic();
    assert.match(await g.text('battle-feedback'), /扰乱 · −130 兵/);
    assert.equal(await g.page.locator('.combat-feedback').getAttribute('data-speed'), '2x');
    assert.equal(await g.page.locator('.tactic-ray').isVisible(), false);
    await g.click('btn-new-game');
    await g.start('modernized', 2);
    await g.expedition('city-001', 'city-005', 'officer-001');
    await g.click('speed-skip');
    await g.tactic();
    assert.match(await g.text('battle-feedback'), /扰乱 · 未成/);
    assert.equal(await g.page.locator('.combat-feedback').getAttribute('data-speed'), 'skip');
    assert.equal(await g.page.locator('.tactic-ray').count(), 0);
  });
});
