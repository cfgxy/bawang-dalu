import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { startHarness } from './browser-harness.mjs';

const browserName = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const viewports = [
  { width: 1440, height: 900 }, { width: 1280, height: 720 },
  { width: 844, height: 390 }, { width: 390, height: 844 }, { width: 360, height: 780 },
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
    const hud = document.querySelector('.shell > .hud');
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
    const hudActions = document.querySelector('.shell > .hud .hud-actions');
    const hudActionBounds = innerWidth === 390 && visible(hudActions)
      ? { right: hudActions.getBoundingClientRect().right, overflowX: getComputedStyle(hudActions).overflowX, scrollWidth: hudActions.scrollWidth, clientWidth: hudActions.clientWidth }
      : null;
    const seasonIncome = document.querySelector('.shell > .hud .season-income-bar');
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
      inspectorInk: document.querySelector('.shell .inspector h2') ? getComputedStyle(document.querySelector('.shell .inspector h2')).color : '',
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

async function startV3Siege(game) {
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
}

test(`v3 UI layout audit (${browserName})`, async (t) => {
  await withProofDir(async (proofDir) => {
    for (const [index, viewport] of viewports.entries()) {
      await harness.run(t, viewport, async (game) => {
        await audit(game.page);
        if (browserName === 'chromium' && index === 1) await game.page.screenshot({ path: join(proofDir, '01-title-1280x720.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 3) await game.page.screenshot({ path: join(proofDir, '02-title-390x844.png'), animations: 'disabled' });
        await game.click('btn-title-new-game');
        assert.equal(await game.get('ruleset-choice').count(), 0);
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
        if (viewport.width === 360 && viewport.height === 780) {
          assert.equal(await game.page.evaluate(() => document.fonts.check('16px HanmoKai')), true);
          assert.ok(await game.page.evaluate(() => [...performance.getEntriesByType('resource')].some((entry) => entry.name.endsWith('/fonts/lxgw-wenkai-subset.woff2'))));
          assert.equal(await game.page.evaluate(() => fetch('/fonts/lxgw-wenkai-subset.woff2').then((response) => response.status)), 200);
          const hudBox = await game.get('hud-bar').boundingBox();
          const hudWidths = await game.get('hud-bar').evaluate((element) => [element.scrollWidth, element.clientWidth]);
          assert.ok(hudBox && hudBox.height <= 54 && hudWidths[0] <= hudWidths[1], `mobile HUD overflow: ${JSON.stringify({ hudBox, hudWidths })}`);
          const cityCardMetrics = await game.page.locator('.inspector').evaluate((element) => ({ scroll: element.scrollHeight, client: element.clientHeight, open: element.getAttribute('data-open'), collapsed: element.getAttribute('data-city-collapsed'), children: [...element.children].map((child) => [child.className, getComputedStyle(child).display, child.getBoundingClientRect().height]) }));
          assert.ok(cityCardMetrics.scroll <= cityCardMetrics.client + 2, `mobile city card overflow: ${JSON.stringify(cityCardMetrics)}`);
          const cityCard = await game.page.locator('.inspector').boundingBox();
          assert.ok(cityCard && cityCard.height <= 110, `mobile city card too tall: ${JSON.stringify(cityCard)}`);
          const controlBoxes = await game.page.locator('.atlas-controls button:visible').evaluateAll((buttons) => buttons.map((button) => ({ text: button.textContent, rect: (() => { const box = button.getBoundingClientRect(); return { left: box.left, right: box.right, width: box.width }; })() })));
          assert.ok(controlBoxes.every(({ rect }) => rect.right <= 360), `atlas controls clipped: ${JSON.stringify(controlBoxes)}`);
          const layerToggle = game.get('btn-atlas-layers-toggle');
          await game.click('btn-atlas-layers-toggle');
          assert.equal(await layerToggle.getAttribute('aria-expanded'), 'true');
          await game.page.keyboard.press('Escape');
          assert.equal(await layerToggle.getAttribute('aria-expanded'), 'false');
          await game.click('btn-atlas-layers-toggle');
          const blankPoint = await game.get('atlas').evaluate((element) => {
            const box = element.getBoundingClientRect();
            const blocked = [...document.querySelectorAll('.city-button, .atlas-controls, .strategic-dock, .inspector, .hud')].map((item) => item.getBoundingClientRect());
            for (let y = box.top + 100; y < box.bottom - 100; y += 24) for (let x = box.left + 24; x < box.right - 24; x += 24) {
              if (!blocked.some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) return { x, y };
            }
            return null;
          });
          assert.ok(blankPoint, 'atlas must expose a blank point for outside-tap dismissal');
          await game.page.mouse.click(blankPoint.x, blankPoint.y);
          assert.equal(await layerToggle.getAttribute('aria-expanded'), 'false');
          const dockLines = await game.page.locator('.strategic-dock button').evaluateAll((buttons) => buttons.map((button) => ({ lines: new Range().getClientRects().length, height: button.getBoundingClientRect().height, text: button.textContent, rects: (() => { const range = document.createRange(); range.selectNodeContents(button); return range.getClientRects().length; })() })));
          assert.ok(dockLines.every((item) => item.rects === 1 && item.height <= 46), `dock wrapped: ${JSON.stringify(dockLines)}`);
          await game.click('btn-hud-menu');
          for (const id of ['btn-dashboard', 'btn-open-codex-session', 'btn-audio-mute', 'btn-tutorial', 'btn-help', 'btn-save-load', 'btn-new-game']) {
            const button = game.get(id);
            assert.equal(await button.isVisible(), true, `${id} should be visible in the mobile menu`);
            const bounds = await button.boundingBox();
            assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 360 && bounds.y >= 0 && bounds.y + bounds.height <= 780, `${id} is outside the viewport: ${JSON.stringify(bounds)}`);
          }
          await game.page.screenshot({ path: join(proofDir, '02-mobile-360x780-hud-menu.png'), animations: 'disabled' });
          await game.page.keyboard.press('Escape');
          await game.click('btn-hud-collapse');
          assert.equal(await game.get('btn-hud-expand').isVisible(), true);
          await game.click('btn-hud-expand');
          if (await game.get('btn-city-card-expand').isVisible()) await game.click('btn-city-card-expand');
          await game.click('btn-city-card-collapse');
          assert.equal(await game.get('btn-city-card-expand').isVisible(), true, JSON.stringify(await game.page.locator('.inspector').evaluate((element) => ({ collapsed: element.dataset.cityCollapsed, expand: element.querySelector('.city-card-expand')?.outerHTML, display: getComputedStyle(element.querySelector('.city-card-expand')).display, open: element.dataset.open }))));
          const collapsedCard = await game.page.locator('.inspector').boundingBox();
          assert.ok(collapsedCard && collapsedCard.width <= 120, `collapsed city card frame is too wide: ${JSON.stringify(collapsedCard)}`);
          await game.click('btn-city-card-expand');
          const selected = await game.page.locator('.city-button[aria-pressed=true]').getAttribute('data-city');
          const draggedCity = game.page.locator('.city-button').first();
          const before = await draggedCity.boundingBox();
          await game.page.mouse.move(150, 350); await game.page.mouse.down(); await game.page.mouse.move(290, 350, { steps: 4 }); await game.page.mouse.up();
          const afterDrag = await draggedCity.boundingBox();
          assert.ok(before && afterDrag && Math.abs(afterDrag.x - before.x) > 80, `atlas did not pan: ${JSON.stringify({ before, afterDrag })}`);
          assert.equal(await game.page.locator('.city-button[aria-pressed=true]').getAttribute('data-city'), selected);
          const dragStart = await game.page.locator('.city-button').nth(1).boundingBox();
          assert.ok(dragStart, 'city drag start must be visible');
          await game.page.mouse.move(dragStart.x + dragStart.width / 2, dragStart.y + dragStart.height / 2);
          await game.page.mouse.down();
          await game.page.mouse.move(dragStart.x + dragStart.width / 2 + 130, dragStart.y + dragStart.height / 2 + 16, { steps: 5 });
          await game.page.mouse.up();
          const targetId = await game.page.locator('.city-button').evaluateAll((buttons) => buttons.find((button, index) => index !== 1 && (() => { const box = button.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight; })())?.getAttribute('data-city'));
          assert.ok(targetId, 'a city must remain in view after the drag');
          const nextCity = game.get(`city-btn-${targetId}`);
          await nextCity.click();
          assert.equal(await nextCity.getAttribute('aria-pressed'), 'true', 'first deliberate city click after drag must be accepted');
          await game.click('atlas-fit');
          const fitAtlasHeight = await game.get('atlas').evaluate((element) => element.getBoundingClientRect().height);
          assert.ok(fitAtlasHeight >= 780 * .85, `portrait atlas does not fill viewport height: ${fitAtlasHeight}`);
          await game.page.screenshot({ path: join(proofDir, '01-mobile-360x780-atlas.png'), animations: 'disabled' });
          for (let n = 0; n < 6; n++) await game.click('atlas-zoom-in');
          await game.click('btn-city-card-collapse');
          await game.click('btn-hud-collapse');
          await game.page.mouse.move(35, 400); await game.page.mouse.down(); await game.page.mouse.move(195, 400, { steps: 5 }); await game.page.mouse.up();
          await game.page.waitForTimeout(250);
          await game.page.screenshot({ path: join(proofDir, '03-mobile-360x780-collapsed-panned.png'), animations: 'disabled' });
        }
        if (browserName === 'chromium' && index === 2) await game.page.screenshot({ path: join(proofDir, '09-atlas-844x390.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 3) await game.page.screenshot({ path: join(proofDir, '08-atlas-390x844.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 1) await game.page.screenshot({ path: join(proofDir, '05-desktop-1280x720-atlas.png'), animations: 'disabled' });
        await game.get('atlas-fit').evaluate((element) => element.click());
        await game.get('atlas-locate').evaluate((element) => element.click());
        if (viewport.width === 390 && viewport.height === 844) {
          const keji = game.page.locator('.city-button.national').filter({ hasText: '会稽' });
          const kejiBox = await keji.boundingBox();
          assert.ok(kejiBox && kejiBox.y + kejiBox.height <= 844, `会稽 must stay in the portrait viewport: ${JSON.stringify(kejiBox)}`);
          const hudTargets = await game.page.locator('.hud-menu-toggle, .hud-collapse-toggle').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height));
          const controlTargets = await game.page.locator('.atlas-controls button:visible').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height));
          const dockTargets = await game.page.locator('.strategic-dock button').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height));
          assert.ok(hudTargets.every((height) => height >= 44), `small HUD target: ${JSON.stringify(hudTargets)}`);
          assert.ok(controlTargets.every((height) => height >= 36), `small atlas target: ${JSON.stringify(controlTargets)}`);
          assert.ok(dockTargets.every((height) => height >= 40), `small dock target: ${JSON.stringify(dockTargets)}`);
        }
        if (viewport.width === 1280 && viewport.height === 720) {
          const keji = game.page.locator('.city-button.national').filter({ hasText: '会稽' });
          const kejiBox = await keji.boundingBox();
          const dockBox = await game.page.locator('.strategic-dock').boundingBox();
          assert.ok(kejiBox && dockBox && kejiBox.y + kejiBox.height <= dockBox.y, `会稽 overlaps the dock: ${JSON.stringify({ kejiBox, dockBox })}`);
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
      assert.equal(await game.get('ruleset-choice').count(), 0);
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
      const edge = game.state.edges.find(({ from, to }) => (from === 'city-001' || to === 'city-001') && game.state.cities.find(({ id }) => id === (from === 'city-001' ? to : from))?.factionId !== game.playerFactionId);
      assert.ok(edge, 'city-001 must have a real adjacent enemy city');
      const targetCityId = edge.from === 'city-001' ? edge.to : edge.from;
      const commander = game.state.officers.find(({ cityId, troops }) => cityId === 'city-001' && troops > 0);
      assert.ok(commander, 'city-001 must have a field commander');
      await game.click('dock-military');
      await game.select('input-target-city', targetCityId);
      await game.select('input-officer', commander.id);
      await game.fill('input-amount', Math.min(100, commander.troops));
      await game.command('action-dispatch-expedition', { type: 'dispatchExpedition', factionId: game.playerFactionId, sourceCityId: 'city-001', targetCityId, commanderId: commander.id, troops: Math.min(100, commander.troops) });
      await audit(game.page);
      if (browserName === 'chromium') await game.page.screenshot({ path: join(proofDir, '11-battle-1280x720.png'), animations: 'disabled' });
    });
    await harness.run(t, { width: 390, height: 844 }, async (game) => {
      await game.start('modernized', 2);
      const edge = game.state.edges.find(({ from, to }) => (from === 'city-001' || to === 'city-001') && game.state.cities.find(({ id }) => id === (from === 'city-001' ? to : from))?.factionId !== game.playerFactionId);
      assert.ok(edge, 'city-001 must have a real adjacent enemy city');
      const targetCityId = edge.from === 'city-001' ? edge.to : edge.from;
      const commander = game.state.officers.find(({ cityId, troops }) => cityId === 'city-001' && troops > 0);
      assert.ok(commander, 'city-001 must have a field commander');
      await game.click('dock-military');
      await game.select('input-target-city', targetCityId);
      await game.select('input-officer', commander.id);
      await game.fill('input-amount', Math.min(100, commander.troops));
      await game.command('action-dispatch-expedition', { type: 'dispatchExpedition', factionId: game.playerFactionId, sourceCityId: 'city-001', targetCityId, commanderId: commander.id, troops: Math.min(100, commander.troops) });
      assert.equal(await game.get('battle-input-target').count(), 0);
      assert.equal(await game.get('battle-input-tactic').count(), 0);
      await audit(game.page);
      if (browserName === 'chromium') await game.page.screenshot({ path: join(proofDir, '12-battle-390x844.png'), animations: 'disabled' });
    });
    await harness.run(t, { width: 360, height: 780 }, async (game) => {
      await startV3Siege(game);
      await audit(game.page);
      const hud = await game.get('hud-bar').evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, height: element.getBoundingClientRect().height }));
      assert.ok(hud.scrollWidth <= hud.clientWidth && hud.height <= 54, `360px battle HUD overflow: ${JSON.stringify(hud)}`);
      assert.ok(await game.page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), `360px battle page scrolls: ${await game.page.evaluate(() => document.documentElement.scrollHeight)}`);
      if (browserName === 'chromium') await game.page.screenshot({ path: join(proofDir, '04-mobile-360x780-siege-r2.png'), animations: 'disabled' });
    });
    await harness.run(t, { width: 390, height: 844 }, async (game) => {
      await startV3Siege(game);
      const hud = await game.get('hud-bar').evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, height: element.getBoundingClientRect().height }));
      assert.ok(hud.scrollWidth <= hud.clientWidth && hud.height <= 54, `390px battle HUD overflow: ${JSON.stringify(hud)}`);
      assert.ok(await game.page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), `390px battle page scrolls: ${await game.page.evaluate(() => document.documentElement.scrollHeight)}`);
    });
    await harness.run(t, { width: 844, height: 390 }, async (game) => {
      await startV3Siege(game);
      const hud = await game.get('hud-bar').evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, height: element.getBoundingClientRect().height }));
      assert.ok(hud.scrollWidth <= 844 && hud.height <= 44, `landscape battle HUD overflow: ${JSON.stringify(hud)}`);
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
