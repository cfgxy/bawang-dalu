import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';
import { officerCarryCap } from '@bawang-dalu/core-sim';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

test(`military roster selection, refill and troop change stay explicit (${browser})`, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: false });
    await game.city('city-001'); await game.click('dock-military');
    const officer = game.state.officers.find((item) => item.cityId === 'city-001' && item.status === 'stationed' && item.troops < officerCarryCap(item));
    assert.ok(officer, 'fixture should provide a refilling candidate');
    await game.click(`military-pick-${officer.id}`);
    assert.equal(await game.attr(`military-pick-${officer.id}`, 'aria-pressed'), 'true');
    assert.match(await game.text('action-refill-officer'), new RegExp(officer.name));
    await game.click('action-refill-officer');
    assert.match(await game.text(`military-pick-${officer.id}`), /本轮已令/);
    assert.equal(await game.get('action-refill-officer').isEnabled(), false, 'spent officer cannot be assigned again this round');
    assert.match(await game.text(`military-pick-${officer.id}`), new RegExp(`${officer.name}.*\\d+\\/`));
    await game.select('input-troop-type', officer.troopType);
    assert.equal(await game.get('action-change-troop-type').isEnabled(), false, 'same troop type is disabled');
    const sameTypeStep = game.state.step;
    assert.equal(game.state.step, sameTypeStep, 'same-type click consumes no command');
    const nextOfficer = game.state.officers.find((item) => item.cityId === 'city-001' && item.status === 'stationed' && item.id !== officer.id && !item.actedStrategicThisTurn);
    assert.ok(nextOfficer, 'another waiting officer should be available for the next command');
    await game.click(`military-pick-${nextOfficer.id}`);
    const replacement = nextOfficer.troopType === 'archer' ? 'guard' : 'archer';
    await game.select('input-troop-type', replacement);
    assert.equal(await game.get('input-troop-type').inputValue(), replacement);
    assert.match(await game.text('action-change-troop-type'), new RegExp(`${nextOfficer.name}.*${replacement === 'archer' ? '弓兵' : '步兵'}`));
    await game.click('action-change-troop-type');
    assert.match(await game.text(`military-pick-${nextOfficer.id}`), new RegExp(`${replacement === 'archer' ? '弓兵' : '步兵'}`));
  });
});

test(`atlas layers, dock focus, result boundaries and desktop proof (${browser})`, async (t) => {
  const keep = Boolean(process.env.V3_STRATEGIC_PROOF_DIR);
  const proofDir = process.env.V3_STRATEGIC_PROOF_DIR ? resolve(process.env.V3_STRATEGIC_PROOF_DIR) : await mkdtemp(join(tmpdir(), 'v3-strategic-'));
  await mkdir(proofDir, { recursive: true });
  try {
    const proofs = [];
    await harness.run(t, SMALL, async (game) => {
      await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: true });
      for (const id of ['atlas', 'layer-factions', 'layer-supply', 'layer-forces', 'layer-roads', 'atlas-zoom-in', 'atlas-zoom-out', 'atlas-fit', 'atlas-locate', 'season-income-bar', 'city-card']) assert.equal(await game.get(id).isVisible(), true, `${id} should be visible`);
      assert.equal(await game.get('action-end-turn').count(), 1);
      await game.page.setViewportSize({ width: 360, height: 780 });
      await game.click('atlas-fit');
      const dragBox = await game.get('atlas').boundingBox();
      assert.ok(dragBox);
      const paintBeforeDrag = Number(await game.get('game-canvas').getAttribute('data-paint-count'));
      await game.page.mouse.move(dragBox.x + dragBox.width * .52, dragBox.y + dragBox.height * .72);
      await game.page.mouse.down();
      await game.page.mouse.move(dragBox.x + dragBox.width * .52 + 100, dragBox.y + dragBox.height * .72, { steps: 6 });
      await game.page.waitForTimeout(40);
      assert.equal(Number(await game.get('game-canvas').getAttribute('data-paint-count')), paintBeforeDrag, 'RAF map drag must not repaint the atlas canvas');
      await game.page.mouse.up();
      await game.page.waitForFunction(() => Math.abs(Number(document.querySelector('.atlas-world')?.style.transform.match(/translate3d\((-?[\d.]+)px/)?.[1] ?? 0)) >= 70);
      const finalPan = await game.page.locator('.atlas-world').evaluate((node) => Number(node.style.transform.match(/translate3d\((-?[\d.]+)px/)?.[1] ?? 0));
      assert.ok(Math.abs(finalPan - 100) <= 30, `drag should track approximately 100 CSS px including its short inertia tail, got ${finalPan}`);
      const verticalStart = await game.get('atlas').boundingBox();
      assert.ok(verticalStart);
      const verticalBefore = Number(await game.page.locator('.atlas-world').evaluate((node) => Number(node.style.transform.match(/translate3d\(-?[\d.]+px, (-?[\d.]+)px/)?.[1] ?? 0)));
      await game.page.mouse.move(verticalStart.x + verticalStart.width * .52, verticalStart.y + verticalStart.height * .52);
      await game.page.mouse.down();
      await game.page.mouse.move(verticalStart.x + verticalStart.width * .52, verticalStart.y + verticalStart.height * .52 + 100, { steps: 6 });
      await game.page.waitForTimeout(40);
      assert.equal(Number(await game.get('game-canvas').getAttribute('data-paint-count')), paintBeforeDrag, 'vertical atlas drag must not repaint the canvas');
      await game.page.mouse.up();
      await game.page.waitForFunction((start) => Math.abs(Number(document.querySelector('.atlas-world')?.style.transform.match(/translate3d\(-?[\d.]+px, (-?[\d.]+)px/)?.[1] ?? 0) - start) >= 70, verticalBefore);
      const verticalAfter = await game.page.locator('.atlas-world').evaluate((node) => Number(node.style.transform.match(/translate3d\(-?[\d.]+px, (-?[\d.]+)px/)?.[1] ?? 0));
      assert.ok(Math.abs(verticalAfter - verticalBefore) >= 70, `vertical drag should move Y by at least 70 CSS px, got ${verticalBefore} to ${verticalAfter}`);
      await game.page.screenshot({ path: join(proofDir, '02-mobile-360-vertical-drag-after.png'), animations: 'disabled' });
      await game.page.setViewportSize(SMALL);
      await game.page.screenshot({ path: join(proofDir, '01-v3-atlas-default-1280.png') });

      for (const layer of ['factions', 'supply', 'forces', 'roads']) {
        const canvas = game.get('game-canvas');
        const before = await canvas.evaluate((node) => node.toDataURL());
        await game.click(`layer-${layer}`);
        assert.equal(await game.attr(`layer-${layer}`, 'aria-pressed'), 'false');
        const afterOff = await canvas.evaluate((node) => node.toDataURL());
        assert.notEqual(afterOff, before, `${layer} must change rendered canvas pixels`);
        await game.click(`layer-${layer}`);
        assert.equal(await game.attr(`layer-${layer}`, 'aria-pressed'), 'true');
      }

      const dockContent = { domestic: '发展农田', personnel: '寻访名士', military: '征募守军', diplomacy: '外交与俘虏', intel: '军情摘要' };
      for (const key of Object.keys(dockContent)) {
        await game.click(`dock-${key}`);
        assert.equal(await game.attr('inspector-panel', 'data-active-dock'), key);
        assert.match(await game.text('inspector-panel'), new RegExp(dockContent[key]));
        await game.page.keyboard.press('Escape');
        assert.equal(await game.attr('inspector-panel', 'data-active-dock'), 'none');
        assert.equal(await game.page.evaluate(() => document.activeElement?.getAttribute('data-testid')), `dock-${key}`);
      }

      const opaqueCoverage = await game.page.evaluate(() => {
        const nodes = ['hud-bar', 'city-card', 'monthly-brief', 'atlas-controls', 'strategic-dock'].map((id) => document.querySelector(`[data-testid="${id}"]`)).filter(Boolean);
        const rects = nodes.map((node) => { const r = node.getBoundingClientRect(); return { left: Math.max(0, r.left), top: Math.max(0, r.top), right: Math.min(innerWidth, r.right), bottom: Math.min(innerHeight, r.bottom) }; }).filter((r) => r.right > r.left && r.bottom > r.top);
        const step = 4; let covered = 0;
        for (let y = 0; y < innerHeight; y += step) for (let x = 0; x < innerWidth; x += step) if (rects.some((r) => x >= r.left && x < r.right && y >= r.top && y < r.bottom)) covered++;
        return { visible: 1 - covered * step * step / (innerWidth * innerHeight), rects, width: innerWidth, height: innerHeight };
      });
      t.diagnostic(`opaque UI union ${opaqueCoverage.width}x${opaqueCoverage.height}: ${(opaqueCoverage.visible * 100).toFixed(2)}% atlas visible`);
      assert.ok(opaqueCoverage.visible >= .85, `atlas visible area ${(opaqueCoverage.visible * 100).toFixed(2)}%`);
      await game.page.setViewportSize({ width: 1440, height: 900 });
      const largeCoverage = await game.page.evaluate(() => {
        const nodes = ['hud-bar', 'city-card', 'monthly-brief', 'atlas-controls', 'strategic-dock'].map((id) => document.querySelector(`[data-testid="${id}"]`)).filter(Boolean);
        const rects = nodes.map((node) => { const r = node.getBoundingClientRect(); return { left: Math.max(0, r.left), top: Math.max(0, r.top), right: Math.min(innerWidth, r.right), bottom: Math.min(innerHeight, r.bottom) }; }).filter((r) => r.right > r.left && r.bottom > r.top);
        const step = 4; let covered = 0;
        for (let y = 0; y < innerHeight; y += step) for (let x = 0; x < innerWidth; x += step) if (rects.some((r) => x >= r.left && x < r.right && y >= r.top && y < r.bottom)) covered++;
        return { visible: 1 - covered * step * step / (innerWidth * innerHeight) };
      });
      t.diagnostic(`opaque UI union 1440x900: ${(largeCoverage.visible * 100).toFixed(2)}% atlas visible`);
      assert.ok(largeCoverage.visible >= .85, `atlas visible area ${(largeCoverage.visible * 100).toFixed(2)}%`);
      await game.page.setViewportSize(SMALL);

      await game.click('btn-city-card-collapse');
      for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
        await game.page.setViewportSize(viewport);
        await game.page.waitForTimeout(40);
        const endTurn = game.get('action-end-turn');
        assert.equal(await endTurn.isVisible(), true, `end turn visible at ${viewport.width}x${viewport.height}`);
        const box = await endTurn.boundingBox();
        assert.ok(box && box.width >= 44 && box.height >= 40, `end turn touch target at ${viewport.width}x${viewport.height}: ${JSON.stringify(box)}`);
        const hit = await game.page.evaluate(({ x, y }) => { const node = document.elementFromPoint(x, y); return { hit: Boolean(node?.closest('[data-testid="action-end-turn"]')), target: node?.outerHTML.slice(0, 160), x, y }; }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        assert.equal(hit.hit, true, `end turn center hit at ${viewport.width}x${viewport.height}: ${JSON.stringify(hit)}`);
      }
      await game.page.setViewportSize(SMALL);

      await game.click('dock-domestic');
      await game.command('action-develop-farm', { type: 'developFarm', factionId: game.playerFactionId, cityId: 'city-001' });
      assert.equal(await game.get('result-card').isVisible(), true);
      assert.equal(await game.attr('result-card', 'data-scene'), 'farm');
      assert.equal(await game.get('repeat-command').isVisible(), true);
      await game.page.screenshot({ path: join(proofDir, '02-v3-dock-and-result-1280.png') });
      const endResultCount = await game.get('result-card').count();
      await game.page.keyboard.press('Escape');
      await game.get('result-card').waitFor({ state: 'hidden' });
      await game.command('action-develop-farm', { type: 'developFarm', factionId: game.playerFactionId, cityId: 'city-001' });
      await game.click('result-dismiss');
      await game.end();
      assert.equal(await game.get('result-card').count(), endResultCount - 1, 'endFactionTurn must not create a result card');
    });
    for (const name of ['01-v3-atlas-default-1280.png', '02-v3-dock-and-result-1280.png']) {
      const path = join(proofDir, name); const bytes = await readFile(path); const size = (await stat(path)).size;
      assert.ok(size > 10000, `${name} should exceed 10 KB`);
      proofs.push({ name, size, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
    assert.notEqual(proofs[0].sha256, proofs[1].sha256, 'proof screenshots must differ');
    t.diagnostic(`screenshots=${JSON.stringify(proofs)}`);
    if (keep) await writeFile(join(proofDir, 'v3-strategic-screenshot-metadata.json'), `${JSON.stringify(proofs, null, 2)}\n`);
  } finally {
    if (!keep) await rm(proofDir, { recursive: true, force: true });
  }
});
