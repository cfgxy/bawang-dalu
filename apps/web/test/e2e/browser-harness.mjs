import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox } from 'playwright-core';
import { computeFactionOrderBudget, createGame, dispatchCommand, serializeSave, stateDigest, stepAiOnce } from '@bawang-dalu/core-sim';

export const HUMAN = 'faction-001';
export const AI = 'faction-002';
export const SMALL = { width: 1280, height: 720 };
export const LARGE = { width: 1920, height: 1080 };
const SAVE_SLOT = 'bawang-dalu:save';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));

export function threatenedCapitalSave() {
  let state = createGame('modernized', 70, { scenarioId: 'national-campaign' });
  for (const _ of state.factions) state = dispatchCommand(state, { type: 'endFactionTurn', factionId: state.activeFactionId }).state;
  // A deliberately exposed February capital with an intact friendly retreat route.
  const capital = state.cities.find(({ id }) => id === 'city-001');
  const source = state.cities.find(({ id }) => id === 'city-022');
  Object.assign(capital, { garrison: 10, defense: 12, food: 15 });
  Object.assign(source, { garrison: 290, food: 999, defense: 60, order: 80, cooldownMonths: 0, starving: false });
  for (const [index, officer] of state.officers.filter(({ cityId }) => cityId === capital.id).entries()) officer.troops = index === 0 ? 85 : index === 1 ? 45 : 0;
  for (const officer of state.officers.filter(({ cityId }) => cityId === source.id)) officer.troops = 230;
  for (const city of state.cities.filter(({ factionId, id }) => factionId === 'faction-006' && id !== source.id)) {
    Object.assign(city, { garrison: 0, food: 900, defense: 55, gold: 0, cooldownMonths: 1 });
    for (const officer of state.officers.filter(({ cityId }) => cityId === city.id)) officer.troops = 0;
  }
  for (const city of state.cities.filter(({ factionId }) => factionId === null)) city.garrison = 500;
  for (const faction of state.factions) { const budget = computeFactionOrderBudget(state, faction.id); faction.orderCap = budget.orderCap; faction.ordersUsedThisTurn = faction.id === 'faction-006' ? 0 : budget.orderCap; faction.commandsRemaining = faction.id === 'faction-006' ? budget.availableOrders : 0; }
  return serializeSave(state);
}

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
        const health = { consoleErrors: [], pageErrors: [], externalRequests: [], httpErrors: [] };
        const allowed = (target) => target.startsWith(url) || /^(blob|data):/.test(target);
        context.on('console', (message) => { if (message.type() === 'error') health.consoleErrors.push(message.text()); });
        context.on('page', (page) => page.on('pageerror', (error) => health.pageErrors.push(error.message)));
        context.on('request', (request) => { if (!allowed(request.url())) health.externalRequests.push(request.url()); });
        context.on('response', (response) => { if (response.status() >= 400) health.httpErrors.push(`${response.status()} ${response.url()}`); });
        try {
          await context.route('**/*', (route) => allowed(route.request().url()) ? route.continue() : route.abort());
          const page = await context.newPage();
          page.setDefaultTimeout(3500);
          assert.equal((await page.goto(url))?.status(), 200);
          await scenario(new Game(page));
        } finally {
          await context.close();
          for (const [metric, values] of Object.entries(health)) t.diagnostic(`${metric}=${values.length}`);
          assert.deepEqual(health, { consoleErrors: [], pageErrors: [], externalRequests: [], httpErrors: [] });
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
  async click(id) {
    if (id.startsWith('action-') && !id.startsWith('action-ai-') && !id.startsWith('action-end-') && !id.startsWith('action-buy-') && !id.startsWith('action-sell-') && !id.startsWith('action-batch-') && !id.startsWith('action-persuade-') && !id.startsWith('action-release-') && !id.startsWith('action-dismiss-') && await this.get('strategic-submenu').count()) {
      const slug = id.slice('action-'.length);
      const submenu = this.get(`submenu-action-${slug}`);
      if (await submenu.count()) { await submenu.click(); return this.get(id).click(); }
    }
    return this.get(id).click();
  }
  async select(id, value) {
    const actionControls = { 'levy-officer-select': ['military', 'levy'], 'levy-amount': ['military', 'levy'], 'transport-target': ['military', 'transport'], 'move-target': ['personnel', 'move-officer'], 'input-market-amount': ['domestic', 'trade-food'] };
    if (actionControls[id] && !(await this.get(id).count())) await this.openAction(...actionControls[id]);
    return this.get(id).selectOption(value);
  }
  fill(id, value) { return this.get(id).fill(String(value)); }
  text(id) { return this.get(id).innerText(); }
  attr(id, name) { return this.get(id).getAttribute(name); }
  digest() { return this.text('hud-digest'); }
  slot() { return this.page.evaluate((key) => localStorage.getItem(key), SAVE_SLOT); }
  events(type) { return this.page.locator(`#event-log li[data-event-type="${type}"]`); }
  get activeFaction() { return this.state.battle?.activeFactionId ?? (this.state.phase === 'prebattle' ? this.state.prebattle?.controllingFactionId : undefined) ?? this.state.activeFactionId; }

  async openAction(dock, slug) {
    if (!(await this.get(`submenu-action-${slug}`).count())) {
      if (await this.get('strategic-action').count()) await this.click('strategic-back');
      if (!(await this.get('strategic-submenu').count()) || await this.get('strategic-submenu').getAttribute('data-category') !== dock) await this.click(`dock-${dock}`);
    }
    await this.click(`submenu-action-${slug}`);
    await this.get('strategic-action').waitFor({ state: 'visible' });
  }

  async openConfirm({ playerFactionId = 'faction-001' } = {}) {
    await this.click('btn-title-new-game');
    await this.click(`faction-choice-${playerFactionId}`);
    await this.click('newgame-next-ruler');
    assert.equal(await this.page.locator('[data-testid="version-switch"]').count(), 0, 'single-engine setup must not expose a version switch');
  }

  async start(mode, seed, { autoAi = false, defaultMode = false, ...options } = {}) {
    this.options = { playerFactionId: options.playerFactionId ?? 'faction-001', ...(options.aiDifficulty ? { aiDifficulty: options.aiDifficulty } : {}) };
    if (await this.get('screen-title').count()) await this.openConfirm({ playerFactionId: options.playerFactionId ?? 'faction-001' });
    if (defaultMode) assert.equal(await this.attr(`mode-${mode}`, 'aria-pressed'), 'true');
    else await this.click(`mode-${mode}`);
    if (options.aiDifficulty && mode === 'modernized') await this.click(`ai-diff-${options.aiDifficulty}`);
    await this.fill('seed-input', seed);
    await this.click('btn-start-game');
    this.mode = mode;
    this.seed = seed;
    this.state = createGame(mode, seed, this.options);
    this.playerFactionId = this.state.factions.find((faction) => faction.player)?.id ?? HUMAN;
    this.eventLog = [...this.state.events];
    this.autoAi = autoAi;
    if (!this.autoAi) {
      await this.openAction('intel', 'auto-ai');
      await this.click('dock-toggle-manual-ai');
      assert.equal(await this.get('dock-toggle-manual-ai').isChecked(), false, 'manual AI mode must be enabled');
      await this.click('strategic-back');
      await this.click('btn-dock-close');
    }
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
    if (['developFarm', 'developCommerce', 'pacifyCity', 'buildDefense', 'searchCity'].includes(command.type) && !command.officerId) {
      const city = this.state.cities.find(({ id: cityId }) => cityId === command.cityId);
      const officer = this.state.officers.find((item) => city?.stationedOfficers.includes(item.id) && !item.actedStrategicThisTurn && item.stamina >= 15);
      if (officer) command = { ...command, officerId: officer.id };
    }
    if (command.type === 'dispatchExpedition') {
      if (!(await this.get('prebattle-staging').count())) {
        await this.click('btn-open-formation');
        const source = this.state.cities.find((city) => city.id === command.sourceCityId);
        const formation = this.state.officers.filter((officer) => source?.stationedOfficers.includes(officer.id) && officer.troops > 0)
          .sort((a, b) => b.baseAttributes.command + b.baseAttributes.martial - a.baseAttributes.command - a.baseAttributes.martial || a.id.localeCompare(b.id)).slice(0, 5);
        const officers = formation.length ? formation : this.state.officers.filter((officer) => source?.stationedOfficers.includes(officer.id)).slice(0, 5);
        const open = { type: 'openPrebattle', factionId: command.factionId, sourceCityId: command.sourceCityId, targetCityId: command.targetCityId, commanderId: officers[0]?.id ?? command.commanderId, officerIds: officers.map(({ id: officerId }) => officerId) };
        this.record(open, dispatchCommand(this.state, open));
      }
      const selected = this.state.prebattle?.selectedOfficerIds ?? [];
      if (!selected.includes(command.commanderId)) {
        await this.click(`staging-officer-check-${command.commanderId}`);
        const updateSelection = { type: 'updatePrebattle', selectedOfficerIds: [...selected, command.commanderId], commanderId: this.state.prebattle.commanderId ?? command.commanderId };
        this.record(updateSelection, dispatchCommand(this.state, updateSelection));
      }
      if (this.state.prebattle.commanderId !== command.commanderId) {
        await this.click(`staging-commander-${command.commanderId}`);
        const updateCommander = { type: 'updatePrebattle', selectedOfficerIds: this.state.prebattle.selectedOfficerIds, commanderId: command.commanderId };
        this.record(updateCommander, dispatchCommand(this.state, updateCommander));
      }
      if (command.troops !== undefined) {
        const allocations = { ...this.state.prebattle.troopAllocations, [command.commanderId]: command.troops };
        await this.page.locator(`[data-testid="staging-officer-${command.commanderId}"] input[type="number"]`).fill(String(command.troops));
        const update = { type: 'updatePrebattle', commanderId: command.commanderId, selectedOfficerIds: this.state.prebattle.selectedOfficerIds, troopAllocations: allocations };
        this.record(update, dispatchCommand(this.state, update));
      }
      await this.click('staging-confirm');
      const confirm = { type: 'confirmPrebattle' };
      this.record(confirm, dispatchCommand(this.state, confirm));
      this.commandClicks++;
      await this.checkpoint();
      return [];
    }
    await this.click(id);
    this.commandClicks++;
    const transition = dispatchCommand(this.state, command);
    this.record(command, transition, outcome);
    if (this.autoAi && ['endFactionTurn', 'battleEndTurn', 'battleRespondDuel'].includes(command.type)) this.simulateAi('all');
    await this.checkpoint();
    return transition.eventLog;
  }

  hiddenBattle() {
    return this.state.battle &&
      ![this.state.battle.attackerFactionId, this.state.battle.defenderFactionId].includes(this.playerFactionId);
  }

  simulateAi(scope) {
    const phase = this.state.phase;
    for (let limit = 0; limit < 1500; limit++) {
      if (this.state.phase === 'prebattle' && this.state.prebattle?.controllingFactionId === this.playerFactionId) return;
      const hidden = this.hiddenBattle();
      if (this.state.ended || (!hidden && (this.activeFaction === this.playerFactionId || this.state.battle?.pendingDuel))) return;
      const result = stepAiOnce(this.state);
      this.record(result.command, result);
      if (this.hiddenBattle()) continue;
      if (scope === 'step' || (scope === 'turn' && (hidden || this.state.phase !== phase || ['endFactionTurn', 'battleEndTurn'].includes(result.command.type)))) return;
    }
    assert.fail('AI click exceeded its command budget');
  }

  async ai(scope = 'turn') {
    assert.notEqual(this.activeFaction, this.playerFactionId);
    const actionId = `action-ai-${scope === 'all' ? 'skip-all' : scope}`;
    if (!(await this.get(actionId).isVisible().catch(() => false)) && !this.state.battle) await this.openAction('intel', 'auto-ai');
    await this.click(actionId);
    this.commandClicks++;
    this.simulateAi(scope);
    await this.checkpoint();
  }

  aiSkipAll() { return this.ai('all'); }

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
    const slugs = { developFarm: 'develop-farm', developCommerce: 'develop-commerce', pacifyCity: 'pacify-city', buildDefense: 'build-defense', searchCity: 'search-city', recruitOfficer: 'recruit-officer', rewardOfficer: 'reward-officer', moveOfficer: 'move-officer', transferEquipment: 'transfer-equipment', undoLastCommand: 'undo' };
    if (slugs[type]) await this.openAction(type === 'searchCity' || type === 'recruitOfficer' || type === 'rewardOfficer' || type === 'moveOfficer' || type === 'transferEquipment' ? 'personnel' : 'domestic', slugs[type]);
    await this.command(`action-${id}`, { type, factionId: this.playerFactionId, cityId, ...extra });
  }

  async expeditionForm(sourceCityId, targetCityId, commanderId, troops) {
    if (this.state.phase === 'prebattle') return { type: 'dispatchExpedition', factionId: this.playerFactionId, sourceCityId, targetCityId, commanderId, ...(troops === undefined ? {} : { troops }) };
    await this.city(sourceCityId);
    await this.openAction('military', 'expedition');
    await this.select('expedition-target', targetCityId);
    return { type: 'dispatchExpedition', factionId: this.playerFactionId, sourceCityId, targetCityId, commanderId, ...(troops === undefined ? {} : { troops }) };
  }

  async expedition(...args) { await this.command('btn-open-formation', await this.expeditionForm(...args)); }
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
