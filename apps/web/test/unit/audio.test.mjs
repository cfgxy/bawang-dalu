import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUDIO_BGM_ENABLED_KEY, AUDIO_BGM_VOLUME_KEY, AUDIO_MUTE_KEY, AUDIO_SFX_ENABLED_KEY, AUDIO_SFX_VOLUME_KEY,
  createSoundEngine,
} from '../../build/test/audio.js';

function memory(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), values };
}

function fakeAudioContext() {
  const nodes = { gains: [], oscillators: 0, compressors: 0 };
  const param = () => ({ value: 1, setValueAtTime(value) { this.value = value; }, setTargetAtTime(value) { this.value = value; }, exponentialRampToValueAtTime(value) { this.value = value; }, linearRampToValueAtTime(value) { this.value = value; }, cancelScheduledValues() {} });
  const node = () => ({ gain: param(), frequency: param(), connect() {}, disconnect() {}, start() {}, stop() {}, getChannelData: () => new Float32Array(32) });
  const start = Date.now();
  return class FakeAudioContext {
    static contexts = [];
    constructor() { this.state = 'running'; this.sampleRate = 22050; this.destination = {}; this.nodes = nodes; FakeAudioContext.contexts.push(this); }
    get currentTime() { return (Date.now() - start) / 1000; }
    createGain() { const value = node(); nodes.gains.push(value); return value; }
    createOscillator() { nodes.oscillators++; return { ...node(), type: 'sine', onended: null }; }
    createBufferSource() { return { ...node(), onended: null }; }
    createBiquadFilter() { return { ...node(), type: 'lowpass' }; }
    createBuffer() { return { getChannelData: () => new Float32Array(32) }; }
    createDynamicsCompressor() { nodes.compressors++; return node(); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
  };
}

test('audio scene changes are idempotent and unlock begins a scene once', (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  t.after(() => { if (original) Object.defineProperty(globalThis, 'AudioContext', original); else delete globalThis.AudioContext; });
  const Fake = fakeAudioContext();
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: Fake });
  const engine = createSoundEngine(memory());
  engine.setScene('title');
  assert.equal(engine.getSnapshot().unlocked, false);
  engine.unlock();
  const gainsAfterStart = Fake.contexts[0].nodes.gains.length;
  engine.setScene('title');
  assert.equal(engine.getSnapshot().scene, 'title');
  assert.equal(Fake.contexts[0].nodes.gains.length, gainsAfterStart);
  engine.setScene('strategy');
  assert.equal(engine.getSnapshot().scene, 'strategy');
  engine.dispose();
});

test('audio switches and volumes persist with defensive parsing and clamping', () => {
  assert.deepEqual(createSoundEngine().getSnapshot(), { muted: false, bgmEnabled: true, sfxEnabled: true, bgmVolume: .45, sfxVolume: .75, scene: 'silent', unlocked: false });
  const store = memory({ [AUDIO_MUTE_KEY]: 'bad', [AUDIO_BGM_ENABLED_KEY]: 'false', [AUDIO_SFX_ENABLED_KEY]: 'bad', [AUDIO_BGM_VOLUME_KEY]: '4', [AUDIO_SFX_VOLUME_KEY]: '-2' });
  const engine = createSoundEngine(store);
  assert.deepEqual(engine.getSnapshot(), { muted: false, bgmEnabled: false, sfxEnabled: true, bgmVolume: 1, sfxVolume: 0, scene: 'silent', unlocked: false });
  engine.setMuted(true); engine.setBgmEnabled(true); engine.setSfxEnabled(false); engine.setBgmVolume(.32); engine.setSfxVolume(.81);
  assert.equal(store.getItem(AUDIO_MUTE_KEY), 'true'); assert.equal(store.getItem(AUDIO_BGM_ENABLED_KEY), 'true');
  assert.equal(store.getItem(AUDIO_SFX_ENABLED_KEY), 'false'); assert.equal(store.getItem(AUDIO_BGM_VOLUME_KEY), '0.32'); assert.equal(store.getItem(AUDIO_SFX_VOLUME_KEY), '0.81');
  const restored = createSoundEngine(store).getSnapshot();
  assert.equal(restored.muted, true); assert.equal(restored.bgmVolume, .32); assert.equal(restored.sfxVolume, .81);
});

test('same sound cues are deduplicated within 65ms and can play again after the window', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  t.after(() => { if (original) Object.defineProperty(globalThis, 'AudioContext', original); else delete globalThis.AudioContext; });
  const Fake = fakeAudioContext();
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: Fake });
  const engine = createSoundEngine(); engine.unlock();
  const ctx = Fake.contexts[0];
  engine.play('uiClick'); const first = ctx.nodes.oscillators;
  engine.play('uiClick'); assert.equal(ctx.nodes.oscillators, first);
  await new Promise((resolve) => setTimeout(resolve, 75));
  engine.play('uiClick'); assert.ok(ctx.nodes.oscillators > first);
  engine.dispose();
});

test('background pause and resume update buses and preserve current scene', (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  t.after(() => { if (original) Object.defineProperty(globalThis, 'AudioContext', original); else delete globalThis.AudioContext; });
  const Fake = fakeAudioContext();
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: Fake });
  const engine = createSoundEngine(); engine.setScene('battle'); engine.unlock();
  const bgm = Fake.contexts[0].nodes.gains[0]; const sfx = Fake.contexts[0].nodes.gains[1];
  engine.setPaused(true); assert.equal(bgm.gain.value, 0); assert.equal(sfx.gain.value, 0);
  engine.setPaused(false); assert.equal(bgm.gain.value, .45); assert.equal(sfx.gain.value, .75); assert.equal(engine.getSnapshot().scene, 'battle');
  engine.dispose();
});

test('missing AudioContext and storage exceptions are silent no-ops', (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  t.after(() => { if (original) Object.defineProperty(globalThis, 'AudioContext', original); else delete globalThis.AudioContext; });
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: undefined });
  const engine = createSoundEngine({ getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } });
  assert.doesNotThrow(() => { engine.unlock(); engine.setScene('strategy'); engine.play('gateBreak'); engine.setPaused(true); engine.dispose(); });
});

test('App pairs pagehide audio pause with pageshow restoration', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /window\.addEventListener\('pageshow', show\)/);
  assert.match(app, /const show = \(\) => sound\.setPaused\(document\.hidden\)/);
  assert.match(app, /window\.removeEventListener\('pageshow', show\)/);
});
