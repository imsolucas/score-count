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
    // Two seconds of noise, looped, is enough for the longest whoosh.
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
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
  src.start(at, Math.random() * 1.9, 0.03);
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

/** A crash cymbal: bright noise with a long fade. */
function cymbal(at: number, gain: number) {
  const c = ctx!;
  const src = c.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const hp = c.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 5000;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 1.8);
  src.connect(hp);
  hp.connect(g);
  g.connect(out!);
  src.start(at, Math.random());
  src.stop(at + 1.9);
}

/** A crowd clapping and cheering, built from short noise bursts. */
function applause(at: number, dur: number, gain: number) {
  const c = ctx!;
  // The murmur of a crowd underneath.
  const bed = c.createBufferSource();
  bed.buffer = noise;
  bed.loop = true;
  const lp = c.createBiquadFilter();
  lp.type = "bandpass";
  lp.frequency.value = 900;
  lp.Q.value = 0.6;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain * 0.35, at + 0.3);
  g.gain.setValueAtTime(gain * 0.35, at + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  bed.connect(lp);
  lp.connect(g);
  g.connect(out!);
  bed.start(at, Math.random());
  bed.stop(at + dur + 0.05);
  // Individual claps, dense at first and thinning out.
  for (let t = 0; t < dur; ) {
    const fade = 1 - t / dur;
    const clap = c.createBufferSource();
    clap.buffer = noise;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1100 + Math.random() * 1600;
    bp.Q.value = 1.4;
    const cg = c.createGain();
    const when = at + t;
    cg.gain.setValueAtTime(gain * (0.35 + Math.random() * 0.4) * fade, when);
    cg.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);
    clap.connect(bp);
    bp.connect(cg);
    cg.connect(out!);
    clap.start(when, Math.random() * 1.9, 0.05);
    t += 0.012 + Math.random() * 0.03 + (t / dur) * 0.05;
  }
}

/** A firework: a rising whistle, a pop and falling sparkles. */
function firework(at: number, gain: number) {
  tone({ freq: 700, at, dur: 0.35, type: "sine", gain: 0.06 * gain, slideTo: 2600 });
  sweep({ at: at + 0.35, dur: 0.2, from: 4000, to: 800, filter: "lowpass", q: 0.6, gain: 0.35 * gain });
  tone({ freq: 120, at: at + 0.35, dur: 0.2, type: "sine", gain: 0.3 * gain, slideTo: 50 });
  for (let i = 0; i < 6; i++) {
    tone({ freq: 2200 + Math.random() * 2200, at: at + 0.45 + i * 0.07 + Math.random() * 0.04, dur: 0.12, type: "sine", gain: 0.05 * gain });
  }
}

/**
 * The scoreboard is finished: a drum roll, a cymbal crash and a fanfare, then
 * the crowd cheers while fireworks go off with the confetti. A draw gets the
 * same build-up with a warmer, shared chord.
 */
export function playWinner(draw = false): void {
  const c = audio();
  if (!c || c.state !== "running") return;
  const now = c.currentTime + 0.05;
  cancelTicks(now);
  // Drum roll building up.
  for (let t = 0; t < 1.15; t += 0.04) pendingTicks.push(tick(now + t, 0.1 + t * 0.3));
  tone({ freq: 70, at: now, dur: 1.15, type: "sine", gain: 0.05, slideTo: 110 });
  const hit = now + 1.2;
  cymbal(hit, 0.35);
  tone({ freq: 80, at: hit, dur: 0.5, type: "sine", gain: 0.5, slideTo: 40 });
  if (draw) {
    // Two rising calls that meet on the same chord.
    for (const [f, t] of [[392, 0], [440, 0.18], [493.88, 0.36]] as const) {
      tone({ freq: f, at: hit + t, dur: 0.16, type: "sawtooth", gain: 0.09, lowpass: 2400 });
      tone({ freq: f * 1.5, at: hit + t, dur: 0.16, type: "triangle", gain: 0.07 });
    }
    for (const f of [523.25, 659.25, 783.99, 1046.5]) {
      tone({ freq: f, at: hit + 0.6, dur: 1.6, type: "triangle", gain: 0.08, vibrato: 2 });
      tone({ freq: f / 2, at: hit + 0.6, dur: 1.6, type: "sawtooth", gain: 0.04, lowpass: 1600 });
    }
  } else {
    // Ta-ta-ta-taaa, then a held major chord.
    for (const [f, t, d] of [[392, 0, 0.14], [392, 0.16, 0.14], [392, 0.32, 0.14], [523.25, 0.48, 0.5], [659.25, 1.0, 0.16], [783.99, 1.18, 0.16]] as const) {
      tone({ freq: f, at: hit + t, dur: d, type: "sawtooth", gain: 0.1, lowpass: 2600 });
      tone({ freq: f * 2, at: hit + t, dur: d, type: "triangle", gain: 0.07 });
    }
    for (const f of [523.25, 659.25, 783.99, 1046.5]) {
      tone({ freq: f, at: hit + 1.36, dur: 1.7, type: "sawtooth", gain: 0.06, lowpass: 2200, vibrato: 3 });
      tone({ freq: f, at: hit + 1.36, dur: 1.7, type: "triangle", gain: 0.07 });
    }
    cymbal(hit + 1.36, 0.25);
  }
  // The crowd goes wild, and fireworks go off with the confetti.
  applause(hit + 0.4, 4.2, 0.5);
  for (const t of [0.9, 1.5, 2.3, 3.0]) firework(hit + t + Math.random() * 0.15, 0.8);
}

/* ------------------------------------------------------------------ */
/* Leaderboard                                                         */
/* ------------------------------------------------------------------ */

/**
 * The leaderboard reveal: each row lands with a thump that climbs in pitch
 * from last place upward, and first place gets a cymbal and a chord.
 * `delaysMs[i]` is when the row for place i + 1 lands.
 */
export function playLeaderboardReveal(delaysMs: number[]): void {
  const c = audio();
  if (!c || c.state !== "running") return;
  const now = c.currentTime + 0.03;
  cancelTicks(now);
  const n = delaysMs.length;
  const scale = [196, 220, 246.94, 261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25];
  // A short snare roll under the build-up.
  const last = Math.max(...delaysMs) / 1000;
  for (let t = 0; t < last; t += 0.05) pendingTicks.push(tick(now + t, 0.05 + (t / Math.max(last, 0.1)) * 0.12));
  delaysMs.forEach((ms, i) => {
    const at = now + ms / 1000;
    if (i === 0) {
      cymbal(at, 0.3);
      tone({ freq: 90, at, dur: 0.45, type: "sine", gain: 0.45, slideTo: 40 });
      for (const f of [523.25, 659.25, 783.99]) tone({ freq: f, at, dur: 1.1, type: "triangle", gain: 0.08, vibrato: 3 });
      tone({ freq: 1046.5, at: at + 0.08, dur: 0.9, type: "sine", gain: 0.06 });
      return;
    }
    // Lower places land lower; the climb toward first builds the tension.
    const note = scale[Math.max(0, Math.min(scale.length - 1, Math.round(((n - 1 - i) / Math.max(1, n - 1)) * (scale.length - 2))))];
    tone({ freq: 120, at, dur: 0.14, type: "sine", gain: 0.3, slideTo: 60 });
    tick(at, 0.25);
    tone({ freq: note, at, dur: 0.16, type: "square", gain: 0.05, lowpass: 2400 });
  });
}

/**
 * One team of the final result is revealed: a short drum fill, then the same
 * thump as a leaderboard row. `climb` runs from 0 (last place) to 1 (just below
 * first), so the note rises as the countdown nears the winner.
 */
export function playPlaceReveal(climb: number): void {
  const c = audio();
  if (!c || c.state !== "running") return;
  const now = c.currentTime + 0.03;
  cancelTicks(now);
  const scale = [196, 220, 246.94, 261.63, 293.66, 329.63, 349.23, 392, 440, 493.88];
  const note = scale[Math.max(0, Math.min(scale.length - 1, Math.round(climb * (scale.length - 1))))];
  for (let t = 0; t < 0.22; t += 0.045) pendingTicks.push(tick(now + t, 0.08 + t * 0.6));
  const at = now + 0.25;
  tone({ freq: 120, at, dur: 0.16, type: "sine", gain: 0.34, slideTo: 60 });
  tick(at, 0.28);
  tone({ freq: note, at, dur: 0.22, type: "square", gain: 0.06, lowpass: 2400 });
  tone({ freq: note * 2, at: at + 0.02, dur: 0.3, type: "triangle", gain: 0.07 });
}

/** A team overtakes another on the leaderboard: a quick rising whoosh and a bright ding. */
export function playOvertake(delayMs = 0): void {
  const c = audio();
  if (!c || c.state !== "running") return;
  const at = c.currentTime + 0.03 + delayMs / 1000;
  sweep({ at, dur: 0.35, from: 600, to: 4000, q: 1.5, gain: 0.25 });
  tone({ freq: 500, at, dur: 0.3, type: "triangle", gain: 0.08, slideTo: 1500 });
  tone({ freq: 1568, at: at + 0.3, dur: 0.35, type: "triangle", gain: 0.16 });
  tone({ freq: 2093, at: at + 0.38, dur: 0.3, type: "sine", gain: 0.08 });
}

/** Back from the leaderboard to the team cards: a soft swish. */
export function playBackToBoard(): void {
  const c = audio();
  if (!c || c.state !== "running") return;
  const at = c.currentTime + 0.03;
  sweep({ at, dur: 0.4, from: 3000, peak: 1200, to: 500, q: 1.2, gain: 0.2 });
}

/* ------------------------------------------------------------------ */
/* Team entrances: one sound per effect, timed to its animation        */
/* ------------------------------------------------------------------ */

type SweepOptions = {
  at: number;
  dur: number;
  /** Filter frequency at the start, peak (optional, at `peakAt` of the way) and end. */
  from: number;
  peak?: number;
  peakAt?: number;
  to: number;
  q?: number;
  gain?: number;
  filter?: BiquadFilterType;
  /** Wobble the filter, for wind. */
  swirl?: number;
};

/** Filtered noise whose pitch moves: whooshes, wind, rocket roar. */
function sweep({ at, dur, from, peak, peakAt = 0.5, to, q = 1.2, gain = 0.3, filter = "bandpass", swirl }: SweepOptions) {
  const c = ctx!;
  const src = c.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = filter;
  f.Q.value = q;
  f.frequency.setValueAtTime(from, at);
  if (peak) {
    f.frequency.exponentialRampToValueAtTime(peak, at + dur * peakAt);
    f.frequency.exponentialRampToValueAtTime(to, at + dur);
  } else {
    f.frequency.exponentialRampToValueAtTime(to, at + dur);
  }
  if (swirl) {
    const lfo = c.createOscillator();
    const depth = c.createGain();
    lfo.frequency.value = swirl;
    depth.gain.value = from * 0.6;
    lfo.connect(depth);
    depth.connect(f.frequency);
    lfo.start(at);
    lfo.stop(at + dur + 0.05);
  }
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + dur * 0.55);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f);
  f.connect(g);
  g.connect(out!);
  src.start(at, Math.random() * 1.5);
  src.stop(at + dur + 0.05);
}

/** A heavy landing: a low thump, a burst of rubble and a short rumble. */
function boom(at: number, size: number, gain: number) {
  tone({ freq: 95, at, dur: 0.35 + 0.35 * size, type: "sine", gain: 0.55 * gain, slideTo: 32 });
  tone({ freq: 190, at, dur: 0.12, type: "triangle", gain: 0.25 * gain, slideTo: 60 });
  sweep({ at, dur: 0.25 + 0.5 * size, from: 1800, to: 120, filter: "lowpass", q: 0.7, gain: 0.45 * gain });
  if (size > 0.6) sweep({ at: at + 0.05, dur: 0.9 * size, from: 220, to: 60, filter: "lowpass", q: 0.5, gain: 0.25 * gain });
}

/**
 * Plays the sound for one team's entrance, starting `delayMs` from now so it
 * lines up with that team's animation. `volume` is lowered when many teams
 * arrive together.
 */
export function playEntrance(effect: string, delayMs = 0, volume = 1): boolean {
  const c = audio();
  if (!c || c.state !== "running") return false;
  const t = c.currentTime + 0.03 + delayMs / 1000;
  const v = volume;
  switch (effect) {
    case "hero-landing": {
      // Falls with a whistle, lands hard at 0.5 s.
      tone({ freq: 1900, at: t, dur: 0.48, type: "sine", gain: 0.12 * v, slideTo: 420 });
      sweep({ at: t, dur: 0.48, from: 900, to: 2600, gain: 0.12 * v });
      boom(t + 0.495, 0.7, v);
      break;
    }
    case "fly-in": {
      // Swoops in on an arc and settles at 0.7 s.
      sweep({ at: t, dur: 0.75, from: 500, peak: 2800, peakAt: 0.7, to: 700, q: 1.6, gain: 0.32 * v });
      tone({ freq: 700, at: t + 0.1, dur: 0.6, type: "sine", gain: 0.05 * v, slideTo: 1400 });
      tone({ freq: 160, at: t + 0.71, dur: 0.18, type: "sine", gain: 0.25 * v, slideTo: 70 });
      break;
    }
    case "smash": {
      // Leaps up, hangs, then slams down at 0.88 s and shakes the board.
      sweep({ at: t, dur: 0.5, from: 300, to: 3000, filter: "highpass", q: 0.8, gain: 0.25 * v });
      tone({ freq: 180, at: t, dur: 0.5, type: "triangle", gain: 0.12 * v, slideTo: 620 });
      sweep({ at: t + 0.65, dur: 0.23, from: 3000, to: 400, gain: 0.25 * v });
      boom(t + 0.884, 1, 1.15 * v);
      break;
    }
    case "rocket": {
      // Roars up from below and pops into place at 0.6 s.
      sweep({ at: t, dur: 0.62, from: 250, to: 3500, filter: "lowpass", q: 0.9, gain: 0.4 * v });
      tone({ freq: 70, at: t, dur: 0.62, type: "sawtooth", gain: 0.12 * v, slideTo: 260, lowpass: 600 });
      for (let i = 0; i < 6; i++) tick(t + 0.03 + i * 0.07, 0.15 * v);
      tone({ freq: 900, at: t + 0.6, dur: 0.12, type: "square", gain: 0.1 * v, slideTo: 1800, lowpass: 4000 });
      sweep({ at: t + 0.6, dur: 0.35, from: 3000, to: 600, gain: 0.12 * v });
      break;
    }
    case "teleport": {
      // Shimmers in with a warble and a sparkle at 0.73 s.
      const o = tone({ freq: 300, at: t, dur: 0.72, type: "sine", gain: 0.16 * v, slideTo: 2400 });
      const trem = c.createOscillator();
      const depth = c.createGain();
      trem.frequency.value = 28;
      depth.gain.value = 120;
      trem.connect(depth);
      depth.connect(o.frequency);
      trem.start(t);
      trem.stop(t + 0.75);
      tone({ freq: 2400, at: t + 0.1, dur: 0.6, type: "triangle", gain: 0.05 * v, slideTo: 600 });
      [2093, 2637, 3136, 4186].forEach((f, i) => tone({ freq: f, at: t + 0.73 + i * 0.045, dur: 0.22, type: "sine", gain: 0.1 * v }));
      break;
    }
    case "tornado": {
      // Spins up in a swirl of wind and stops at 0.83 s.
      sweep({ at: t, dur: 0.9, from: 400, peak: 1800, peakAt: 0.85, to: 500, q: 3, gain: 0.35 * v, swirl: 7 });
      tone({ freq: 380, at: t, dur: 0.85, type: "sine", gain: 0.07 * v, slideTo: 1300, vibrato: 90 });
      tone({ freq: 220, at: t + 0.83, dur: 0.15, type: "triangle", gain: 0.15 * v, slideTo: 110 });
      break;
    }
    case "dash": {
      // Zips past and skids to a stop at 0.44 s.
      sweep({ at: t, dur: 0.32, from: 6000, to: 900, filter: "highpass", q: 0.7, gain: 0.35 * v });
      tone({ freq: 1500, at: t, dur: 0.32, type: "sine", gain: 0.08 * v, slideTo: 450 });
      tone({ freq: 1250, at: t + 0.4, dur: 0.32, type: "square", gain: 0.06 * v, slideTo: 980, vibrato: 60, lowpass: 3000 });
      sweep({ at: t + 0.4, dur: 0.3, from: 2500, to: 1200, q: 4, gain: 0.12 * v });
      break;
    }
    case "punch": {
      // Rushes at the camera and lands a punch at 0.5 s.
      sweep({ at: t, dur: 0.48, from: 200, to: 2200, filter: "lowpass", q: 1, gain: 0.3 * v });
      tone({ freq: 170, at: t + 0.495, dur: 0.22, type: "sine", gain: 0.5 * v, slideTo: 48 });
      sweep({ at: t + 0.495, dur: 0.09, from: 5000, to: 1500, filter: "highpass", q: 0.5, gain: 0.45 * v });
      tick(t + 0.495, 0.5 * v);
      break;
    }
    default:
      return false;
  }
  return true;
}
