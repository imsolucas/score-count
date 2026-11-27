import type { ReactNode } from "react";

/**
 * Drawn parts of the comic theme. Everything here is plain SVG or CSS: there
 * are no image assets, and nothing borrows from a real franchise.
 */

const INK = "#15131f";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const x = parseInt(hex.slice(i, i + 2), 16) / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Text colour for a team name on that team's own colour, which can be anything
 * the organiser picked: ink on light colours, white with an ink edge on the rest.
 */
export function onTeam(hex: string): { color: string; dark: boolean } {
  return luminance(hex) > 0.42 ? { color: INK, dark: false } : { color: "#ffffff", dark: true };
}

/** Small seeded generator, so a burst always has the same shape on every screen and render. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Spiky starburst in a 250 × 200 box. */
function spikes(points: number, inner: number, seed: number, scale: number): string {
  const next = rng(seed);
  const out: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (Math.PI * i) / points - Math.PI / 2;
    const r = (i % 2 === 0 ? 100 * (0.84 + next() * 0.16) : 100 * inner * (0.9 + next() * 0.16)) * scale;
    out.push(`${(Math.cos(a) * r * 1.25).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`);
  }
  return out.join(" ");
}

/** Soft cloud puff for deductions: scallops instead of spikes. */
function puff(bumps: number, scale: number): string {
  let d = "";
  for (let i = 0; i <= bumps; i++) {
    const a = (2 * Math.PI * i) / bumps - Math.PI / 2;
    const m = a - Math.PI / bumps;
    const x = (Math.cos(a) * 78 * 1.25 * scale).toFixed(1);
    const y = (Math.sin(a) * 78 * scale).toFixed(1);
    const cx = (Math.cos(m) * 112 * 1.25 * scale).toFixed(1);
    const cy = (Math.sin(m) * 112 * scale).toFixed(1);
    d += i === 0 ? `M${x} ${y}` : `Q${cx} ${cy} ${x} ${y}`;
  }
  return `${d}Z`;
}

export type BurstKind = "zap" | "pow" | "boom" | "oops";

const SHAPE: Record<Exclude<BurstKind, "oops">, [points: number, inner: number, seed: number]> = {
  zap: [10, 0.58, 23],
  pow: [14, 0.7, 7],
  boom: [18, 0.74, 11],
};
const FILL: Record<BurstKind, [outer: string, inner: string]> = {
  zap: ["var(--color-paper)", "var(--color-sky-300)"],
  pow: ["var(--color-sun-400)", "var(--color-sun-600)"],
  boom: ["var(--color-hero-red)", "var(--color-sun-400)"],
  oops: ["var(--color-oops)", "var(--color-paper)"],
};

/** A comic burst. Size it with font-size and width on the wrapper; children are the lettering. */
export function Burst({ kind, className = "", children }: { kind: BurstKind; className?: string; children: ReactNode }) {
  const [outer, inner] = FILL[kind];
  return (
    <span className={`sc-burst ${className}`} data-kind={kind}>
      <svg viewBox="-125 -100 250 200" preserveAspectRatio="none" aria-hidden>
        {kind === "oops" ? (
          <>
            <path d={puff(9, 1)} transform="translate(7 8)" fill={INK} />
            <path d={puff(9, 1)} fill={outer} stroke={INK} strokeWidth={6} strokeLinejoin="round" />
            <path d={puff(9, 0.78)} fill={inner} />
          </>
        ) : (
          <>
            <polygon points={spikes(...SHAPE[kind], 1)} transform="translate(7 8)" fill={INK} />
            <polygon points={spikes(...SHAPE[kind], 1)} fill={outer} stroke={INK} strokeWidth={6} strokeLinejoin="round" />
            <polygon points={spikes(...SHAPE[kind], 0.74)} fill={inner} />
          </>
        )}
      </svg>
      <span className="sc-burst-text">{children}</span>
    </span>
  );
}

const GAIN_WORDS: Record<Exclude<BurstKind, "oops">, string[]> = {
  zap: ["Zap!", "Zing!", "Whoosh!"],
  pow: ["Pow!", "Bam!", "Wham!"],
  boom: ["Boom!", "Ka-pow!", "Kaboom!"],
};
const LOSS_WORDS = ["Oops!", "Uh-oh!", "Whoops!"];

/**
 * Which burst a score change gets. A change that helps the team (a gain, or a
 * deduction when the lowest score wins) gets an action word sized against the
 * organiser's own quick amounts in that direction, never fixed numbers: up to
 * the smallest is a ZAP, up to the largest is a POW, anything bigger is a BOOM.
 * A change that costs the team is always a soft OOPS. `pick` rotates through
 * the words so a run of changes does not repeat one.
 */
export function actionFor(
  delta: number,
  quickValues: number[],
  winRule: "highest" | "lowest",
  pick: number,
): { kind: BurstKind; word: string } {
  const helps = winRule === "lowest" ? delta < 0 : delta > 0;
  if (!helps) return { kind: "oops", word: LOSS_WORDS[pick % LOSS_WORDS.length] };
  const size = Math.abs(delta);
  const adds = quickValues
    .filter((v) => Math.sign(v) === Math.sign(delta))
    .map(Math.abs)
    .sort((a, b) => a - b);
  const kind = adds.length === 0 ? "pow" : size <= adds[0] ? "zap" : size <= adds[adds.length - 1] ? "pow" : "boom";
  return { kind, word: GAIN_WORDS[kind][pick % 3] };
}

/** The leader's crown, drawn with its own ink outline so it reads on any colour. */
export function ComicCrown({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 50" aria-hidden>
      <path d="M5 40 9 12l14 14L32 5l9 21 14-14 4 28z" fill="var(--color-sun-400)" stroke={INK} strokeWidth={4} strokeLinejoin="round" />
      <path d="M5 40h54v6H5z" fill="var(--color-sun-600)" stroke={INK} strokeWidth={4} strokeLinejoin="round" />
      <circle cx="32" cy="29" r="3.5" fill="var(--color-hero-red)" stroke={INK} strokeWidth={2} />
    </svg>
  );
}

const SKYLINE = (() => {
  const heights = [38, 70, 52, 96, 60, 44, 84, 58, 110, 66, 48, 76, 100, 54, 40, 88, 62, 72, 46, 94, 56, 80, 50, 68];
  let d = "M0 120";
  for (let i = 0, x = 0; x < 1280; i++) {
    const w = 34 + ((i * 37) % 44);
    d += `V${120 - heights[i % heights.length]}H${x + w}`;
    x += w;
  }
  return `${d}V120Z`;
})();

/** The stage background: sunburst rays, halftone dots and a city skyline. `win` is the yellow end-of-game ground. */
export function ComicGround({ win = false }: { win?: boolean }) {
  return (
    <div className={`sc-ground ${win ? "is-win" : ""}`} aria-hidden>
      <div className="sc-rays" />
      <div className="sc-halftone" />
      <svg className="sc-skyline" viewBox="0 0 1280 120" preserveAspectRatio="none">
        <path d={SKYLINE} />
      </svg>
    </div>
  );
}
