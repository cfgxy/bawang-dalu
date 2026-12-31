import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const proofDir = process.env.V3_5_1_PROOF_DIR ? resolve(process.env.V3_5_1_PROOF_DIR) : '';
let harness;
before(async () => { harness = await startHarness(browser); if (browser === 'chromium' && proofDir) await mkdir(proofDir, { recursive: true }); });
after(async () => { await harness?.close(); });

async function proof(page, name) {
  if (browser !== 'chromium' || !proofDir) return;
  const path = resolve(proofDir, name);
  await page.screenshot({ path, animations: 'disabled' });
  const bytes = await readFile(path);
  const result = { path, bytes: (await stat(path)).size, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), sha256: createHash('sha256').update(bytes).digest('hex') };
  assert.ok(result.bytes > 10000, JSON.stringify(result));
  assert.deepEqual([result.width, result.height], name.startsWith('04-') ? [1280, 720] : [360, 780]);
  console.log(JSON.stringify(result));
}

async function assertStickyBodyClearance(container, headerSelector, label) {
  const header = container.locator(`:scope > ${headerSelector}`);
  const body = container.locator(`:scope > :not(${headerSelector})`).first();
  const headerBox = await header.boundingBox();
  const bodyBox = await body.boundingBox();
  assert.ok(headerBox && bodyBox, `${label} sticky header and first body element must be measurable`);
  assert.ok(bodyBox.y >= headerBox.y + headerBox.height - 1,
    `${label} first body element overlaps sticky header: header=${JSON.stringify(headerBox)} body=${JSON.stringify(bodyBox)}`);
}

test(`slice 2B popup copy and proof states (${browser})`, { timeout: 60_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.click('btn-title-new-game');
    const wizardText = await game.page.locator('[data-testid="newgame-step-ruler"]').innerText();
    assert.match(wizardText, /优势/);
    assert.match(wizardText, /危机/);
    assert.doesNotMatch(wizardText, /优势（你有什么）|危机（你最怕什么）/);
    await game.click('newgame-next-ruler');

    await game.start('modernized', 1, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: true });
    for (const [open, modal, close] of [
      ['btn-dashboard', 'modal-dashboard', 'btn-close-dashboard'], ['btn-open-codex-session', 'modal-codex', 'modal-codex-close'],
      ['btn-audio-settings', 'modal-audio', 'audio-close'], ['btn-tutorial', 'modal-tutorial', 'btn-close-tutorial'],
      ['btn-help', 'modal-help', 'btn-close-help'], ['btn-save-load', 'modal-save-load', 'btn-close-save-load'],
    ]) {
      await game.click(open);
      const dialog = game.get(modal);
      await dialog.waitFor({ state: 'visible' });
      assert.equal(await dialog.getByRole('button', { name: '收起弹窗' }).count(), 1, `${modal} must have exactly one close button`);
      if (['modal-save-load', 'modal-audio', 'modal-codex'].includes(modal)) {
        await assertStickyBodyClearance(dialog, '.dialog-sticky-header', modal);
      }
      await game.page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await game.click(open);
      assert.equal(await game.get(modal).getByRole('button', { name: '收起弹窗' }).count(), 1, `${modal} duplicate close button`);
      await game.get(close).click();
      await dialog.waitFor({ state: 'hidden' });
    }
    await game.click('btn-save-load');
    await game.page.setViewportSize({ width: 360, height: 780 });
    assert.equal(await game.get('modal-save-load').getByRole('button', { name: '收起弹窗' }).count(), 1);
    await proof(game.page, '02-mobile-360-dialog-single-close.png');
    await game.get('btn-close-save-load').click();
    await game.click('atlas-fit');
    const atlas = game.get('atlas');
    const initialXuchang = await game.get('city-btn-city-001').boundingBox();
    assert.ok(initialXuchang && initialXuchang.x >= 0 && initialXuchang.y >= 40 && initialXuchang.x + initialXuchang.width <= 360 && initialXuchang.y + initialXuchang.height <= 760, `Xuchang not centered before Locate: ${JSON.stringify(initialXuchang)}`);
    const xuchang = game.state.cities.find((city) => city.name === '许昌');
    assert.ok(xuchang, '许昌 must exist in the national map');
    await game.city(xuchang.id);
    await game.page.waitForTimeout(40);
    const rapidAtlas = await atlas.boundingBox();
    assert.ok(rapidAtlas);
    const rapidStart = { x: rapidAtlas.x + rapidAtlas.width * .35, y: rapidAtlas.y + rapidAtlas.height * .5 };
    const rapidEnd = { x: rapidStart.x + 135, y: rapidStart.y };
    if (browser === 'chromium') {
      const cdp = await game.page.context().newCDPSession(game.page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [rapidStart] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [rapidEnd] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else {
      await game.page.mouse.move(rapidStart.x, rapidStart.y);
      await game.page.mouse.down();
      await game.page.mouse.move(rapidEnd.x, rapidEnd.y, { steps: 1 });
      await game.page.mouse.up();
    }
    await game.click('atlas-locate');
    await game.page.waitForTimeout(250);
    const locatedXuchang = await game.get(`city-btn-${xuchang.id}`).boundingBox();
    assert.ok(locatedXuchang && locatedXuchang.x >= 0 && locatedXuchang.y >= 0 && locatedXuchang.x + locatedXuchang.width <= 360 && locatedXuchang.y + locatedXuchang.height <= 780,
      `许昌 must remain fully in the 360x780 viewport after rapid locate: ${JSON.stringify(locatedXuchang)}`);
    const dragAtlas = async (axis, amount) => {
      const rect = await atlas.boundingBox();
      assert.ok(rect);
      const start = { x: rect.x + rect.width * .65, y: rect.y + rect.height * .52 };
      const before = await game.page.locator('.atlas-world').evaluate((node) => node.style.transform.match(/translate3d\((-?[\d.]+)px, (-?[\d.]+)px/)?.slice(1, 3).map(Number) ?? [0, 0]);
      const paint = Number(await game.get('game-canvas').getAttribute('data-paint-count'));
      const end = { x: start.x + (axis === 'x' ? amount : 0), y: start.y + (axis === 'y' ? amount : 0) };
      if (browser === 'chromium') {
        const cdp = await game.page.context().newCDPSession(game.page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      } else {
        await game.page.mouse.move(start.x, start.y);
        await game.page.mouse.down();
        await game.page.mouse.move(end.x, end.y, { steps: 5 });
        await game.page.mouse.up();
      }
      await game.page.waitForTimeout(80);
      const after = await game.page.locator('.atlas-world').evaluate((node) => node.style.transform.match(/translate3d\((-?[\d.]+)px, (-?[\d.]+)px/)?.slice(1, 3).map(Number) ?? [0, 0]);
      assert.ok(Math.abs(after[axis === 'x' ? 0 : 1] - before[axis === 'x' ? 0 : 1]) >= 50, `${axis}-axis drag did not move 50px: ${before} -> ${after}`);
      assert.equal(Number(await game.get('game-canvas').getAttribute('data-paint-count')), paint, 'atlas dragging must not repaint GameCanvas');
    };
    await dragAtlas('y', 100);
    await dragAtlas('x', 90);
    const dragCityIntoSafeZone = async (id, expectedName, targetY) => {
      await game.click('atlas-fit');
      await game.page.waitForTimeout(80);
      const atlasRect = await atlas.boundingBox();
      assert.ok(atlasRect);
      const paint = Number(await game.get('game-canvas').getAttribute('data-paint-count'));
      const drag = async (dx, dy) => {
        const start = { x: atlasRect.x + atlasRect.width * .5, y: atlasRect.y + atlasRect.height * .5 };
        if (browser === 'chromium') {
          const cdp = await game.page.context().newCDPSession(game.page);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
          for (let step = 1; step <= 5; step++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + dx * step / 5, y: start.y + dy * step / 5 }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await cdp.detach();
        } else {
          await game.page.mouse.move(start.x, start.y);
          await game.page.mouse.down();
          await game.page.mouse.move(start.x + dx, start.y + dy, { steps: 5 });
          await game.page.mouse.up();
        }
        await game.page.waitForTimeout(300);
      };
      let box;
      for (let attempt = 0; attempt < 12; attempt++) {
        box = await game.get(id).boundingBox();
        assert.ok(box, `${id} must remain measurable on the map`);
        const prevX = box.x, prevY = box.y;
        const dx = Math.max(-120, Math.min(120, 180 - (box.x + box.width / 2)));
        const dy = Math.max(-120, Math.min(120, targetY - (box.y + box.height / 2)));
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) break;
        await drag(dx, dy);
        box = await game.get(id).boundingBox();
        assert.ok(box, `${id} must remain measurable after dragging`);
        if (Math.abs(box.x - prevX) < 1 && Math.abs(box.y - prevY) < 1) break;
      }
      assert.equal(Number(await game.get('game-canvas').getAttribute('data-paint-count')), paint, 'polar-city drag must not repaint GameCanvas');
      box = await game.get(id).boundingBox();
      const controls = await game.get('atlas-controls').boundingBox();
      const dock = await game.page.locator('.strategic-dock').boundingBox();
      const safeBottom = Math.min(atlasRect.y + atlasRect.height, controls?.y ?? Infinity, dock?.y ?? Infinity);
      assert.ok(box && box.x >= 0 && box.x + box.width <= 360 && box.y >= atlasRect.y + 20 && box.y + box.height <= safeBottom - 8,
        `${id} outside safe touch area: city=${JSON.stringify(box)} atlas=${JSON.stringify(atlasRect)} controls=${JSON.stringify(controls)} dock=${JSON.stringify(dock)}`);
      await game.click(id);
      const selectedName = await game.get('inspector-city').count() ? await game.get('inspector-city').innerText() : await game.get('city-readonly-summary').locator('h2').innerText();
      assert.equal(selectedName.trim(), expectedName, `${id} should select ${expectedName}`);
    };
    for (const [id, name] of [['city-btn-city-008', '晋阳'], ['city-btn-city-007', '北平']]) await dragCityIntoSafeZone(id, name, 300);
    for (const [id, name] of [['city-btn-city-015', '长沙'], ['city-btn-city-019', '江州'], ['city-btn-city-011', '会稽']]) await dragCityIntoSafeZone(id, name, 470);
    await proof(game.page, '03-mobile-360-south-city-drag.png');
    await game.click('atlas-fit');
    await game.page.waitForTimeout(80);
    await game.click('city-btn-city-001');
    await game.click('dock-domestic');
    await game.click('action-develop-farm');
    assert.doesNotMatch(await game.get('result-card').innerText(), /\([+-]/, 'result deltas must not use parentheses');
    await game.get('result-dismiss').evaluate((button) => button.click());
    await game.click('btn-dock-close');
    await game.click('dock-military');
    assert.equal(await game.get('inspector-panel').locator('[data-testid="btn-city-card-collapse"]').count(), 0, 'open dock has one close control');
    const inspector = game.get('inspector-panel');
    await inspector.evaluate((node) => { node.scrollTop = 0; });
    await assertStickyBodyClearance(inspector, '.inspector-sticky-header', 'strategic inspector');
    await inspector.evaluate((node) => { node.scrollTop = node.scrollHeight; });
    const sticky = await game.get('btn-dock-close').boundingBox();
    assert.ok(sticky && sticky.y >= 0 && sticky.y + sticky.height <= 780, `sticky close outside viewport: ${JSON.stringify(sticky)}`);
    assert.equal(await game.get('btn-dock-close').isVisible(), true);
    await game.click('btn-dock-close');

    await game.get('city-btn-city-012').evaluate((node) => node.click());
    await game.click('dock-military');
    assert.match(await game.get('inspector-panel').innerText(), /柴桑/);
    assert.match(await game.get('inspector-panel').innerText(), /无主城 · 请选择己城出征/);
    for (const selector of ['button[data-testid^="action-"]', '[data-testid="btn-open-formation"]', '[data-testid="panel-batch-domestic"]', '[data-testid="panel-delegation"]', '[data-testid="btn-city-card-collapse"]']) {
      assert.equal(await game.get('inspector-panel').locator(selector).count(), 0, `neutral dock must not render ${selector}`);
    }
    assert.equal(await game.get('btn-dock-close').count(), 1);
    assert.equal(await game.get('btn-dock-close').isVisible(), true);
    await game.click('btn-dock-close');
    assert.equal(await game.get('inspector-panel').getAttribute('data-active-dock'), 'none');

    await game.click('action-end-turn');
    await game.get('world-news-bar').waitFor({ state: 'visible', timeout: 15000 });
    const newsCopy = await game.get('world-news-bar').innerText();
    assert.doesNotMatch(newsCopy, /天下局势改变，留意相邻城池与兵力调度/);
    await game.get('world-news-bar').getByTestId('btn-recent-chronicle').click();
    await game.get('modal-chronicle').waitFor({ state: 'visible' });
    assert.equal(await game.get('modal-chronicle').getByRole('button', { name: '收起弹窗' }).count(), 1);
    await game.page.keyboard.press('Escape');
    await game.get('modal-chronicle').waitFor({ state: 'hidden' });
    await game.get('world-news-bar').getByTestId('btn-recent-chronicle').click();
    await game.get('modal-chronicle-close').click();
    await game.get('modal-chronicle').waitFor({ state: 'hidden' });

    await game.get('city-btn-city-005').evaluate((node) => node.click());
    await game.click('dock-military');
    const previewReasons = await game.get('inspector-panel').locator('[data-testid="preview-reason"]').allTextContents();
    assert.ok(previewReasons.every((text) => text.split('\n').filter(Boolean).length <= 1), JSON.stringify(previewReasons));
    assert.match(await game.get('inspector-panel').innerText(), /此城不可施政/);
    for (const selector of ['button[data-testid^="action-"]', '[data-testid="btn-open-formation"]', '[data-testid="panel-batch-domestic"]', '[data-testid="panel-delegation"]', '[data-testid="btn-city-card-collapse"]']) {
      assert.equal(await game.get('inspector-panel').locator(selector).count(), 0, `enemy dock must not render ${selector}`);
    }
    assert.equal(await game.get('btn-dock-close').count(), 1);
    assert.equal(await game.get('btn-dock-close').isVisible(), true);
    assert.equal(await game.get('world-news-bar').isVisible(), false);
    await game.page.evaluate(() => {
      const news = document.querySelector('.world-news-bar')?.getBoundingClientRect();
      const drawer = document.querySelector('.inspector[data-open="true"]')?.getBoundingClientRect();
      return !news || getComputedStyle(document.querySelector('.world-news-bar')).display === 'none' || !drawer || news.bottom <= drawer.top || drawer.bottom <= news.top;
    }).then((clear) => assert.equal(clear, true));
    await proof(game.page, '01-mobile-360-enemy-dock-readonly.png');
    await game.click('btn-dock-close');
    assert.equal(await game.get('inspector-panel').getAttribute('data-active-dock'), 'none');
    await game.get('world-news-bar').waitFor({ state: 'visible' });

    for (const phrase of ['（守城自动补入缺编驻将）', '（出征可留空）', '（本战尚可用）', '（忠诚 ', '（步兵→']) {
      assert.equal(await game.page.getByText(phrase, { exact: false }).count(), 0, `stale UI copy: ${phrase}`);
    }
  });
});
