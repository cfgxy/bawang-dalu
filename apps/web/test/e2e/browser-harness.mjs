import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox } from 'playwright-core';
import { createGame, dispatchCommand, stateDigest, stepAiOnce } from '@bawang-dalu/core-sim';

export const HUMAN = 'faction-001';
export const AI = 'faction-002';
export const SMALL = { width: 1280, height: 720 };
export const LARGE = { width: 1920, height: 1080 };
const SAVE_SLOT = 'bawang-dalu:five-city:save';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));

export async function startHarness(browserName = process.env.PLAYWRIGHT_BROWSER ?? 'chromium') {
  assert.ok(browserName === 'chromium' || browserName === 'firefox', `unsupported browser: ${browserName}`);
  const server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      const path = resolve(DIST, `.${pathname === '/' ? '/index.html' : pathname}`);
      if (!path.startsWith(resolve(DIST) + sep)) throw new Error('outside dist');
      const contents = await readFile(path);
      res.writeHead(200, { 'Content-Type': MIME[extname(path)] ?? 'application/octet-stream' });
      res.end(contents);
    } catch {
      res.writeHead(404).end();
    }
  });
  const closeServer = () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/`;
  try {
    const browserType = browserName === 'firefox' ? firefox : chromium;
    const executablePath = browserName === 'firefox'
      ? process.env.PLAYWRIGHT_FIREFOX_EXECUTABLE_PATH
      : process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    const browser = await browserType.launch({
      headless: true,
      executablePath: executablePath || undefined,
    });
    assert.ok(browser.version(), `${browserName} did not report a version`);
    return {
      browserName,
      version: browser.version(),
      async close() { try { await browser.close(); } finally { await closeServer(); } },
      async run(t, viewport, scenario) {
        const context = await browser.newContext({ viewport, acceptDownloads: true, serviceWorkers: 'block' });
        const health = { consoleErrors: [], pageErrors: [], externalRequests: [] };
        const allowed = (target) => target.startsWith(url) || /^(blob|data):/.test(target);
        context.on('console', (message) => { if (message.type() === 'error') health.consoleErrors.push(message.text()); });
        context.on('page', (page) => page.on('pageerror', (error) => health.pageErrors.push(error.message)));
        context.on('request', (request) => { if (!allowed(request.url())) health.externalRequests.push(request.url()); });
        try {
          await context.route('**/*', (route) => allowed(route.request().url()) ? route.continue() : route.abort());
          const page = await context.newPage();
          page.setDefaultTimeout(3500);
          assert.equal((await page.goto(url))?.status(), 200);
          await scenario(new Game(page));
        } finally {
          await context.close();
          for (const [metric, values] of Object.entries(health)) t.diagnostic(`${metric}=${values.length}`);
          assert.deepEqual(health, { consoleErrors: [], pageErrors: [], externalRequests: [] });
        }
      },
    };
  } catch (error) {
    await closeServer();
    throw error;
  }
}

class Game {
  constructor(page) {
    this.page = page;
    this.commands = [];
    this.commandClicks = 0;
  }

  get(id) { return this.page.getByTestId(id); }
  click(id) { return this.get(id).click(); }
  select(id, value) { return this.get(id).selectOption(value); }
  fill(id, value) { return this.get(id).fill(String(value)); }
  text(id) { return this.get(id).innerText(); }
  attr(id, name) { return this.get(id).getAttribute(name); }
  digest() { return this.text('hud-digest'); }
  slot() { return this.page.evaluate((key) => localStorage.getItem(key), SAVE_SLOT); }
  events(type) { return this.page.locator(`#event-log li[data-event-type="${type}"]`); }
  get activeFaction() { return this.state.battle?.activeFactionId ?? this.state.activeFactionId; }

  async start(mode, seed, options = {}) {
    assert.equal(await this.get('screen-new-game').isVisible(), true);
    this.options = { scenarioId: 'five-city', ...options };
    await this.click(`scenario-${options.scenarioId ?? 'five-city'}`);
    await this.click(`mode-${mode}`);
    if (options.playerFactionId && options.scenarioId === 'national-campaign') await this.click(`faction-choice-${options.playerFactionId}`);
    if (options.aiDifficulty && mode === 'modernized') await this.click(`ai-diff-${options.aiDifficulty}`);
    await this.fill('seed-input', seed);
    await this.click('btn-start-game');
    this.mode = mode;
    this.seed = seed;
    this.state = createGame(mode, seed, this.options);
    this.playerFactionId = this.state.factions.find((faction) => faction.player)?.id ?? HUMAN;
    this.eventLog = [...this.state.events];
    assert.equal(await this.attr('hud-mode', 'data-mode'), mode);
    await this.checkpoint();
  }

  syncState(state) {
    this.state = state;
    this.playerFactionId = state.factions.find((faction) => faction.player)?.id ?? HUMAN;
    this.eventLog = [...state.events];
    this.commands = [];
  }

  record(command, result, outcome = 'applied') {
    assert.equal(result.outcome, outcome, `${JSON.stringify(command)}: ${result.reason ?? result.outcome}`);
    this.commands.push(command);
    this.eventLog.push(...result.eventLog);
    this.state = result.state;
  }

  async command(id, command, outcome = 'applied') {
    await this.click(id);
    this.commandClicks++;
    const transition = dispatchCommand(this.state, command);
    this.record(command, transition, outcome);
    await this.checkpoint();
    return transition.eventLog;
  }

  async ai(scope = 'turn') {
    assert.notEqual(this.activeFaction, this.playerFactionId);
    await this.click(`action-ai-${scope}`);
    this.commandClicks++;
    const phase = this.state.phase;
    for (let limit = 0; limit < 20; limit++) {
      const result = stepAiOnce(this.state);
      this.record(result.command, result);
      if (scope === 'step' || this.state.phase !== phase || this.activeFaction === this.playerFactionId ||
          this.state.battle?.pendingDuel || ['endFactionTurn', 'battleEndTurn'].includes(result.command.type)) {
        await this.checkpoint();
        return;
      }
    }
    assert.fail('AI click exceeded its command budget');
  }

  async aiSkipAll() {
    assert.notEqual(this.activeFaction, this.playerFactionId);
    await this.click('action-ai-skip-all');
    this.commandClicks++;
    for (let limit = 0; limit < 200 && this.activeFaction !== this.playerFactionId && !this.state.ended && !this.state.battle?.pendingDuel; limit++) {
      const result = stepAiOnce(this.state);
      this.commands.push(result.command);
      this.eventLog.push(...result.eventLog);
      this.state = result.state;
    }
    await this.checkpoint();
  }

  async aiUntilHuman(scope = 'turn') {
    for (let i = 0; i < 100 && this.activeFaction !== this.playerFactionId && !this.state.ended; i++) await this.ai(scope);
    assert.ok(this.activeFaction === this.playerFactionId || this.state.ended, 'AI did not hand back control');
  }

  async checkpoint() {
    const last = JSON.stringify(this.commands.at(-1));
    assert.equal(await this.digest(), stateDigest(this.state), `digest at step ${this.state.step}: ${last}`);
    assert.equal(await this.attr('hud-phase', 'data-phase'), this.state.phase);
    assert.equal(await this.get('event-log').getAttribute('id'), 'event-log');
    const actual = await this.page.locator('#event-log li[data-event-type]').evaluateAll((rows) => rows
      .filter((row) => !['event-save-accepted', 'event-save-rejected', 'event-load-rejected'].includes(row.dataset.eventType))
      .map((row) => [row.dataset.eventType, row.children[0].textContent, Boolean(row.children[1].textContent.trim())]));
    assert.deepEqual(actual, this.eventLog.map(({ type, step }) => [type, `步 ${step}`, true]), `ordered log: ${last}`);
  }

  uninterruptedDigest() {
    // Independently replay the recorded transactions without using any saves, loads, UI, or controller.
    const result = this.commands.reduce((state, command) => dispatchCommand(state, command).state, createGame(this.mode, this.seed, this.options));
    return stateDigest(result);
  }

  async city(cityId) { await this.click(`city-btn-${cityId}`); }

  async domestic(type, id, extra = {}, cityId = 'city-001') {
    await this.city(cityId);
    await this.command(`action-${id}`, { type, factionId: this.playerFactionId, cityId, ...extra });
  }

  async expeditionForm(sourceCityId, targetCityId, commanderId, troops) {
    await this.city(sourceCityId);
    await this.select('input-target-city', targetCityId);
    await this.select('input-officer', commanderId);
    await this.fill('input-amount', troops ?? '');
    return { type: 'dispatchExpedition', factionId: this.playerFactionId, sourceCityId, targetCityId, commanderId, ...(troops === undefined ? {} : { troops }) };
  }

  async expedition(...args) { await this.command('action-dispatch-expedition', await this.expeditionForm(...args)); }
  end() { return this.command('action-end-turn', { type: 'endFactionTurn', factionId: this.playerFactionId }); }
  battleEnd() { return this.command('battle-action-end-turn', { type: 'battleEndTurn' }); }
  retreat() { return this.command('battle-action-retreat', { type: 'battleRetreat' }); }

  attack(defenderUnitId = 'unit-defender') {
    return this.command('battle-action-attack', { type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId });
  }

  tactic(targetUnitId = 'unit-defender') {
    return this.command('battle-action-tactic', { type: 'battleUseTactic', unitId: 'unit-attacker', targetUnitId, tacticId: 'tactic-disrupt' });
  }

  async move(x, y) {
    await this.click('battle-mode-move');
    const id = `tile-btn-${x}-${y}`;
    assert.equal(await this.attr(id, 'data-reachable'), 'true');
    await this.command(id, { type: 'battleMove', unitId: 'unit-attacker', x, y });
  }

  async layout(primary, { canvas = true } = {}) {
    const size = await this.page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: innerWidth }));
    assert.ok(size.scroll <= size.width, `horizontal overflow: ${JSON.stringify(size)}`);
    for (const id of primary) {
      const locator = this.get(id);
      assert.equal(await locator.isVisible(), true, `${id} is hidden`);
      const { fits, hit } = await locator.evaluate((element) => {
        const r = element.getBoundingClientRect();
        const fits = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        // Center plus inset corners detect inspector clipping as well as overlapping UI.
        const mid = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
        const points = [mid, [r.left + 5, r.top + 5], [r.right - 5, r.bottom - 5]];
        return { fits, hit: points.every(([x, y]) => element.contains(document.elementFromPoint(x, y))) };
      });
      assert.ok(fits && hit, `${id} is offscreen or obstructed (${JSON.stringify({ fits, hit })})`);
    }
    if (!canvas) {
      assert.equal(await this.get('game-canvas').count(), 0, 'new game is not a map screen');
      return;
    }
    const box = await this.get('game-canvas').boundingBox();
    assert.ok(box && box.width > 200 && box.height > 150, `canvas too small: ${JSON.stringify(box)}`);
    const painted = await this.get('game-canvas').evaluate((element) => {
      const pixels = element.getContext('2d').getImageData(0, 0, element.width, element.height).data;
      const colors = new Set();
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] !== 255 || (pixels[i] === 16 && pixels[i + 1] === 33 && pixels[i + 2] === 52)) continue;
        colors.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
        if (colors.size >= 4) return true;
      }
      return false;
    });
    assert.equal(painted, true, 'Canvas2D must paint four or more non-background colors');
  }
}
