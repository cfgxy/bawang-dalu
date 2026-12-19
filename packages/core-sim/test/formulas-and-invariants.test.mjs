import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceCalendar, tacticTierForIntellect, isFourWayAdjacent, duelRoundResolution, validateStateInvariants, createGame } from '@bawang-dalu/core-sim';

test('formula thresholds and anti-wrap adjacency', () => { assert.equal(advanceCalendar(1, 11, 1, 2).month0, 0); assert.equal(tacticTierForIntellect(85), 4); assert.equal(isFourWayAdjacent({ x: 0, y: 0 }, { x: 255, y: 0 }, 'modernized'), false); assert.equal(duelRoundResolution(0, 0), 'tie'); });
test('fresh scenario satisfies invariants', () => { assert.equal(validateStateInvariants(createGame()).valid, true); });
