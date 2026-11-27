"use client";

import { useEffect, useRef } from "react";

/** A short, restrained confetti burst drawn on a canvas. Runs once, then stops. */
export function Confetti({ colors, durationMs = 6500 }: { colors: string[]; durationMs?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const palette = colors.join(",");

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = (canvas.width = canvas.clientWidth * dpr);
    const h = (canvas.height = canvas.clientHeight * dpr);
    const cols = palette.split(",");
    const pieces = Array.from({ length: 170 }, (_, i) => {
      const fromLeft = i % 2 === 0;
      const angle = (fromLeft ? -Math.PI / 3 : (-2 * Math.PI) / 3) + (Math.random() - 0.5) * 0.9;
      const speed = h * (0.012 + Math.random() * 0.016);
      return {
        x: fromLeft ? w * 0.08 : w * 0.92,
        y: h * 0.72,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: h * (0.006 + Math.random() * 0.008),
        rot: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 0.3,
        color: cols[i % cols.length],
        delay: Math.random() * 500,
      };
    });
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const t = now - start;
      ctx.clearRect(0, 0, w, h);
      if (t > durationMs) return;
      ctx.globalAlpha = Math.min(1, (durationMs - t) / 1200);
      for (const p of pieces) {
        if (t < p.delay) continue;
        p.vy += h * 0.00022;
        p.vx *= 0.992;
        p.vy *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.spin;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size, -p.size / 2.5, p.size * 2, p.size / 1.25);
        ctx.restore();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [palette, durationMs]);

  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}
