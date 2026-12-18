import assert from 'node:assert/strict';
import test from 'node:test';
import { createState, drawUint32, exportPrng, restorePrng, seedPrng, stateDigest, transition } from '@bawang-dalu/core-sim';

for (const mode of ['classic', 'modernized']) {
  test(`${mode}: three same-seed replays preserve every step, event and cursor`, () => {
    const replay = () => {
      let state = createState(mode, 12345);
      return ['sample', 'sample', 'cancel', 'bogus', 'sample'].map((type) => {
        const result = transition(state, { type });
        state = result.state;
        return [stateDigest(state), state.prng.cursor, result.eventLog, result.outcome];
      });
    };
    const first = replay();
    assert.deepEqual(replay(), first);
    assert.deepEqual(replay(), first);
    assert.deepEqual(first.map((step) => step[1]), [1, 2, 2, 2, 3]);
    assert.equal(new Set(first.map((step) => step[0])).size, 3);
  });
}

test('invalid and cancelled commands make no state, cursor or event changes', () => {
  const state = transition(createState('classic', 0), { type: 'sample' }).state;
  const before = stateDigest(state);
  const beforePrng = exportPrng(state.prng);
  for (const command of [{ type: 'cancel' }, { type: 'bogus' }, {}, null]) {
    const result = transition(state, command);
    assert.equal(result.outcome, command?.type === 'cancel' ? 'cancelled' : 'invalid');
    assert.strictEqual(result.state, state);
    assert.equal(stateDigest(result.state), before);
    assert.deepEqual(exportPrng(result.state.prng), beforePrng);
    assert.deepEqual(result.eventLog, []);
  }
});

test('PRNG snapshots round-trip, continue, and reject inconsistent data', () => {
  const initial = seedPrng(0);
  const first = drawUint32(initial);
  assert.equal(first.value, 1144304738);
  assert.equal(initial.cursor, 0);
  assert.equal(first.next.cursor, 1);
  const snapshot = JSON.parse(JSON.stringify(exportPrng(first.next)));
  assert.deepEqual(drawUint32(restorePrng(snapshot)), drawUint32(first.next));
  for (const changes of [{ algorithm: 'unknown' }, { seed: 1 }, { state: 0 }, { cursor: 2 }, { cursor: -1 }]) {
    assert.throws(() => restorePrng({ ...snapshot, ...changes }), /Invalid PRNG snapshot/);
  }
  assert.throws(() => seedPrng(2 ** 32), /uint32/);
});

test('state digest ignores metadata and key order, but includes mode, seed and cursor', () => {
  const base = createState('classic', 5);
  const state = transition(base, { type: 'sample' }).state;
  const replay = { prng: { timestamp: 5000, ...state.prng }, step: state.step, ruleMode: state.ruleMode,
    version: state.version, timestamp: 42, animationFrame: 7 };
  assert.equal(stateDigest(replay), stateDigest(state));
  assert.notEqual(stateDigest(base), stateDigest(createState('modernized', 5)));
  assert.notEqual(stateDigest(base), stateDigest(createState('classic', 6)));
  assert.notEqual(stateDigest(state), stateDigest({ ...state, prng: base.prng }));
  assert.throws(() => createState('unknown', 5), /Invalid rule mode/);
});
