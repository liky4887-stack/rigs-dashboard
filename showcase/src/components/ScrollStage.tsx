/*
 * The scroll-scrubbed assembly stage, built on the reference scroll
 * component's patterns:
 *
 *  - The scroll position is the playhead. A pinned (sticky) stage holds for
 *    a long section of page; progress through that section is the build.
 *  - Progress is smoothed in a rAF loop — an eighth of the gap per sixtieth
 *    of a second, whatever the refresh rate — so the rig slows into a stop
 *    instead of hitting it.
 *  - Progress -> film time goes through a monotone cubic (Fritsch-Carlson)
 *    over the TRAVEL points, the same corner-free speed curve as the
 *    reference. Seeks are quantised to frame middles and asked for only
 *    when the target frame actually changes.
 *  - The decoder is woken at once (muted play/pause; iOS ignores preload),
 *    and styles are written only when they change.
 *
 * With no video set (src/data/media.ts) the same loop assembles the
 * procedural SVG rig part by part. When the film lands it drops in without
 * touching this file.
 */
import { useEffect, useRef, useState } from "react";
import { ASSEMBLED, FILM_SECONDS, PARTS, TRAVEL } from "../data/parts.ts";
import { ASSEMBLY_POSTER_URL, ASSEMBLY_VIDEO_URL, FILM_FRAME_RATE } from "../data/media.ts";
import { RigSilhouette } from "./RigSilhouette.tsx";
import { useLang, useT } from "../i18n.ts";

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const gentle = (t: number) => t * t * (3 - 2 * t);

/* Tangents for a monotone cubic through TRAVEL, worked out once: the speed
   stays continuous and never runs backwards. */
const TANGENTS = (() => {
  const n = TRAVEL.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i += 1) d.push((TRAVEL[i + 1][1] - TRAVEL[i][1]) / (TRAVEL[i + 1][0] - TRAVEL[i][0]));
  const m = new Array<number>(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i += 1) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i += 1) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return m;
})();

/** Scroll progress -> seconds of film, along the corner-free curve. */
const filmTime = (p: number) => {
  let i = 0;
  while (i < TRAVEL.length - 2 && p > TRAVEL[i + 1][0]) i += 1;
  const [x0, y0] = TRAVEL[i];
  const [x1, y1] = TRAVEL[i + 1];
  const h = x1 - x0;
  const t = clamp((p - x0) / h);
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * y0 +
    (t3 - 2 * t2 + t) * h * TANGENTS[i] +
    (-2 * t3 + 3 * t2) * y1 +
    (t3 - t2) * h * TANGENTS[i + 1]
  );
};

/* The content frame the stand-in is drawn in and the film will be
   measured in. Hotspots live in this frame, not in stage pixels. The frame
   is the drawing's 1200x900 field with 60/90 units of margin on the left
   and top, so the crown clears the fixed top bar. */
const CONTENT_X = -60;
const CONTENT_Y = -90;
const CONTENT_W = 1320;
const CONTENT_H = 990;

export function ScrollStage({ onSelect }: { onSelect: (partId: string) => void }) {
  const t = useT();
  const { lang } = useLang();
  const section = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const film = useRef<HTMLVideoElement>(null);
  const svgRoot = useRef<SVGSVGElement>(null);
  const parts = useRef<Record<string, SVGGElement | null>>({});
  const spots = useRef<(HTMLButtonElement | null)[]>([]);
  const caption = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLDivElement>(null);
  /** The part currently arriving, mirrored to state only when it changes. */
  const [active, setActive] = useState(-1);
  const [videoReady, setVideoReady] = useState(false);
  const hasVideo = ASSEMBLY_VIDEO_URL.length > 0;

  const register = (id: string) => (el: SVGGElement | null) => {
    parts.current[id] = el;
  };

  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const v = film.current;

    /* Wake the decoder at once, not when the first frame is asked for: a
       phone does not fetch a video nobody has asked to play. A muted inline
       video may be started without a touch, so start and stop it straight
       away; where even that is refused (power saving), the first touch on
       the page does it. */
    let kicked = false;
    const wake = () => {
      if (!v || kicked) return;
      v.muted = true;
      v.defaultMuted = true;
      v.setAttribute("muted", "");
      const run = v.play();
      if (!run) return;
      run.then(() => { kicked = true; v.pause(); }).catch(() => {});
    };
    if (v) {
      wake();
      window.addEventListener("touchend", wake, { passive: true });
      window.addEventListener("pointerup", wake, { passive: true });
    }

    /* Styles are written only when they change. Most frames nothing has
       moved, and a style written is a style the browser has to look at. */
    const lastWrite = new Map<HTMLElement | SVGElement, Record<string, string>>();
    const write = (target: HTMLElement | SVGElement, property: string, value: string) => {
      let alt = lastWrite.get(target);
      if (!alt) lastWrite.set(target, (alt = {}));
      if (alt[property] === value) return;
      alt[property] = value;
      target.style.setProperty(property, value);
    };

    let raf = 0;
    let running = true;
    let erst = true;
    let lastTime = 0;
    let actual = 0;
    let shownActive = -2;
    let captionSince = 0;

    const beat = (now: number) => {
      if (!running) return;
      raf = requestAnimationFrame(beat);
      const dt = lastTime ? Math.min(64, now - lastTime) : 16.7;
      lastTime = now;
      const follow = calm ? 1 : 1 - Math.pow(1 - 0.12, dt / 16.7);

      // Geometry first, once, before anything is written.
      const r = el.getBoundingClientRect();
      const high = window.innerHeight;
      const range = Math.max(1, r.height - high);
      const goal = clamp(-r.top / range);
      if (erst) {
        actual = goal;
        erst = false;
      }
      actual += (goal - actual) * follow;
      if (Math.abs(goal - actual) < 0.0003) actual = goal;
      const p = actual;

      // The film, when one is set: seek only a changed frame, mid-frame.
      if (v && v.readyState >= 1 && !v.seeking) {
        const time = Math.min(filmTime(p), FILM_SECONDS);
        const imageTime = Math.min((Math.floor(time * FILM_FRAME_RATE) + 0.5) / FILM_FRAME_RATE, FILM_SECONDS);
        if (Math.abs(v.currentTime - imageTime) > 0.04) v.currentTime = imageTime;
      }

      // The stand-in rig: each part rises out of the dark on its window.
      for (const part of PARTS) {
        const g = parts.current[part.id];
        if (!g) continue;
        const e = gentle(clamp((p - part.window[0]) / (part.window[1] - part.window[0])));
        write(g, "opacity", e.toFixed(3));
        write(g, "transform", `translate(0px, ${((1 - e) * 46).toFixed(2)}px)`);
      }
      const lights = parts.current.__lights;
      if (lights) write(lights, "opacity", gentle(clamp((p - (ASSEMBLED - 0.06)) / 0.06)).toFixed(3));

      // The caption: the part arriving now, rising out of its mask.
      let idx = -1;
      for (let i = 0; i < PARTS.length; i += 1) if (p >= PARTS[i].window[0]) idx = i;
      if (idx !== shownActive) {
        shownActive = idx;
        captionSince = now;
        setActive(idx);
      }
      const cap = caption.current;
      if (cap) {
        const since = gentle(clamp((now - captionSince) / 700));
        const gone = idx >= 0 && p > PARTS[idx].window[1] + 0.055 && shownActive < PARTS.length - 1;
        const vis = idx < 0 || p < 0.012 || p > ASSEMBLED ? 0 : gone ? 0 : since;
        write(cap, "opacity", vis.toFixed(3));
        write(cap, "transform", `translate3d(0, ${((1 - since) * 22).toFixed(2)}px, 0)`);
      }

      // The invitation, only over the opening frame.
      const hintEl = hint.current;
      if (hintEl) write(hintEl, "opacity", (1 - gentle(clamp(p / 0.05))).toFixed(3));
      // The completion note, only on the held final frame.
      const doneEl = done.current;
      if (doneEl) write(doneEl, "opacity", gentle(clamp((p - ASSEMBLED) / 0.04)).toFixed(3));

      // Hotspots wake as their part locks in, glued to their part in the
      // content frame by the same cover-fit maths the film renders with.
      const stage = pin.current;
      if (stage) {
        const w = stage.clientWidth;
        const hgt = stage.clientHeight;
        const cover = Math.max(w / CONTENT_W, hgt / CONTENT_H);
        const ox = (w - CONTENT_W * cover) / 2;
        const oy = (hgt - CONTENT_H * cover) / 2;
        PARTS.forEach((part, i) => {
          const spot = spots.current[i];
          if (!spot) return;
          const e = gentle(clamp((p - part.window[1]) / 0.03));
          write(spot, "left", `${((part.hotspot.x - CONTENT_X) * cover + ox).toFixed(1)}px`);
          write(spot, "top", `${((part.hotspot.y - CONTENT_Y) * cover + oy).toFixed(1)}px`);
          write(spot, "opacity", e.toFixed(3));
          write(spot, "transform", `translate(-50%, -50%) scale(${(0.6 + 0.4 * e).toFixed(3)})`);
          write(spot, "pointer-events", e > 0.5 ? "auto" : "none");
          write(spot, "visibility", e < 0.02 ? "hidden" : "visible");
        });
      }
    };

    raf = requestAnimationFrame(beat);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("touchend", wake);
      window.removeEventListener("pointerup", wake);
    };
  }, []);

  return (
    <section ref={section} className="stage-section" aria-label={lang === "ar" ? "بناء الحفارة" : "Rig assembly"}>
      <div ref={pin} className="stage-pin">
        {hasVideo && (
          <video
            ref={film}
            className="stage-film"
            src={ASSEMBLY_VIDEO_URL}
            poster={ASSEMBLY_POSTER_URL || undefined}
            muted
            playsInline
            preload="auto"
            onLoadedData={() => setVideoReady(true)}
          />
        )}
        <div className="stage-standin" style={{ opacity: hasVideo && videoReady ? 0 : 1 }}>
          <RigSilhouette ref={svgRoot} register={register} />
        </div>
        <div className="stage-vignette" aria-hidden="true" />

        {PARTS.map((part, i) => (
          <button
            key={part.id}
            ref={(el) => {
              spots.current[i] = el;
            }}
            type="button"
            className="hotspot"
            style={{ visibility: "hidden" }}
            aria-label={lang === "ar" ? part.ar : part.en}
            onClick={() => onSelect(part.id)}
          >
            <span className="hotspot-pulse" />
            <span className="hotspot-dot" />
          </button>
        ))}

        <div ref={hint} className="stage-hint">
          <div className="stage-hint-title">{t("scrollHint")}</div>
          <div className="muted">{t("scrollHintSub")}</div>
          <div className="stage-cue" aria-hidden="true"><span /><span /></div>
        </div>

        <div ref={caption} className="stage-caption" style={{ opacity: 0 }}>
          {active >= 0 && active < PARTS.length && (
            <>
              <div className="stage-caption-count">
                {String(active + 1).padStart(2, "0")} / {PARTS.length}
              </div>
              <div className="stage-caption-name">{lang === "ar" ? PARTS[active].ar : PARTS[active].en}</div>
            </>
          )}
        </div>

        <div ref={done} className="stage-done" style={{ opacity: 0 }}>
          <div className="stage-done-title">{t("assembled")}</div>
          <div className="muted">{t("tapPart")}</div>
        </div>
      </div>
    </section>
  );
}
