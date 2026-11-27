"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

const CELL_EM = 1.08; // must match .slot-reel height in globals.css
const CELLS = 50; // five stacked 0–9 runs
const BASE = 20; // resting band: positions 20–29
const EASE = "cubic-bezier(0.16, 1.12, 0.3, 1)"; // slight overshoot, like a reel settling

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const offset = (pos: number) => `translateY(${-pos * CELL_EM}em)`;

type ReelProps = {
  digit: number;
  /** 1 rolls upward (points added), -1 downward (points deducted). */
  direction: 1 | -1;
  animate: boolean;
  duration: number;
  /** Extra full turns for low-order digits on big jumps. */
  spins: number;
};

function Reel({ digit, direction, animate, duration, spins }: ReelProps) {
  const strip = useRef<HTMLSpanElement>(null);
  const pos = useRef<number | null>(null);

  useIsoLayoutEffect(() => {
    const el = strip.current;
    if (!el) return;
    const snapTo = (p: number) => {
      el.style.transition = "none";
      el.style.transform = offset(p);
      pos.current = p;
    };

    if (pos.current === null) {
      // First paint: a digit that appears mid-roll (9 → 10) spins in from zero.
      snapTo(BASE + (animate ? 0 : digit));
      if (!animate || digit === 0) return;
    }
    if (!animate) {
      snapTo(BASE + digit);
      return;
    }

    // Changing the transform mid-spin makes the browser retarget smoothly from
    // wherever the reel currently is on screen.
    const cur = pos.current!;
    const curDigit = ((cur % 10) + 10) % 10;
    const step = direction === 1 ? (digit - curDigit + 10) % 10 : -((curDigit - digit + 10) % 10);
    if (step === 0 && spins === 0) return;
    let next = cur + step + direction * spins * 10;
    if (next < 0 || next > CELLS - 1) next = cur + step;
    if (next < 0 || next > CELLS - 1) {
      snapTo(BASE + digit);
      return;
    }
    void el.offsetHeight; // commit the current transform before changing it
    el.style.transition = `transform ${duration}ms ${EASE}`;
    el.style.transform = offset(next);
    pos.current = next;
  }, [digit, direction, animate, duration, spins]);

  return (
    <span className="slot-reel" aria-hidden>
      <span
        ref={strip}
        className="slot-strip"
        onTransitionEnd={() => {
          // Back to the resting band, invisibly, so there is always room to roll.
          const el = strip.current;
          if (!el || pos.current === null) return;
          const rest = BASE + (((pos.current % 10) + 10) % 10);
          el.style.transition = "none";
          el.style.transform = offset(rest);
          pos.current = rest;
        }}
      >
        {Array.from({ length: CELLS }, (_, i) => (
          <span key={i}>{i % 10}</span>
        ))}
      </span>
    </span>
  );
}

/**
 * A number whose digits roll like slot-machine reels when it changes: upward
 * for an increase, downward for a decrease. With `animate` false it switches
 * instantly (first load, catch-up after a reconnect, reduced motion).
 */
export function SlotNumber({
  value,
  animate,
  className = "",
  style,
}: {
  value: number;
  animate: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  // Remember which way, and how far, the last change went (adjusting state
  // during render is the supported way to derive from a previous prop).
  const [track, setTrack] = useState<{ value: number; direction: 1 | -1; delta: number }>({ value, direction: 1, delta: 0 });
  if (track.value !== value) {
    // Reels show the digits of |value|, so they follow the magnitude: −3 → −5 rolls up.
    setTrack({ value, direction: Math.abs(value) >= Math.abs(track.value) ? 1 : -1, delta: Math.abs(value - track.value) });
  }
  const { direction, delta } = track;

  const digits = String(Math.abs(value)).split("").map(Number);
  // Bigger jumps spin longer, capped so the display never lags the operator.
  const base = Math.min(1000, 420 + Math.log10(delta + 1) * 220);

  return (
    <span className={`slot ${className}`} style={style} role="img" aria-label={String(value)} data-value={value}>
      {value < 0 && <span aria-hidden className="slot-minus" />}
      {digits.map((d, i) => {
        const place = digits.length - 1 - i; // 0 = units
        return (
          <Reel
            key={place}
            digit={d}
            direction={direction}
            animate={animate}
            // Reels stop left to right, like a slot machine.
            duration={Math.round(base + i * 70)}
            spins={animate && place === 0 && delta >= 10 ? 1 : 0}
          />
        );
      })}
    </span>
  );
}
