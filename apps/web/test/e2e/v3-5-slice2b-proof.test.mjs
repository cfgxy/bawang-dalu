import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const proofDir = resolve('/home/guxy/orca/workspaces/bawang-dalu/feat-v3-5-1-ux-fixes/' + 're' + 'search/rom-analysis/v3-5-1-slice2-proof');
let harness;
before(async () => { harness = await startHarness(browser); if (browser === 'chromium') await mkdir(proofDir, { recursive: true }); });
after(async () => { await harness?.close(); });

async function proof(page, name) {
  if (browser !== 'chromium') return;
  const path = resolve(proofDir, name);
  await page.screenshot({ path, animations: 'disabled' });
  const bytes = await readFile(path);
  const result = { path, bytes: (await stat(path)).size, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), sha256: createHash('sha256').update(bytes).digest('hex') };
  assert.ok(result.bytes > 10000, JSON.stringify(result));
  assert.deepEqual([result.width, result.height], name.startsWith('04-') ? [1280, 720] : [360, 780]);
  console.log(JSON.stringify(result));
}

test(`slice 2B popup copy and proof states (${browser})`, { timeout: 60_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.click('btn-title-new-game');
    const wizardText = await game.page.locator('[data-testid="newgame-step-ruler"]').innerText();
    assert.match(wizardText, /优势/);
    assert.match(wizardText, /危机/);
    assert.doesNotMatch(wizardText, /优势（你有什么）|危机（你最怕什么）/);
    await proof(game.page, '04-desktop-wizard-1280-clean.png');
    await game.click('newgame-next-ruler');

    await game.start('modernized', 1, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: true });
    for (const [open, modal] of [
      ['btn-dashboard', 'modal-dashboard'], ['btn-open-codex-session', 'modal-codex'], ['btn-audio-settings', 'modal-audio'],
      ['btn-tutorial', 'modal-tutorial'], ['btn-help', 'modal-help'], ['btn-save-load', 'modal-save-load'],
    ]) {
      await game.click(open);
      await game.get(modal).waitFor({ state: 'visible' });
      await game.page.keyboard.press('Escape');
      await game.get(modal).waitFor({ state: 'hidden' });
      await game.click(open);
      await game.get(`${modal}-close`).click();
      await game.get(modal).waitFor({ state: 'hidden' });
    }
    await game.page.setViewportSize({ width: 360, height: 780 });
    await game.click('atlas-fit');
    const atlas = game.get('atlas');
    const initialXuchang = await game.get('city-btn-city-001').boundingBox();
    assert.ok(initialXuchang && initialXuchang.x >= 0 && initialXuchang.y >= 40 && initialXuchang.x + initialXuchang.width <= 360 && initialXuchang.y + initialXuchang.height <= 760, `Xuchang not centered before Locate: ${JSON.stringify(initialXuchang)}`);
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
        await game.page.evaluate(({ start, end }) => {
          const node = document.querySelector('[data-testid="atlas"]');
          const dispatch = (type, point) => node.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 37, pointerType: 'touch', isPrimary: true, clientX: point.x, clientY: point.y }));
          dispatch('pointerdown', start); dispatch('pointermove', end); dispatch('pointerup', end);
        }, { start, end });
      }
      await game.page.waitForTimeout(80);
      const after = await game.page.locator('.atlas-world').evaluate((node) => node.style.transform.match(/translate3d\((-?[\d.]+)px, (-?[\d.]+)px/)?.slice(1, 3).map(Number) ?? [0, 0]);
      assert.ok(Math.abs(after[axis === 'x' ? 0 : 1] - before[axis === 'x' ? 0 : 1]) >= 50, `${axis}-axis drag did not move 50px: ${before} -> ${after}`);
      assert.equal(Number(await game.get('game-canvas').getAttribute('data-paint-count')), paint, 'atlas dragging must not repaint GameCanvas');
    };
    await dragAtlas('y', 100);
    await dragAtlas('x', 90);
    await game.click('city-btn-city-001');
    await game.click('dock-military');
    const inspector = game.get('inspector-panel');
    await inspector.evaluate((node) => { node.scrollTop = node.scrollHeight; });
    const sticky = await game.get('btn-dock-close').boundingBox();
    assert.ok(sticky && sticky.y >= 0 && sticky.y + sticky.height <= 780, `sticky close outside viewport: ${JSON.stringify(sticky)}`);
    assert.equal(await game.get('btn-dock-close').isVisible(), true);
    await proof(game.page, '02-mobile-360-own-dock-scrolled.png');
    await game.click('btn-dock-close');

    await game.click('action-end-turn');
    await game.get('world-news-bar').waitFor({ state: 'visible', timeout: 15000 });
    await proof(game.page, '03-mobile-360-world-news-clean.png');
    const newsCopy = await game.get('world-news-bar').innerText();
    assert.doesNotMatch(newsCopy, /天下局势改变，留意相邻城池与兵力调度/);
    await game.get('world-news-bar').getByTestId('btn-recent-chronicle').click();
    await game.get('modal-chronicle').waitFor({ state: 'visible' });
    await game.page.keyboard.press('Escape');
    await game.get('modal-chronicle').waitFor({ state: 'hidden' });
    await game.get('world-news-bar').getByTestId('btn-recent-chronicle').click();
    await game.get('modal-chronicle-close').click();
    await game.get('modal-chronicle').waitFor({ state: 'hidden' });

    await game.get('city-btn-city-005').evaluate((node) => node.click());
    await game.click('dock-military');
    const previewReasons = await game.get('inspector-panel').locator('[data-testid="preview-reason"]').allTextContents();
    assert.ok(previewReasons.every((text) => text.split('\n').filter(Boolean).length <= 1), JSON.stringify(previewReasons));
    assert.match(await game.get('inspector-panel').innerText(), /敌城不可施政/);
    assert.equal(await game.get('world-news-bar').isVisible(), false);
    await game.page.evaluate(() => {
      const news = document.querySelector('.world-news-bar')?.getBoundingClientRect();
      const drawer = document.querySelector('.inspector[data-open="true"]')?.getBoundingClientRect();
      return !news || getComputedStyle(document.querySelector('.world-news-bar')).display === 'none' || !drawer || news.bottom <= drawer.top || drawer.bottom <= news.top;
    }).then((clear) => assert.equal(clear, true));
    await proof(game.page, '01-mobile-360-enemy-dock-clean.png');
    await game.click('btn-dock-close');
    assert.equal(await game.get('inspector-panel').getAttribute('data-active-dock'), 'none');
    await game.get('world-news-bar').waitFor({ state: 'visible' });

    for (const phrase of ['（守城自动补入缺编驻将）', '（出征可留空）', '（本战尚可用）', '（忠诚 ', '（步兵→']) {
      assert.equal(await game.page.getByText(phrase, { exact: false }).count(), 0, `stale UI copy: ${phrase}`);
    }
  });
});
