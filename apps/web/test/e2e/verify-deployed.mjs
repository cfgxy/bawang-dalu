import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, firefox } from 'playwright-core';

const browserTypes = { chromium, firefox };
const viewport = { width: 1280, height: 720 };
const saveSlot = 'bawang-dalu:save';
const leakedText = /event-[a-z-]+|faction-00\d|city-00\d|officer-00\d|tactic-[a-z-]+|\u5360\u4f4d/;
const digestPattern = /^[0-9a-f]{16}$/i;

function parseOptions(args) {
  const { values } = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    options: { url: { type: 'string' }, browsers: { type: 'string' }, 'expect-dist': { type: 'string' } },
  });
  const input = values.url ?? process.env.DEPLOYED_URL;
  assert.ok(input, '--url or DEPLOYED_URL is required');
  assert.match(input, /^https?:\/\//i, '--url must be an absolute HTTP or HTTPS URL');
  const url = new URL(input);
  assert.ok(url.protocol === 'http:' || url.protocol === 'https:', '--url must use HTTP or HTTPS');
  assert.ok(!url.username && !url.password, '--url must not contain credentials');
  const browsers = [...new Set((values.browsers ?? 'chromium,firefox').split(',').map((name) => name.trim()))];
  for (const name of browsers) assert.ok(Object.hasOwn(browserTypes, name), `Unsupported browser: ${JSON.stringify(name)}; use chromium or firefox`);
  assert.notEqual(values['expect-dist'], '', '--expect-dist requires a directory');
  return { url, browsers, dist: values['expect-dist'] };
}

async function verifyBytes(page, documentResponse, responses, dist, origin) {
  const root = await realpath(dist);
  const base = new URL('.', documentResponse.url()).pathname;
  const assets = await page.locator('script[src], link[rel~="stylesheet" i][href]').evaluateAll((elements) =>
    elements.map((element) => element.tagName === 'SCRIPT' ? element.src : element.href));
  const files = [[documentResponse, 'index.html']];
  for (const url of new Set(assets)) {
    const asset = new URL(url);
    if (asset.origin !== origin) continue;
    asset.hash = '';
    const response = responses.get(asset.href);
    if (!response) continue; // A declared but unloaded asset was not part of the journey.
    assert.ok(asset.pathname.startsWith(base), `Loaded asset is outside the deployment subpath: ${asset.href}`);
    files.push([response, decodeURIComponent(asset.pathname.slice(base.length))]);
  }
  const report = [];
  for (const [response, path] of files) {
    assert.equal(response.status(), 200, `${response.url()} must return HTTP 200 for byte verification`);
    const file = await realpath(resolve(root, path));
    const within = relative(root, file);
    assert.ok(within && within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within), `Asset is outside --expect-dist: ${path}`);
    const [live, local] = await Promise.all([response.body(), readFile(file)]);
    const sha256 = createHash('sha256').update(live).digest('hex');
    const expected = createHash('sha256').update(local).digest('hex');
    assert.ok(live.length === local.length && sha256 === expected,
      `${path}: live ${live.length} bytes ${sha256}; local ${local.length} bytes ${expected}`);
    report.push({ path, bytes: live.length, sha256 });
  }
  return report;
}

async function playJourney(page, url, dist, responses, result) {
  const get = (id) => page.getByTestId(id);
  const click = (id) => get(id).click();
  const text = (id) => get(id).innerText();
  const digest = async () => (await get('hud-digest').textContent())?.trim() ?? '';
  const attr = (id, name) => get(id).getAttribute(name);

  const documentResponse = await page.goto(url.href);
  result.navigationStatus = documentResponse?.status();
  assert.equal(result.navigationStatus, 200, 'Deployment entry must return HTTP 200');
  await get('screen-title').waitFor({ state: 'visible' });
  if (dist) result.files = await verifyBytes(page, documentResponse, responses, dist, url.origin);
  await click('btn-title-new-game');
  await get('screen-new-game').waitFor({ state: 'visible' });
  assert.equal(await page.locator('[data-testid="version-switch"]').count(), 0, 'single-engine setup must not expose a version switch');
  assert.equal(await attr('faction-choice-faction-001', 'aria-pressed'), 'true', 'Expected default player faction');
  await click('newgame-next-ruler');
  assert.equal(await attr('mode-modernized', 'aria-pressed'), 'true', 'Expected default modernized pacing');
  await get('seed-input').fill('1');
  await click('btn-start-game');
  assert.equal(await attr('hud-mode', 'data-mode'), 'modernized');
  result.startDate = await text('hud-date');
  assert.equal(result.startDate, '200 年 1 月');
  const canvas = get('game-canvas');
  await canvas.waitFor({ state: 'visible' });
  result.canvasColors = await canvas.evaluate((element) => {
    const pixels = element.getContext('2d').getImageData(0, 0, element.width, element.height).data;
    const colors = new Set();
    for (let i = 0; i < pixels.length; i += 4) {
      const rgb = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
      if (pixels[i + 3] === 255 && rgb !== 0x102134) colors.add(rgb);
    }
    return colors.size;
  });
  assert.ok(result.canvasColors >= 4, `Expected four non-background canvas colors, got ${result.canvasColors}`);
  result.cityButtons = await page.locator('button[data-testid^="city-btn-"]').count();
  assert.equal(result.cityButtons, 24, 'Expected 24 city buttons');

  await click('city-btn-city-001');
  const portraits = page.locator('[data-testid="city-card"] img.officer-portrait, [data-testid^="roster-officer-"] img.officer-portrait');
  assert.ok(await portraits.count() > 0, 'Expected offline officer portrait images in the selected city card or roster');
  await page.waitForFunction(() => {
    const images = [...document.querySelectorAll('[data-testid="city-card"] img.officer-portrait, [data-testid^="roster-officer-"] img.officer-portrait')];
    return images.length > 0 && images.every((image) => image.complete && image.naturalWidth > 0);
  });
  assert.ok((await portraits.evaluateAll((images) => images.every((image) => image.complete && image.naturalWidth > 0))),
    'Every selected-city officer portrait must load as a WebP image');
  await click('dock-domestic');
  await click('submenu-action-develop-farm');
  await click('action-develop-farm');
  assert.equal(await get('result-card').isVisible(), true, 'domestic command should show its result card');
  result.savedDigest = await digest();
  assert.match(result.savedDigest, digestPattern);
  await click('btn-save-load');
  await click('btn-save-local');
  await get('save-notice').waitFor({ state: 'visible' });
  assert.ok(await page.evaluate((key) => localStorage.getItem(key), saveSlot), 'The manual save slot is empty');

  result.reloadStatus = (await page.reload())?.status();
  assert.equal(result.reloadStatus, 200, 'Full reload must return HTTP 200');
  await get('screen-title').waitFor({ state: 'visible' });
  await click('btn-open-load');
  await click('btn-load-local');
  await get('modal-save-load').waitFor({ state: 'hidden' });
  result.restoredDigest = await digest();
  assert.equal(result.restoredDigest, result.savedDigest, 'Restored digest must match the saved digest');

  await click('city-btn-city-001');
  await click('dock-domestic');
  await click('submenu-action-develop-commerce');
  await click('action-develop-commerce');
  result.commerceDigest = await digest();
  assert.notEqual(result.commerceDigest, result.savedDigest, 'Commerce did not advance the restored session');
  await click('dock-intel');
  await click('submenu-action-auto-ai');
  assert.equal(await get('dock-toggle-manual-ai').isChecked(), true, 'Automatic AI mode should remain enabled');
  await click('action-end-turn');
  result.finalDate = await text('hud-date');
  assert.equal(result.finalDate, '200 年 2 月', 'One click must reach month two');
  assert.equal(await get('battle-round').count(), 0, 'Unrelated battle must stay offscreen');
  if (await attr('dock-intel', 'aria-expanded') !== 'true') await click('dock-intel');
  await click('strategic-back');
  await click('submenu-action-briefing');
  const collapsedBriefing = page.locator('[data-testid="monthly-briefing"]:not([open]) summary');
  if (await collapsedBriefing.count()) await collapsedBriefing.evaluate((summary) => summary.click());
  assert.match(await text('monthly-briefing'), /200 年 2 月/);
  result.finalDigest = await digest();
  assert.match(result.finalDigest, digestPattern);

  const visibleText = await page.locator('body').innerText();
  assert.doesNotMatch(visibleText, leakedText, `Unlocalized value in visible text: ${visibleText.match(leakedText)?.[0]}`);
}

async function verifyBrowser(name, url, dist) {
  const health = { consoleErrors: [], pageErrors: [], externalRequests: [], httpErrors: [], requestErrors: [] };
  const result = { browser: name, viewport, passed: false, health };
  const responses = new Map();
  const allowed = (target) => /^(blob|data):/.test(target) || new URL(target).origin === url.origin;
  let browser;
  try {
    browser = await browserTypes[name].launch({
      headless: true,
      executablePath: process.env[`PLAYWRIGHT_${name.toUpperCase()}_EXECUTABLE_PATH`] || undefined,
    });
    result.version = browser.version();
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
    context.on('console', (message) => { if (message.type() === 'error') health.consoleErrors.push(message.text()); });
    context.on('page', (page) => page.on('pageerror', (error) => health.pageErrors.push(error.message)));
    context.on('response', (response) => {
      responses.set(response.url(), response);
      if (response.status() >= 400) health.httpErrors.push({ url: response.url(), status: response.status() });
    });
    await context.routeWebSocket('**/*', (socket) => {
      if (allowed(socket.url())) socket.connectToServer();
      else { health.externalRequests.push(socket.url()); return socket.close(); }
    });
    await context.route('**/*', async (route) => {
      const target = route.request().url();
      if (!allowed(target)) {
        health.externalRequests.push(target);
        return route.abort();
      }
      if (/^(blob|data):/.test(target)) return route.continue();

      // Playwright does not route redirects in a browser request chain. Fetch only
      // this hop, and never hand a redirect back to the browser on this static site.
      try {
        const response = await route.fetch({ maxRedirects: 0, timeout: 15_000 });
        const headers = response.headers();
        if (response.status() >= 300 && response.status() < 400 && headers.location) {
          const destination = new URL(headers.location, target).href;
          if (!allowed(destination)) health.externalRequests.push(destination);
          health.requestErrors.push(`Unexpected redirect: ${target} -> ${destination}; use the final deployment URL`);
          return route.abort();
        }
        // API fetch returns decoded bytes, not the compressed transfer body.
        if (headers['content-encoding']) {
          delete headers['content-encoding'];
          delete headers['content-length'];
        }
        await route.fulfill({ response, headers });
      } catch (error) {
        health.requestErrors.push(`${target}: ${error.message}`);
        await route.abort();
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5_000);
    page.setDefaultNavigationTimeout(20_000);
    await playJourney(page, url, dist, responses, result);
  } catch (error) {
    result.error = error.message;
  } finally {
    await browser?.close();
  }
  result.passed = !result.error && Object.values(health).every((errors) => errors.length === 0);
  return result;
}

const report = { check: 'M3-07', passed: false, browsers: [] };
try {
  const { url, browsers, dist } = parseOptions(process.argv.slice(2));
  report.url = url.href;
  for (const browser of browsers) report.browsers.push(await verifyBrowser(browser, url, dist));
  report.passed = report.browsers.every(({ passed }) => passed);
} catch (error) {
  report.error = error.message;
}
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.passed ? 0 : 1;
