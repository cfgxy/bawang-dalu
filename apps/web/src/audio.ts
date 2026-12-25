import type { StorageAdapter } from './controller.js';

export const AUDIO_MUTE_KEY = 'kyushu:audio:muted';
// Five pitches, ordered in C-major pentatonic; octave shifts preserve the motif.
const pitches = [261.626, 293.665, 329.628, 391.995, 440] as const;
const cues = {
  uiClick:         { wave: 'sine',     notes: [2],             beat: .045, octave: 2 },
  commandCommit:   { wave: 'triangle', notes: [0, 2],          beat: .075, octave: 2 },
  illegalBuzz:     { wave: 'triangle', notes: [1, 0],          beat: .09,  octave: .5 },
  battleEncounter: { wave: 'triangle', notes: [0, 0, 3],       beat: .15,  octave: .5 },
  attackStrike:    { wave: 'triangle', notes: [4, 0],          beat: .055, octave: 1 },
  battleClash:     { wave: 'triangle', notes: [4, 1, 3],       beat: .045, octave: 1.5 },
  tacticCast:      { wave: 'sine',     notes: [1, 4, 3, 4],    beat: .09,  octave: 2 },
  duelHorn:        { wave: 'triangle', notes: [0, 3, 4],       beat: .17,  octave: 1 },
  monthOpen:       { wave: 'sine',     notes: [0, 1, 2, 3],    beat: .11,  octave: 1 },
  victoryFanfare:  { wave: 'triangle', notes: [0, 2, 3, 4, 4], beat: .17,  octave: 1 },
  defeatChord:     { wave: 'sine',     notes: [4, 3, 2, 0],    beat: .21,  octave: .5, chord: true },
} as const;
export type SoundCue = keyof typeof cues;

export function createSoundEngine(storage?: StorageAdapter) {
  let muted = false;
  try { muted = storage?.getItem(AUDIO_MUTE_KEY) === 'true'; } catch { /* Private browsing may deny storage. */ }
  let ctx: AudioContext | undefined;
  let master: GainNode | undefined;
  return {
    get muted() { return muted; },
    setMuted(value: boolean) {
      muted = value;
      if (master) master.gain.value = muted ? 0 : 1;
      try { storage?.setItem(AUDIO_MUTE_KEY, String(value)); } catch { /* Keep the in-memory preference. */ }
    },
    play(cue: SoundCue) {
      if (muted || typeof globalThis.AudioContext !== 'function') return;
      try {
        if (!ctx) {
          ctx = new AudioContext();
          master = ctx.createGain();
          master.connect(ctx.destination);
        }
        if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
        const audio = ctx;
        const motif = cues[cue];
        const time = audio.currentTime;
        motif.notes.forEach((note, index) => {
          const start = time + (('chord' in motif) ? index * .018 : index * motif.beat);
          const end = start + motif.beat * (('chord' in motif) ? 3 : 1.25);
          const tone = audio.createOscillator(); const envelope = audio.createGain();
          tone.type = motif.wave;
          tone.frequency.value = pitches[note] * motif.octave;
          envelope.gain.setValueAtTime(.0001, start);
          envelope.gain.exponentialRampToValueAtTime(.058, start + .012);
          envelope.gain.exponentialRampToValueAtTime(.0001, end);
          tone.connect(envelope); envelope.connect(master!);
          tone.onended = () => { tone.disconnect(); envelope.disconnect(); };
          tone.start(start); tone.stop(end);
        });
      } catch { /* Missing, blocked or incomplete Web Audio is intentionally silent. */ }
    },
  };
}
