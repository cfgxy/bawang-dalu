export interface PrngSnapshot {
  readonly algorithm: 'mulberry32-v1';
  readonly seed: number;
  readonly state: number;
  readonly cursor: number;
}

const increment = 0x6d2b79f5;
const algorithm = 'mulberry32-v1';

function isUint32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

export function seedPrng(seed: number): PrngSnapshot {
  if (!isUint32(seed)) throw new RangeError('PRNG seed must be a uint32');
  return Object.freeze({ algorithm, seed: seed >>> 0, state: seed >>> 0, cursor: 0 });
}

export function restorePrng(snapshot: unknown): PrngSnapshot {
  if (snapshot === null || typeof snapshot !== 'object') throw new TypeError('Invalid PRNG snapshot');
  const value = snapshot as Partial<PrngSnapshot>;
  const { seed, state, cursor } = value;
  if (value.algorithm !== algorithm || !isUint32(seed) || !isUint32(state) ||
      typeof cursor !== 'number' || !Number.isSafeInteger(cursor) || cursor < 0 ||
      state !== ((seed + Math.imul(cursor, increment)) >>> 0)) {
    throw new TypeError('Invalid PRNG snapshot');
  }
  return Object.freeze({ algorithm, seed: seed >>> 0, state: state >>> 0, cursor: cursor || 0 });
}

export function exportPrng(snapshot: PrngSnapshot): PrngSnapshot {
  return restorePrng(snapshot);
}

export function drawUint32(snapshot: PrngSnapshot): Readonly<{ value: number; next: PrngSnapshot }> {
  if (snapshot.cursor === Number.MAX_SAFE_INTEGER) throw new RangeError('PRNG cursor exhausted');
  const state = (snapshot.state + increment) >>> 0;
  let word = Math.imul(state ^ (state >>> 15), state | 1);
  word ^= word + Math.imul(word ^ (word >>> 7), word | 61);
  const value = (word ^ (word >>> 14)) >>> 0;
  return { value, next: Object.freeze({ algorithm, seed: snapshot.seed, state, cursor: snapshot.cursor + 1 }) };
}
