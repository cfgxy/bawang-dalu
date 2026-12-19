import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, dispatchCommand, serializeSave, loadSave, SaveRejectedError } from '@bawang-dalu/core-sim';

test('strategic save round trips', () => { const state = createGame('classic', 6); const loaded = loadSave(serializeSave(state)); assert.deepEqual(loaded.prng, state.prng); assert.equal(loaded.step, state.step); });
test('battle save is rejected', () => { const state = createGame('classic', 6); const battle = dispatchCommand(state, { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-002', targetCityId: 'city-003', commanderId: 'officer-003', troops: 20 }).state; assert.throws(() => serializeSave(battle), SaveRejectedError); });
