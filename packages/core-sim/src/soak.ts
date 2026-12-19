import { previewCommand, dispatchCommand, stateDigest } from './index.js';
import { chooseAiCommand, chooseControlledCommand, runAiGame, type AiGameReport } from './ai.js';
import { runGame } from './gameRunner.js';
import { createGame } from './scenario.js';
import type { Command, RuleMode, Transition } from './types.js';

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
