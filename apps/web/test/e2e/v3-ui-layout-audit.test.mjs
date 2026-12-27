import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { startHarness } from './browser-harness.mjs';

const browserName = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const viewports = [
  { width: 1440, height: 900 }, { width: 1280, height: 720 },
  { width: 844, height: 390 }, { width: 390, height: 844 },
];
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function withProofDir(run) {
  const configured = process.env.V3_UI_AUDIT_PROOF_DIR;
  const directory = configured ? resolve(configured) : await mkdtemp(join(tmpdir(), 'v3-ui-audit-'));
  await mkdir(directory, { recursive: true });
  try { await run(directory); }
  finally { if (!configured) await rm(directory, { recursive: true, force: true }); }
}

async function audit(page) {
  const result = await page.evaluate(() => {
    const visible = (element) => {
      if (!element) return false;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const inputs = [...document.querySelectorAll('input[type=checkbox], input[type=radio]')].filter(visible).map((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    const clipped = [...document.querySelectorAll('button, h1, h2, h3')].filter(visible).filter((element) => element.scrollWidth > element.clientWidth + 2).map((element) => ({ text: element.textContent?.trim(), scroll: element.scrollWidth, client: element.clientWidth, rect: Math.round(element.getBoundingClientRect().width), parent: element.parentElement?.className }));
    const atlas = document.querySelector('[data-testid=atlas]');
    const rect = (element) => {
      if (!element || !visible(element)) return null;
      const box = element.getBoundingClientRect();
      return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
    };
    const overlaps = (a, b) => Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
    const atlasBox = rect(atlas);
    const canvasBox = rect(atlas?.querySelector('[data-testid=game-canvas]'));
    const visibleCityBoxes = [...document.querySelectorAll('[data-testid^="city-btn-"]')].map(rect).filter(Boolean);
    const codexOverflow = [...document.querySelectorAll('[data-testid=codex-filter] select, [data-testid=codex-filter] input')]
      .filter(visible).filter((element) => {
        const child = element.getBoundingClientRect();
        const parent = element.closest('fieldset')?.getBoundingClientRect() ?? element.parentElement?.getBoundingClientRect();
        return parent && child.right > parent.right + 1;
      }).map((element) => { const child = element.getBoundingClientRect(); const parent = element.closest('fieldset')?.getBoundingClientRect(); return { tag: element.outerHTML, child: [child.left, child.right, child.width], parent: parent && [parent.left, parent.right, parent.width] }; });
    const hud = document.querySelector('.shell[data-ruleset^="v3-"] > .hud');
    const titleVisible = visible(document.querySelector('[data-testid=screen-title]'));
    const titleCanvas = titleVisible ? rect(document.querySelector('.title-relief canvas')) : null;
    const duelVisible = visible(document.querySelector('.duel-matchup'));
    const duelBounds = duelVisible ? [...document.querySelectorAll('.duel-side')].filter(visible).map((card) => {
      const parent = card.getBoundingClientRect();
      return [...card.querySelectorAll('.duel-martial, .duel-martial b')].filter(visible).map((child) => {
        const box = child.getBoundingClientRect();
        return { childLeft: box.left, childRight: box.right, cardLeft: parent.left, cardRight: parent.right };
      });
    }).flat() : [];
    const hudActions = document.querySelector('.shell[data-ruleset^="v3-"] > .hud .hud-actions');
    const hudActionBounds = innerWidth === 390 && visible(hudActions)
      ? { right: hudActions.getBoundingClientRect().right, overflowX: getComputedStyle(hudActions).overflowX, scrollWidth: hudActions.scrollWidth, clientWidth: hudActions.clientWidth }
      : null;
    const seasonIncome = document.querySelector('.shell[data-ruleset^="v3-"] > .hud .season-income-bar');
    const strategic = Boolean(atlas && !document.querySelector('.tactical-art'));
    const strategicRects = strategic ? {
      hud: rect(hud), cityCard: (() => { const card = document.querySelector('.inspector'); return card?.getAttribute('data-open') === 'true' ? null : rect(card); })(),
      controls: rect(document.querySelector('.atlas-controls')), dock: rect(document.querySelector('.strategic-dock')),
    } : null;
    return {
      scrollWidth: document.documentElement.scrollWidth,
      width: innerWidth,
      height: innerHeight,
      inputs,
      clipped,
      actionBox: (() => { const element = document.querySelector('.intro-actions'); return element ? { width: element.clientWidth, columns: getComputedStyle(element).gridTemplateColumns } : null; })(),
      atlasRatio: atlas ? Number(atlas.dataset.worldWidth) / Number(atlas.dataset.worldHeight) : null,
      atlasBox,
      canvasBox,
      visibleCityBoxes,
      codexOverflow,
      hudHeightClips: hud ? hud.scrollHeight > hud.clientHeight + 2 : false,
      strategicRects,
      typography: ['body', 'button.primary', '.city-button.national', '.hud dd', '.strategic-dock button'].map((selector) => {
        const element = document.querySelector(selector);
        return element ? getComputedStyle(element).fontFamily : '';
      }),
      hudInk: hud ? getComputedStyle(hud.querySelector('dd')).color : '',
      inspectorInk: document.querySelector('.shell[data-ruleset^="v3-"] .inspector h2') ? getComputedStyle(document.querySelector('.shell[data-ruleset^="v3-"] .inspector h2')).color : '',
      titleVisible,
      titleCanvasRatio: titleCanvas ? titleCanvas.width / titleCanvas.height : null,
      duelBounds,
      hudActionBounds,
      seasonIncomeBackground: visible(seasonIncome) ? getComputedStyle(seasonIncome).backgroundColor : '',
    };
  });
  assert.ok(result.scrollWidth <= result.width, `page overflow: ${JSON.stringify(result)}`);
  assert.ok(result.inputs.every(({ width, height }) => width >= 12 && width <= 26 && height >= 12 && height <= 26), `deformed form control: ${JSON.stringify(result.inputs)}`);
  assert.deepEqual(result.clipped, [], `clipped primary text: ${JSON.stringify(result)}`);
  if (result.atlasRatio !== null) assert.ok(result.atlasRatio >= 1.2, `distorted atlas: ${result.atlasRatio}`);
  if (result.atlasBox) {
    assert.ok(result.atlasBox.width >= 300 && result.atlasBox.height >= 260, `collapsed atlas: ${JSON.stringify(result.atlasBox)}`);
    assert.ok(result.canvasBox && result.canvasBox.width >= 300 && result.canvasBox.height >= 260, `collapsed atlas canvas: ${JSON.stringify(result.canvasBox)}`);
    assert.ok(result.visibleCityBoxes.some(({ left, right, top, bottom }) => {
      const cx = (left + right) / 2; const cy = (top + bottom) / 2;
      return cx >= 0 && cx <= result.width && cy >= 0 && cy <= result.height;
    }), 'no city button is visible in the viewport');
  }
  assert.deepEqual(result.codexOverflow, [], `codex filter field overflow: ${JSON.stringify(result.codexOverflow)}`);
  assert.ok(result.typography.filter(Boolean).every((family) => family.toLowerCase().includes('serif') && !family.toLowerCase().includes('sans-serif')), `classical type stack changed: ${JSON.stringify(result.typography)}`);
  if (result.hudInk) assert.notEqual(result.hudInk, 'rgb(37, 39, 31)', 'HUD text reverted to low contrast');
  if (result.inspectorInk) assert.notEqual(result.inspectorInk, 'rgb(37, 39, 31)', 'city heading reverted to low contrast');
  if (result.titleVisible) assert.ok(result.titleCanvasRatio >= 1.45 && result.titleCanvasRatio <= 1.75, `distorted title terrain canvas: ${result.titleCanvasRatio}`);
  for (const bounds of result.duelBounds) {
    assert.ok(bounds.childRight <= bounds.cardRight + 1 && bounds.childLeft >= bounds.cardLeft - 1, `duel martial content overflows its card: ${JSON.stringify(bounds)}`);
  }
  if (result.hudActionBounds) {
    assert.ok(result.hudActionBounds.right <= result.width + 1, `HUD action rail clips right edge: ${JSON.stringify(result.hudActionBounds)}`);
    assert.equal(result.hudActionBounds.overflowX, 'auto', `HUD actions should scroll horizontally: ${JSON.stringify(result.hudActionBounds)}`);
  }
  if (result.seasonIncomeBackground) assert.notEqual(result.seasonIncomeBackground, 'rgb(82, 105, 91)', 'season income pill reverted to light olive');
  assert.equal(result.hudHeightClips, false, 'HUD clips its own height');
  if (result.strategicRects) {
    const { hud, cityCard, controls, dock } = result.strategicRects;
    for (const [name, a, b] of [['hud/city-card', hud, cityCard], ['hud/atlas-controls', hud, controls], ['hud/dock', hud, dock], ['city-card/atlas-controls', cityCard, controls], ['city-card/dock', cityCard, dock], ['atlas-controls/dock', controls, dock]]) {
      assert.equal(Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top), false, `strategic overlap ${name}: ${JSON.stringify(result.strategicRects)}`);
    }
  }
}

test(`v3 UI layout audit (${browserName})`, async (t) => {
  await withProofDir(async (proofDir) => {
    for (const [index, viewport] of viewports.entries()) {
      await harness.run(t, viewport, async (game) => {
        await audit(game.page);
        if (browserName === 'chromium' && index === 1) await game.page.screenshot({ path: join(proofDir, '01-title-1280x720.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 3) await game.page.screenshot({ path: join(proofDir, '02-title-390x844.png'), animations: 'disabled' });
        await game.click('btn-title-new-game');
        await game.click('scenario-national-campaign');
        await game.click('ruleset-v3-p2');
        await audit(game.page);
        await game.click('newgame-next-scenario');
        await audit(game.page);
        if (browserName === 'chromium' && index === 1) await game.page.screenshot({ path: join(proofDir, '03-ruler-select-1280x720.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 3) await game.page.screenshot({ path: join(proofDir, '04-ruler-select-390x844.png'), animations: 'disabled' });
        const nextRuler = await game.get('newgame-next-ruler').boundingBox();
        if (viewport.width === 1280 && viewport.height === 720) assert.ok(nextRuler && nextRuler.y + nextRuler.height <= 720, `ruler next button clipped: ${JSON.stringify(nextRuler)}`);
        await game.click('newgame-next-ruler');
        await audit(game.page);
        if (browserName === 'chromium' && index === 1) await game.page.screenshot({ path: join(proofDir, '05-confirm-1280x720.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 3) await game.page.screenshot({ path: join(proofDir, '06-confirm-390x844.png'), animations: 'disabled' });
        const start = await game.get('btn-start-game').boundingBox();
        if (viewport.width === 1280 && viewport.height === 720) assert.ok(start && start.y + start.height <= 720, `start button clipped: ${JSON.stringify(start)}`);
        await game.page.reload();
        await game.start('modernized', 21, { scenarioId: 'national-campaign', ruleset: 'v3-p2', playerFactionId: 'faction-003', autoAi: true });
        await audit(game.page);
        const atlas = game.get('atlas');
        assert.equal(await atlas.isVisible(), true);
        if (browserName === 'chromium' && index === 2) await game.page.screenshot({ path: join(proofDir, '09-atlas-844x390.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 3) await game.page.screenshot({ path: join(proofDir, '08-atlas-390x844.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 1) await game.page.screenshot({ path: join(proofDir, '07-atlas-1280x720.png'), animations: 'disabled' });
        await game.get('atlas-fit').evaluate((element) => element.click());
        await game.get('atlas-locate').evaluate((element) => element.click());
        if (viewport.width === 390 && viewport.height === 844) {
          const keji = game.page.locator('.city-button.national').filter({ hasText: '会稽' });
          const kejiBox = await keji.boundingBox();
          const controlsBox = await game.page.locator('.atlas-controls').boundingBox();
          const dockBox = await game.page.locator('.strategic-dock').boundingBox();
          assert.ok(kejiBox && kejiBox.y + kejiBox.height <= 844, `会稽 must stay in the portrait viewport: ${JSON.stringify(kejiBox)}`);
          for (const [name, box] of [['atlas-controls', controlsBox], ['strategic-dock', dockBox]]) {
            assert.ok(box && !(kejiBox.x < box.x + box.width && kejiBox.x + kejiBox.width > box.x && kejiBox.y < box.y + box.height && kejiBox.y + kejiBox.height > box.y),
              `会稽 overlaps ${name}: ${JSON.stringify({ kejiBox, box })}`);
          }
          for (const selector of ['.hud-actions button', '.atlas-controls button', '.strategic-dock button']) {
            const heights = await game.page.locator(selector).evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height));
            assert.ok(heights.length && heights.every((height) => height >= 44), `small touch target in ${selector}: ${JSON.stringify(heights)}`);
          }
        }
        await game.click('dock-domestic');
        await audit(game.page);
        if (proofDir && browserName === 'chromium' && viewport.width === 1280 && viewport.height === 720) {
          await game.page.screenshot({ path: join(proofDir, '01-strategy-1280x720.png'), animations: 'disabled' });
        }
        if (proofDir && browserName === 'chromium' && viewport.width === 390 && viewport.height === 844) {
          await game.page.screenshot({ path: join(proofDir, '02-strategy-390x844.png'), animations: 'disabled' });
        }
        if (viewport.width === 1280 && viewport.height === 720) {
          const market = await game.get('input-market-amount').boundingBox();
          const footer = await game.page.locator('.inspector[data-open=true] .turn-footer').boundingBox();
          const footerStyle = await game.page.locator('.inspector[data-open=true] .turn-footer').evaluate((element) => ({ position: getComputedStyle(element).position, display: getComputedStyle(element).display, parent: element.parentElement?.className }));
          assert.ok(market && (!footer || market.y + market.height <= footer.y + 1), `turn footer obscures market quantity: ${JSON.stringify({ market, footer, footerStyle })}`);
        }
      });
    }
    await harness.run(t, { width: 390, height: 844 }, async (game) => {
      await game.click('btn-title-new-game');
      await game.click('newgame-next-scenario');
      await game.click('newgame-next-ruler');
      await game.click('btn-back-title');
      await game.click('btn-open-codex');
      await audit(game.page);
      if (browserName === 'chromium') await game.page.screenshot({ path: join(proofDir, '10-codex-390x844.png'), animations: 'disabled' });
    });
    await harness.run(t, { width: 390, height: 844 }, async (game) => {
      await game.click('btn-open-custom-faction');
      await audit(game.page);
    });
    await harness.run(t, { width: 1280, height: 720 }, async (game) => {
      await game.start('modernized', 8);
      await game.expedition('city-002', 'city-003', 'officer-004');
      await audit(game.page);
      if (browserName === 'chromium') await game.page.screenshot({ path: join(proofDir, '11-battle-1280x720.png'), animations: 'disabled' });
    });
    await harness.run(t, { width: 390, height: 844 }, async (game) => {
      await game.start('modernized', 2);
      await game.expedition('city-001', 'city-005', 'officer-001');
      await game.command('battle-action-duel', { type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' });
      await audit(game.page);
      if (browserName === 'chromium') await game.page.screenshot({ path: join(proofDir, '12-duel-390x844.png'), animations: 'disabled' });
    });
    await harness.run(t, { width: 1280, height: 720 }, async (game) => {
      await game.start('modernized', 14, { scenarioId: 'national-campaign', ruleset: 'v3-p2', playerFactionId: 'faction-003', autoAi: true });
      await game.city('city-009');
      await game.click('dock-military');
      await game.select('input-target-city', 'city-012');
      await game.select('input-officer', 'officer-022');
      await game.fill('input-amount', '100');
      await game.click('btn-open-formation');
      await game.click('formation-pick-snake');
      const available = game.state.officers.filter((officer) => officer.cityId === 'city-009' && officer.troops > 0).slice(0, 2);
      const slots = game.page.locator('[data-testid^="formation-slot-"] input');
      for (let index = 0; index < await slots.count(); index++) {
        const title = await game.get(`formation-slot-${index}`).innerText();
        if (available.some((officer) => title.startsWith(officer.name))) await slots.nth(index).check();
      }
      await game.click('formation-commander-officer-022');
      await game.command('formation-confirm', { type: 'dispatchExpedition', factionId: game.playerFactionId, sourceCityId: 'city-009', targetCityId: 'city-012', commanderId: 'officer-022', officerIds: available.map(({ id }) => id), supplyFood: 100, formation: 'snake' });
      await audit(game.page);
      if (browserName === 'chromium') await game.page.screenshot({ path: join(proofDir, '13-v3-battle-1280x720.png'), animations: 'disabled' });
    });
  });
});
