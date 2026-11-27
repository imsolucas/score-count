"use client";

/**
 * Sound effects for the big screen, generated with the Web Audio API: no audio
 * files, nothing downloaded, and nothing borrowed from an existing game.
 *
 * Browsers only allow sound after someone has clicked or pressed a key on the
 * page, so the display calls `unlockSound()` from such an event.
 */

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let noise: AudioBuffer | null = null;
/** Reel ticks still waiting to play; a newer roll cancels them. */
let pendingTicks: AudioScheduledSourceNode[] = [];

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    out = ctx.createGain();
    out.gain.value = 0.55;
    // Keeps stacked effects from clipping on loud TV speakers.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 8;
    out.connect(limiter);
    limiter.connect(ctx.destination);
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return ctx;
}

/** True once the browser lets this page make sound. */
export function soundReady(): boolean {
  return audio()?.state === "running";
}

/** Call from a click or key press. Resolves to whether sound is now allowed. */
export async function unlockSound(): Promise<boolean> {
  const c = audio();
  if (!c) return false;
  if (c.state !== "running") {
    try {
      await c.resume();
    } catch {
      /* still blocked */
    }
  }
  return c.state === "running";
}

/** Calls `cb` whenever sound becomes allowed or blocked. Returns an unsubscribe function. */
export function onSoundState(cb: (ready: boolean) => void): () => void {
  const c = audio();
  if (!c) return () => {};
  const handler = () => cb(c.state === "running");
  c.addEventListener("statechange", handler);
  return () => c.removeEventListener("statechange", handler);
}

type ToneOptions = {
  freq: number;
  at: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
  slideTo?: number;
  vibrato?: number;
  lowpass?: number;
};

function tone({ freq, at, dur, type = "triangle", gain = 0.25, slideTo, vibrato, lowpass }: ToneOptions): OscillatorNode {
  const c = ctx!;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
  if (vibrato) {
    const lfo = c.createOscillator();
    const depth = c.createGain();
    lfo.frequency.value = 6;
    depth.gain.value = vibrato;
    lfo.connect(depth);
    depth.connect(o.frequency);
    lfo.start(at);
    lfo.stop(at + dur + 0.05);
  }
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.012, dur / 4));
  g.gain.setValueAtTime(gain, at + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  let node: AudioNode = o;
  if (lowpass) {
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = lowpass;
    o.connect(f);
    node = f;
  }
  node.connect(g);
  g.connect(out!);
  o.start(at);
  o.stop(at + dur + 0.05);
  return o;
}

/** A short mechanical click, like a reel stop passing. */
function tick(at: number, gain = 0.35): AudioBufferSourceNode {
  const c = ctx!;
  const src = c.createBufferSource();
  src.buffer = noise;
  const band = c.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 3200;
  band.Q.value = 3;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.025);
  src.connect(band);
  band.connect(g);
  g.connect(out!);
  src.start(at, Math.random() * 0.2, 0.03);
  return src;
}

function cancelTicks(now: number) {
  for (const n of pendingTicks) {
    try {
      n.stop(now);
    } catch {
      /* already finished */
    }
  }
  pendingTicks = [];
}

/** How long the slot-machine roll takes for a change of this size (mirrors SlotNumber). */
export function rollMs(delta: number, digits: number): number {
  const base = Math.min(1000, 420 + Math.log10(Math.abs(delta) + 1) * 220);
  return base + Math.max(0, digits - 1) * 70;
}

const C6 = 1046.5;
const E6 = 1318.5;
const G6 = 1568;
const C7 = 2093;

/** Points added: reel ticks that slow down as the score settles, then a chime. */
export function playScoreUp(delta: number, durationMs: number): void {
  const c = audio();
  if (!c || c.state !== "running") return;
  const now = c.currentTime + 0.02;
  cancelTicks(now);
  const end = now + durationMs / 1000;
  // Ticks start quick and spread out, like reels slowing down.
  for (let t = now, gap = 0.035; t < end - 0.05; t += gap, gap *= 1.09) pendingTicks.push(tick(t, 0.28));
  const ring = end + 0.02;
  tone({ freq: C6, at: ring, dur: 0.12, type: "square", gain: 0.12, lowpass: 5000 });
  tone({ freq: G6, at: ring + 0.08, dur: 0.45, type: "triangle", gain: 0.3 });
  tone({ freq: G6 * 2, at: ring + 0.08, dur: 0.3, type: "sine", gain: 0.08 });
  if (delta >= 10) {
    // A sparkle on top for a big gain.
    [C6, E6, G6, C7].forEach((f, i) => tone({ freq: f * 1.5, at: ring + 0.18 + i * 0.055, dur: 0.18, type: "sine", gain: 0.12 }));
  }
  if (delta >= 50) {
    [C7, G6 * 2, C7 * 1.5].forEach((f, i) => tone({ freq: f, at: ring + 0.45 + i * 0.07, dur: 0.25, type: "triangle", gain: 0.1 }));
  }
}

/** Points deducted: a short bonk, or a sad descending wah for a big loss. */
export function playScoreDown(delta: number): void {
  const c = audio();
  if (!c || c.state !== "running") return;
  const now = c.currentTime + 0.02;
  cancelTicks(now);
  const size = Math.abs(delta);
  if (size < 10) {
    tone({ freq: 420, at: now, dur: 0.22, type: "square", gain: 0.16, slideTo: 140, lowpass: 1400 });
    tone({ freq: 210, at: now, dur: 0.18, type: "sine", gain: 0.25, slideTo: 90 });
    return;
  }
  const notes = [392, 370, 349, 330];
  notes.forEach((f, i) => {
    const last = i === notes.length - 1;
    tone({ freq: f, at: now + i * 0.32, dur: last ? 0.9 : 0.28, type: "sawtooth", gain: 0.13, lowpass: 900, vibrato: last ? 9 : 0, slideTo: last ? f * 0.9 : undefined });
  });
}

/** A different team has taken the lead. */
export function playNewLeader(at = 0): void {
  const c = audio();
  if (!c || c.state !== "running") return;
  const start = c.currentTime + 0.02 + at / 1000;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    const last = i === 3;
    tone({ freq: f, at: start + i * 0.09, dur: last ? 0.5 : 0.12, type: "sawtooth", gain: 0.09, lowpass: 2600 });
    tone({ freq: f, at: start + i * 0.09, dur: last ? 0.5 : 0.12, type: "triangle", gain: 0.12 });
  });
}

/** The scoreboard is finished: a short fanfare. */
export function playWinner(): void {
  const c = audio();
  if (!c || c.state !== "running") return;
  const now = c.currentTime + 0.05;
  cancelTicks(now);
  // A drum roll, then a rising call and a held major chord.
  for (let t = 0; t < 0.9; t += 0.045) pendingTicks.push(tick(now + t, 0.12 + t * 0.25));
  const call = [
    [392, 0.95, 0.14],
    [392, 1.1, 0.14],
    [392, 1.25, 0.14],
    [523.25, 1.4, 0.5],
  ] as const;
  for (const [f, t, d] of call) {
    tone({ freq: f, at: now + t, dur: d, type: "sawtooth", gain: 0.1, lowpass: 2400 });
    tone({ freq: f * 2, at: now + t, dur: d, type: "triangle", gain: 0.08 });
  }
  for (const f of [523.25, 659.25, 783.99, 1046.5]) {
    tone({ freq: f, at: now + 1.95, dur: 1.4, type: "sawtooth", gain: 0.06, lowpass: 2200, vibrato: 3 });
    tone({ freq: f, at: now + 1.95, dur: 1.4, type: "triangle", gain: 0.07 });
  }
}
