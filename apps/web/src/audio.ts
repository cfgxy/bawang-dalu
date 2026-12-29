import type { StorageAdapter } from './controller.js';

export const AUDIO_MUTE_KEY = 'kyushu:audio:muted';
export const AUDIO_BGM_ENABLED_KEY = 'kyushu:audio:bgm-enabled';
export const AUDIO_SFX_ENABLED_KEY = 'kyushu:audio:sfx-enabled';
export const AUDIO_BGM_VOLUME_KEY = 'kyushu:audio:bgm-volume';
export const AUDIO_SFX_VOLUME_KEY = 'kyushu:audio:sfx-volume';
export type AudioScene = 'silent' | 'title' | 'strategy' | 'battle' | 'duel' | 'victory' | 'defeat';
export type AudioSnapshot = { muted: boolean; bgmEnabled: boolean; sfxEnabled: boolean; bgmVolume: number; sfxVolume: number; scene: AudioScene; unlocked: boolean };

const pentatonic = [261.626, 293.665, 329.628, 391.995, 440] as const;
const cueNames = ['uiClick', 'commandCommit', 'illegalBuzz', 'battleEncounter', 'attackStrike', 'battleClash', 'tacticCast', 'duelHorn', 'monthOpen', 'victoryFanfare', 'defeatChord', 'uiCancel', 'citySelect', 'harvestChime', 'recruitFanfare', 'marchDrum', 'bowVolley', 'gateRam', 'gateBreak', 'fireIgnite', 'waterSurge', 'windGust', 'tacticHit', 'tacticMiss', 'healChime', 'turnHandoff'] as const;
export type SoundCue = typeof cueNames[number];
const cueNotes: Record<SoundCue, readonly number[]> = {
  uiClick: [2], commandCommit: [0, 2], illegalBuzz: [1, 0], battleEncounter: [0, 0, 3],
  attackStrike: [4, 0], battleClash: [4, 1, 3], tacticCast: [1, 4, 3, 4], duelHorn: [0, 3, 4],
  monthOpen: [0, 1, 2, 3], victoryFanfare: [0, 2, 3, 4, 4], defeatChord: [4, 3, 2, 0],
  uiCancel: [1, 0], citySelect: [2, 4], harvestChime: [0, 2, 4], recruitFanfare: [0, 3, 4],
  marchDrum: [0, 0, 2], bowVolley: [4, 2, 0], gateRam: [0, 0], gateBreak: [0, 3],
  fireIgnite: [4, 3, 4], waterSurge: [0, 1, 2], windGust: [2, 3, 4], tacticHit: [1, 3, 4],
  tacticMiss: [4, 1, 0], healChime: [0, 2, 4], turnHandoff: [3, 2, 0],
};

const defaults = { muted: false, bgmEnabled: true, sfxEnabled: true, bgmVolume: .45, sfxVolume: .75 } as const;
const scenes: readonly AudioScene[] = ['silent', 'title', 'strategy', 'battle', 'duel', 'victory', 'defeat'];
const read = (storage: StorageAdapter | undefined, key: string) => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
const write = (storage: StorageAdapter | undefined, key: string, value: string) => { try { storage?.setItem(key, value); } catch { /* Storage can be unavailable in private browsing. */ } };
const readBool = (storage: StorageAdapter | undefined, key: string, fallback: boolean) => {
  const value = read(storage, key);
  return value === 'true' ? true : value === 'false' ? false : fallback;
};
const readVolume = (storage: StorageAdapter | undefined, key: string, fallback: number) => {
  const stored = read(storage, key);
  if (stored === null) return fallback;
  const value = Number(stored);
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
};
const clampVolume = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

type Track = { gain: GainNode; scene: AudioScene; beat: number; step: number; nextAt: number };
const motifFor = (scene: AudioScene) => scene === 'battle' || scene === 'duel'
  ? [0, 2, 4, 2, 1, 3, 4, 3, 0, 2, 1, 4, 3, 2, 0, 4]
  : [0, 2, 4, 2, 1, 3, 2, 0, 4, 2, 1, 3, 4, 2, 0, 1];

export function createSoundEngine(storage?: StorageAdapter) {
  let muted = readBool(storage, AUDIO_MUTE_KEY, defaults.muted);
  let bgmEnabled = readBool(storage, AUDIO_BGM_ENABLED_KEY, defaults.bgmEnabled);
  let sfxEnabled = readBool(storage, AUDIO_SFX_ENABLED_KEY, defaults.sfxEnabled);
  let bgmVolume = readVolume(storage, AUDIO_BGM_VOLUME_KEY, defaults.bgmVolume);
  let sfxVolume = readVolume(storage, AUDIO_SFX_VOLUME_KEY, defaults.sfxVolume);
  let scene: AudioScene = 'silent';
  let unlocked = false;
  let paused = false;
  let disposed = false;
  let ctx: AudioContext | undefined;
  let bgmBus: GainNode | undefined;
  let sfxBus: GainNode | undefined;
  let masterGain: GainNode | undefined;
  let noise: AudioBuffer | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  let track: Track | undefined;
  let lastCue = new Map<SoundCue, number>();
  let activeVoices = 0;
  let duckUntil = 0;
  const later = (action: () => void, delay: number) => {
    const handle = setTimeout(() => { timeouts.delete(handle); if (!disposed) action(); }, delay);
    timeouts.add(handle); return handle;
  };

  const ensureContext = () => {
    if (disposed || typeof globalThis.AudioContext !== 'function') return undefined;
    try {
      if (!ctx) {
        ctx = new AudioContext();
        bgmBus = ctx.createGain(); sfxBus = ctx.createGain(); masterGain = ctx.createGain();
        bgmBus.connect(masterGain); sfxBus.connect(masterGain);
        const compressor = typeof ctx.createDynamicsCompressor === 'function' ? ctx.createDynamicsCompressor() : undefined;
        if (compressor) { masterGain.connect(compressor); compressor.connect(ctx.destination); }
        else masterGain.connect(ctx.destination);
        const length = Math.max(1, Math.floor(ctx.sampleRate * .22));
        noise = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let index = 0; index < data.length; index++) data[index] = Math.sin(index * 12.9898) * .55 + Math.sin(index * 78.233) * .45;
        updateBuses();
      }
      return ctx;
    } catch { return undefined; }
  };
  const updateBuses = () => {
    if (!ctx || !bgmBus || !sfxBus || !masterGain) return;
    const now = ctx.currentTime;
    masterGain.gain.setTargetAtTime(muted ? 0 : 1, now, .025);
    bgmBus.gain.setTargetAtTime(!muted && bgmEnabled && !paused ? bgmVolume : 0, now, .04);
    sfxBus.gain.setTargetAtTime(!muted && sfxEnabled && !paused ? sfxVolume : 0, now, .025);
  };
  const persist = (key: string, value: string) => write(storage, key, value);
  const setGain = (param: AudioParam, value: number, now: number, duration = .52) => {
    param.cancelScheduledValues(now); param.setValueAtTime(param.value, now); param.linearRampToValueAtTime(value, now + duration);
  };
  const tone = (frequency: number, start: number, duration: number, destination: AudioNode, volume: number, wave: OscillatorType = 'triangle', harmonic = false) => {
    if (!ctx) return;
    try {
      const oscillator = ctx.createOscillator(); const envelope = ctx.createGain();
      oscillator.type = wave; oscillator.frequency.setValueAtTime(frequency, start);
      let vibrato: OscillatorNode | undefined; let vibratoDepth: GainNode | undefined;
      if (wave === 'sine' && duration >= .6) {
        vibrato = ctx.createOscillator(); vibratoDepth = ctx.createGain(); vibrato.frequency.setValueAtTime(5.2, start); vibratoDepth.gain.setValueAtTime(frequency * .004, start);
        vibrato.connect(vibratoDepth); vibratoDepth.connect(oscillator.frequency); vibrato.start(start); vibrato.stop(start + duration);
        vibrato.onended = () => { vibrato?.disconnect(); vibratoDepth?.disconnect(); };
      }
      envelope.gain.setValueAtTime(.0001, start); envelope.gain.exponentialRampToValueAtTime(Math.max(.0002, volume), start + .018);
      envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
      oscillator.connect(envelope); envelope.connect(destination);
      if (harmonic) { const overtone = ctx.createOscillator(); const overtoneGain = ctx.createGain(); overtone.type = 'sine'; overtone.frequency.setValueAtTime(frequency * 2, start); overtoneGain.gain.setValueAtTime(.0001, start); overtoneGain.gain.exponentialRampToValueAtTime(volume * .18, start + .02); overtoneGain.gain.exponentialRampToValueAtTime(.0001, start + duration * .65); overtone.connect(overtoneGain); overtoneGain.connect(destination); overtone.start(start); overtone.stop(start + duration); overtone.onended = () => { overtone.disconnect(); overtoneGain.disconnect(); }; }
      oscillator.start(start); oscillator.stop(start + duration); oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); vibrato?.disconnect(); vibratoDepth?.disconnect(); };
    } catch { /* A partially implemented Web Audio backend stays silent. */ }
  };
  const noiseHit = (start: number, duration: number, volume: number, destination: AudioNode, cutoff: number, sweep = false) => {
    if (!ctx || !noise) return;
    try {
      const source = ctx.createBufferSource(); const filter = ctx.createBiquadFilter(); const envelope = ctx.createGain();
      source.buffer = noise; filter.type = 'lowpass'; filter.frequency.setValueAtTime(cutoff, start);
      if (sweep) filter.frequency.exponentialRampToValueAtTime(Math.max(100, cutoff * .2), start + duration);
      envelope.gain.setValueAtTime(Math.max(.0002, volume), start); envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
      source.connect(filter); filter.connect(envelope); envelope.connect(destination); source.start(start); source.stop(start + duration);
      source.onended = () => { source.disconnect(); filter.disconnect(); envelope.disconnect(); };
    } catch { /* Noise is an optional layer. */ }
  };
  const scheduleTrack = () => {
    if (!ctx || !track || !bgmBus || paused || !bgmEnabled || muted || scene === 'silent') return;
    const current = track, now = ctx.currentTime, tempo = current.scene === 'duel' ? 118 : current.scene === 'battle' ? 94 : 66;
    const beatLength = 60 / tempo;
    while (current.nextAt < now + .26) {
      const step = current.step % 32; const barStep = step % 16; const fast = current.scene === 'battle' || current.scene === 'duel';
      const note = motifFor(current.scene)[barStep]!; const root = pentatonic[note]! * (fast ? 1.3 : .78);
      if (fast) {
        if (step % 4 === 0) noiseHit(current.nextAt, .16, .15, current.gain, 180, true);
        if (step % 2 === 0) { const ping = pentatonic[(note + (step % 8 === 0 ? 2 : 0)) % 5]! * 2; tone(ping, current.nextAt, .13, current.gain, .035, 'triangle', true); }
        if (step % 2 === 0 || current.scene === 'duel') tone(root, current.nextAt, .19, current.gain, .044, 'triangle', true);
      } else {
        if (step % 4 === 0) { tone(root, current.nextAt, beatLength * 1.7, current.gain, .035, 'triangle', true); tone(pentatonic[(note + 2) % 5]! * 2, current.nextAt + beatLength * .18, beatLength * .82, current.gain, .019, 'sine'); }
        if (step % 8 === 0) tone(pentatonic[(note + 1) % 5]! * 2.45, current.nextAt + beatLength * .25, beatLength * 3.2, current.gain, .014, 'sine');
        if (step === 0 || step === 16) noiseHit(current.nextAt, .2, .08, current.gain, 115, true);
      }
      current.step++; current.nextAt += beatLength * (fast ? .5 : .5);
      if (current.step >= 64) current.step = 0;
    }
  };
  const sceneTrack = (next: AudioScene) => {
    if (!ctx || !bgmBus || next === 'silent' || next === 'victory' || next === 'defeat') { track = undefined; return; }
    const gain = ctx.createGain(); gain.gain.setValueAtTime(.0001, ctx.currentTime); gain.connect(bgmBus); setGain(gain.gain, 1, ctx.currentTime);
    track = { gain, scene: next, beat: 0, step: 0, nextAt: ctx.currentTime + .04 };
  };
  const terminalCue = (terminal: 'victory' | 'defeat') => {
    const audio = ensureContext(); const destination = bgmBus; if (!audio || !destination || !bgmEnabled || muted || paused) return;
    [0, 2, 4].forEach((index, offset) => tone(pentatonic[index]! * (terminal === 'victory' ? 1.1 : .62), audio.currentTime + offset * .14, .9, destination, .055, terminal === 'victory' ? 'triangle' : 'sine', true));
  };
  const snapshot = (): AudioSnapshot => ({ muted, bgmEnabled, sfxEnabled, bgmVolume, sfxVolume, scene, unlocked });

  return {
    get muted() { return muted; },
    getSnapshot: snapshot,
    setMuted(value: boolean) { muted = value; persist(AUDIO_MUTE_KEY, String(value)); updateBuses(); },
    setBgmEnabled(value: boolean) { bgmEnabled = value; persist(AUDIO_BGM_ENABLED_KEY, String(value)); updateBuses(); },
    setSfxEnabled(value: boolean) { sfxEnabled = value; persist(AUDIO_SFX_ENABLED_KEY, String(value)); updateBuses(); },
    setBgmVolume(value: number) { bgmVolume = clampVolume(value); persist(AUDIO_BGM_VOLUME_KEY, String(bgmVolume)); updateBuses(); },
    setSfxVolume(value: number) { sfxVolume = clampVolume(value); persist(AUDIO_SFX_VOLUME_KEY, String(sfxVolume)); updateBuses(); },
    setScene(next: AudioScene) {
      if (!scenes.includes(next) || next === scene) return;
      scene = next;
      if (!unlocked) return;
      const audio = ensureContext(); if (!audio) return;
      if (track) { const old = track; setGain(old.gain.gain, .0001, audio.currentTime); later(() => { try { old.gain.disconnect(); } catch { /* Already disconnected. */ } }, 600); track = undefined; }
      if (next === 'silent' || next === 'victory' || next === 'defeat') {
        if (timer !== undefined) clearInterval(timer); timer = undefined;
        if (next !== 'silent' && audio.state !== 'suspended') terminalCue(next);
        return;
      }
      if (audio.state === 'suspended') return;
      sceneTrack(next);
      if (timer === undefined) timer = setInterval(scheduleTrack, 120);
    },
    setPaused(value: boolean) {
      const wasPaused = paused; paused = value;
      if (!paused && unlocked) {
        if (track) track.nextAt = (ctx?.currentTime ?? 0) + .04;
        else if (scene !== 'silent' && scene !== 'victory' && scene !== 'defeat' && ctx?.state === 'running') { sceneTrack(scene); if (timer === undefined) timer = setInterval(scheduleTrack, 120); }
        else if (wasPaused && (scene === 'victory' || scene === 'defeat') && ctx?.state === 'running') terminalCue(scene);
      }
      updateBuses();
    },
    unlock() {
      if (disposed) return;
      const audio = ensureContext(); if (!audio) return;
      unlocked = true;
      if (audio.state === 'suspended') void audio.resume().then(() => { if (scene !== 'silent' && scene !== 'victory' && scene !== 'defeat' && !track) { sceneTrack(scene); if (timer === undefined) timer = setInterval(scheduleTrack, 120); } }).catch(() => {});
      else if (scene !== 'silent' && scene !== 'victory' && scene !== 'defeat' && !track) { sceneTrack(scene); if (timer === undefined) timer = setInterval(scheduleTrack, 120); }
      updateBuses();
    },
    play(cue: SoundCue) {
      if (disposed || muted || !sfxEnabled || paused || !Object.hasOwn(cueNotes, cue)) return;
      const audio = ensureContext(); const destination = sfxBus; if (!audio || !destination) return;
      const now = audio.currentTime;
      if (now - (lastCue.get(cue) ?? -Infinity) < .065 || activeVoices >= 8) return;
      lastCue.set(cue, now); activeVoices++;
      const pitches = cueNotes[cue]; const hard = ['gateBreak', 'fireIgnite', 'battleClash', 'duelHorn'].includes(cue);
      if (hard && bgmBus) { duckUntil = now + .35; bgmBus.gain.setTargetAtTime((bgmEnabled && !muted && !paused ? bgmVolume : 0) * .35, now, .025); later(() => { if (ctx && bgmBus && ctx.currentTime >= duckUntil) bgmBus.gain.setTargetAtTime(bgmEnabled && !muted && !paused ? bgmVolume : 0, ctx.currentTime, .12); }, 360); }
      const miss = cue === 'tacticMiss' || cue === 'illegalBuzz';
      pitches.forEach((note, index) => {
        const start = now + index * (miss ? .055 : .075); const freq = pentatonic[note]! * (miss ? .55 : cue === 'duelHorn' ? 1.4 : 1);
        tone(freq, start, cue === 'tacticMiss' ? .24 : .16, destination, .055, cue === 'gateBreak' || cue === 'gateRam' ? 'sawtooth' : cue === 'tacticMiss' ? 'sine' : 'triangle', true);
      });
      if (['battleClash', 'attackStrike', 'bowVolley', 'gateBreak', 'gateRam', 'fireIgnite', 'waterSurge', 'windGust'].includes(cue)) noiseHit(now, cue === 'waterSurge' || cue === 'windGust' ? .24 : .12, cue === 'gateBreak' ? .12 : .075, destination, cue === 'fireIgnite' ? 2400 : cue === 'waterSurge' ? 800 : 1200, cue === 'gateRam' || cue === 'gateBreak');
      const duration = .34 + pitches.length * .08; later(() => { activeVoices = Math.max(0, activeVoices - 1); }, duration * 1000);
    },
    dispose() {
      if (disposed) return; disposed = true;
      if (timer !== undefined) clearInterval(timer); timer = undefined; track = undefined; lastCue.clear();
      for (const handle of timeouts) clearTimeout(handle); timeouts.clear();
      try { if (ctx && ctx.state !== 'closed') void ctx.close(); } catch { /* Context shutdown is best effort. */ }
      ctx = undefined; bgmBus = undefined; sfxBus = undefined; masterGain = undefined; noise = undefined;
    },
  };
}
