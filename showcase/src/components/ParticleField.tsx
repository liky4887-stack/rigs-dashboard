/*
 * A quiet particle field for the login and picker screens, in the pattern of
 * the reference particle component: the CPU holds the form (each grain sits
 * on a spring pulled to its home), the pointer pushes grains aside, and on
 * arrival the field ASSEMBLES — grains fly in from the dark and settle,
 * which is the same arrival the rig itself makes on the rig page.
 *
 * Plain canvas, no libraries; honouring reduced motion and the owner's
 * mobile-lag rule (fewer grains, no blur effects).
 */
import { useEffect, useRef } from "react";

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function ParticleField({ density = 1 }: { density?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rand = mulberry(41);
    let width = 0;
    let height = 0;
    let raf = 0;
    let last = 0;
    let born = 0;

    type Grain = { hx: number; hy: number; x: number; y: number; vx: number; vy: number; r: number; hue: number; tw: number };
    let grains: Grain[] = [];
    const pointer = { x: -1e4, y: -1e4, on: 0 };

    const layout = () => {
      const box = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = Math.max(1, Math.floor(box.width));
      height = Math.max(1, Math.floor(box.height));
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const mobile = width < 768;
      const target = Math.round(((width * height) / (mobile ? 26000 : 16000)) * density);
      grains = Array.from({ length: target }, () => {
        const hx = rand() * width;
        const hy = rand() * height;
        return {
          hx,
          hy,
          // Born scattered wide of home: the field assembles on arrival.
          x: hx + (rand() - 0.5) * width * 0.9,
          y: hy + (rand() - 0.5) * height * 0.9,
          vx: 0,
          vy: 0,
          r: 0.6 + rand() * 1.4,
          hue: rand(),
          tw: rand() * Math.PI * 2,
        };
      });
      born = performance.now();
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      /* An eighth of the gap per sixtieth of a second, whatever the refresh
         rate — the reference component's frame-rate-independent follow. */
      const dt = last ? Math.min(64, now - last) : 16.7;
      last = now;
      const follow = 1 - Math.pow(1 - 0.045, dt / 16.7);
      const t = now / 1000;

      ctx.clearRect(0, 0, width, height);
      for (const g of grains) {
        if (!calm) {
          // Spring home.
          g.vx += (g.hx - g.x) * follow;
          g.vy += (g.hy - g.y) * follow;
          // The pointer pushes grains aside, falling off with distance.
          if (pointer.on) {
            const dx = g.x - pointer.x;
            const dy = g.y - pointer.y;
            const push = Math.exp(-(dx * dx + dy * dy) / (130 * 130)) * 3.2;
            g.vx += dx * push * 0.02;
            g.vy += dy * push * 0.02;
          }
          g.vx *= 0.86;
          g.vy *= 0.86;
          g.x += g.vx;
          g.y += g.vy;
        } else {
          g.x = g.hx;
          g.y = g.hy;
        }
        const age = Math.min(1, (now - born) / 2400);
        const twinkle = 0.55 + 0.45 * Math.sin(t * 0.8 + g.tw);
        const a = age * twinkle * (g.hue > 0.86 ? 0.75 : 0.4);
        ctx.beginPath();
        ctx.fillStyle = g.hue > 0.86 ? `rgba(227, 168, 87, ${a})` : `rgba(174, 200, 224, ${a})`;
        ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const onMove = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointer.x = e.clientX - box.left;
      pointer.y = e.clientY - box.top;
      pointer.on = 1;
    };
    const onLeave = () => {
      pointer.on = 0;
    };

    layout();
    raf = requestAnimationFrame(frame);
    const ro = new ResizeObserver(layout);
    ro.observe(canvas);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
    };
  }, [density]);

  return <canvas ref={ref} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} aria-hidden="true" />;
}
