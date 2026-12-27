import { previewCommand, dispatchCommand, stateDigest } from './index.js';
import { chooseAiCommand, chooseControlledCommand, runAiGame, type AiGameReport } from './ai.js';
import { runGame } from './gameRunner.js';
import { createGame } from './scenario.js';
import type { AiDifficulty, Command, RuleMode, Transition } from './types.js';

const modes = ['classic', 'modernized'] as const;
const seeds = Array.from({ length: 10 }, (_, index) => index + 1);
const defaultCommandLimit = 10_000;

function checkModeDifference() {
  const command: Command = { type: 'batchDomestic', factionId: 'faction-001', commands: [
    { type: 'developFarm', factionId: 'faction-001', cityId: 'city-001' },
    { type: 'developCommerce', factionId: 'faction-001', cityId: 'city-002' },
  ] };
  const classic = createGame('classic', 1);
  const modernized = createGame('modernized', 1);
  const previews = { classic: previewCommand(classic, command).valid, modernized: previewCommand(modernized, command).valid };
  const classicResult = dispatchCommand(classic, command);
  const modernResult = dispatchCommand(modernized, command);
  if (previews.classic || !previews.modernized || classicResult.outcome !== 'invalid' || modernResult.outcome !== 'applied') {
    throw new Error('Expected batchDomestic to be available only in modernized mode');
  }
  return { command: command.type, previews, outcomes: { classic: classicResult.outcome, modernized: modernResult.outcome } };
}

function checkpoint({ state, eventLog }: Transition) {
  return JSON.stringify([stateDigest(state), eventLog.map(({ type }) => type), state.prng.cursor]);
}

export function runDeterminismSuite() {
  const modeDifference = checkModeDifference();
  let stepsCompared = 0;
  let battleCommandsCompared = 0;
  for (const ruleMode of modes) for (const seed of seeds) {
    const baseline: string[] = [];
    const commands: string[] = [];
    let battleCommands = 0;
    let draws = 0;
    // Open with a legal neutral expedition and a tactic so every seed tests battle RNG.
    // Then stay on the strategic map for a fixed multi-month replay span.
    const choose = (state: Parameters<typeof chooseAiCommand>[0]): Command => {
      if (state.step === 0) return { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-002', targetCityId: 'city-003', commanderId: 'officer-003' };
      if (state.step === 1) return { type: 'battleUseTactic', unitId: 'unit-attacker', targetUnitId: 'unit-neutral', tacticId: 'tactic-disrupt' };
      return state.phase === 'battle' ? chooseAiCommand(state) : chooseControlledCommand(state);
    };
    const months = 4;
    const original = runGame(ruleMode, seed, months, defaultCommandLimit, choose, (result, command) => {
      baseline.push(checkpoint(result));
      commands.push(JSON.stringify(command));
      if (command.type.startsWith('battle')) battleCommands += 1;
      draws = result.state.prng.cursor;
    });
    if (original.months !== months || battleCommands === 0 || draws === 0) throw new Error('Incomplete determinism scenario');
    for (let replay = 1; replay <= 2; replay += 1) {
      let index = 0;
      const nextCommand = replay === 1 ? choose : () => JSON.parse(commands[index]!) as Command;
      runGame(ruleMode, seed, months, defaultCommandLimit, nextCommand, (result, command) => {
        if (checkpoint(result) !== baseline[index] || JSON.stringify(command) !== commands[index]) {
          throw new Error(`Determinism mismatch: ${ruleMode}, seed ${seed}, replay ${replay}, step ${index + 1}`);
        }
        index += 1;
      });
      if (index !== baseline.length) throw new Error('Determinism replay length mismatch');
      stepsCompared += index;
      battleCommandsCompared += battleCommands;
    }
  }
  return { allPassed: true, modes: [...modes], seeds: [...seeds], replaysPerSeed: 3, totalReplays: modes.length * seeds.length * 3, stepsCompared, battleCommandsCompared, modeDifference };
}

export function runControlledLongGame(ruleMode: RuleMode, seed: number, targetMonths = 100): AiGameReport {
  const report = runGame(ruleMode, seed, targetMonths, defaultCommandLimit, chooseControlledCommand);
  if (report.ended || report.months !== targetMonths) throw new Error('Controlled game did not reach its settlement target');
  return report;
}

export function runM2SoakSuite() {
  const determinism = runDeterminismSuite();
  const controlledLongGames = modes.map((mode) => runControlledLongGame(mode, 1));
  const naturalAiGames = modes.map((ruleMode) => {
    const games = seeds.map((seed) => runAiGame(ruleMode, seed));
    const endings = games.filter((game) => game.ended).length;
    const monthDistribution: Record<number, number> = {};
    for (const game of games) monthDistribution[game.months] = (monthDistribution[game.months] ?? 0) + 1;
    const bounds = (resource: keyof AiGameReport['resourceBounds']) => ({
      min: Math.min(...games.map((game) => game.resourceBounds[resource].min)),
      max: Math.max(...games.map((game) => game.resourceBounds[resource].max)),
    });
    return {
      ruleMode, games, endings, endingRate: endings / games.length, monthDistribution,
      maxCommandsPerMonth: Math.max(...games.map((game) => game.maxCommandsPerMonth)),
      resourceBounds: { food: bounds('food'), gold: bounds('gold'), garrison: bounds('garrison') }, invariantErrors: 0,
    };
  });
  return { allPassed: true, determinism, controlledLongGames, naturalAiGames };
}

export function runV3SoakSuite({ seedCount = 15, maxMonths = 36 }: { seedCount?: number; maxMonths?: number } = {}) {
  if (!Number.isSafeInteger(seedCount) || seedCount < 15 || seedCount > 30) throw new RangeError('V3 soak requires at least 15 deterministic seeds');
  const commandTypes = ['refillCityTroops', 'battleUseItem', 'battleChangeFormation', 'battleBorrowWind'] as const;
  const actionCounts: Record<string, number> = Object.fromEntries([...commandTypes, 'defenderGateOccupancy'] .map((key) => [key, 0]));
  const factions: Record<string, { games: number; surviving: number; wins: number }> = {};
  const games = Array.from({ length: seedCount }, (_, index) => {
    let lastState: import('./types.js').State | undefined;
    const game = runGame('modernized', index + 1, maxMonths, defaultCommandLimit, chooseAiCommand, (result, command) => {
      lastState = result.state;
      if (commandTypes.includes(command.type as typeof commandTypes[number])) actionCounts[command.type] = (actionCounts[command.type] ?? 0) + 1;
      const battle = result.state.battle;
      if (battle && battle.activeFactionId === battle.defenderFactionId && (battle.gates ?? []).some((gate) => battle.units.some((unit) => unit.factionId === battle.defenderFactionId && unit.troops > 0 && unit.x === gate.x && unit.y === gate.y))) actionCounts.defenderGateOccupancy = (actionCounts.defenderGateOccupancy ?? 0) + 1;
    }, { scenarioId: 'national-campaign', ruleset: 'v3-p2', aiDifficulty: 'advanced' });
    if (!lastState) throw new Error('V3 soak did not execute');
    for (const faction of lastState.factions) {
      const result = factions[faction.id] ??= { games: 0, surviving: 0, wins: 0 };
      result.games += 1;
      if (lastState.cities.some((city) => city.factionId === faction.id)) result.surviving += 1;
      if (game.ending === 'unification' && lastState.cities.some((city) => city.factionId === faction.id)) result.wins += 1;
    }
    return game;
  });
  const invariantErrors = games.reduce((sum, game) => sum + game.invariantErrors, 0);
  const illegalResourceGains = games.reduce((sum, game) => sum + game.illegalResourceGains, 0);
  return { allPassed: invariantErrors === 0 && illegalResourceGains === 0, ruleset: 'v3-p2', seeds: games.map((game) => game.seed), games, factions, actionCounts, invariantErrors, illegalResourceGains };
}

const m3Configurations = [
  { name: 'classic', ruleMode: 'classic', difficulty: 'classic' },
  { name: 'modernized-standard', ruleMode: 'modernized', difficulty: 'standard' },
  { name: 'modernized-advanced', ruleMode: 'modernized', difficulty: 'advanced' },
] as const satisfies ReadonlyArray<{ name: string; ruleMode: RuleMode; difficulty: AiDifficulty }>;

export function runM3SoakSuite({ seedCount = 30, maxMonths = 300 }: { seedCount?: number; maxMonths?: number } = {}) {
  if (!Number.isSafeInteger(seedCount) || seedCount < 1 || seedCount > 30) throw new RangeError('Invalid M3 seed count');
  const seeds = Array.from({ length: seedCount }, (_, index) => index + 1);
  const configurations = m3Configurations.map((config) => {
    const options = { scenarioId: 'national-campaign', aiDifficulty: config.difficulty } as const;
    const games = seeds.map((seed) => runAiGame(config.ruleMode, seed, { ...options, maxMonths }));
    const controlled = runGame(config.ruleMode, 1, maxMonths, defaultCommandLimit, chooseControlledCommand, options);
    if (controlled.ended || controlled.months !== maxMonths || controlled.longestNoCaptureMonths !== maxMonths) {
      throw new Error(`M3 ${config.name}: controlled game did not reach its continuous settlement target`);
    }
    const endings = { unification: 0, defeat: 0 };
    const monthDistribution: Record<number, number> = {};
    // Ending rate and month distribution concern only natural games. Bounds and
    // maxima include the controlled game as well as every natural game.
    for (const game of games) {
      if (game.ending) endings[game.ending] += 1;
      else if (game.months !== maxMonths) throw new Error(`M3 ${config.name}: natural game stopped without an ending`);
      monthDistribution[game.months] = (monthDistribution[game.months] ?? 0) + 1;
    }
    const all = [...games, controlled];
    const bounds = (pick: (game: AiGameReport) => { min: number; max: number }) => ({
      min: Math.min(...all.map((game) => pick(game).min)), max: Math.max(...all.map((game) => pick(game).max)),
    });
    return {
      ...config, games, controlled, endings, endingRate: (endings.unification + endings.defeat) / games.length, monthDistribution,
      cityCountBounds: {
        byFaction: Object.fromEntries(Object.keys(controlled.cityCountBounds.byFaction).map((id) => [id, bounds((game) => game.cityCountBounds.byFaction[id]!)])),
        activeFactions: bounds((game) => game.cityCountBounds.activeFactions),
      },
      resourceBounds: { food: bounds((game) => game.resourceBounds.food), gold: bounds((game) => game.resourceBounds.gold), garrison: bounds((game) => game.resourceBounds.garrison) },
      longestNoCaptureMonths: Math.max(...all.map((game) => game.longestNoCaptureMonths)),
      naturalLongestNoCaptureMonths: Math.max(...games.map((game) => game.longestNoCaptureMonths)),
      maxCommandsPerMonth: Math.max(...all.map((game) => game.maxCommandsPerMonth)),
      invariantErrors: all.reduce((sum, game) => sum + game.invariantErrors, 0),
      illegalResourceGains: all.reduce((sum, game) => sum + game.illegalResourceGains, 0),
    };
  });
  return { allPassed: true, scenarioId: 'national-campaign', maxMonths, seeds, totalGames: configurations.length * (seedCount + 1), configurations };
}
