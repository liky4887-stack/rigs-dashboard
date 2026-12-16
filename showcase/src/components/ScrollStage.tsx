import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useReducedMotion } from "framer-motion";
import { anchorAt, beatAt, BEATS, bridgeAlphaAt, clamp, FILM_END, FILM_HEIGHT, FILM_MARKERS, FILM_WIDTH, stageAt } from "../data/film.ts";
import { AMBIENT_URL, ASSEMBLED_STILL_URL, ASSEMBLY_POSTER_URL, FILM_FRAME_RATE, OPENING_POSTER_URL, OPENING_WIDE_POSTER_URL, WIDE_POSTER_URL, WIDE_STILL_URL } from "../data/media.ts";
import { CLIPS, FilmFrames, frameAt, HAS_OPENING } from "./FilmFrames.ts";
import { FilmSound } from "./FilmSound.ts";
import brandMark from "../assets/logo-icon-light.png";
import { PARTS } from "../data/parts.ts";
import { useLang, useT } from "../i18n.ts";

const spot = (x: number, y: number): CSSProperties => ({ left: `${x / FILM_WIDTH * 100}%`, top: `${y / FILM_HEIGHT * 100}%` });
const BEAT_RECORD = ["substructure", "bop", "drill-floor", "derrick", null, "traveling-block", null, "pipe-deck"] as const;
const MOTES = Array.from({length: 12}, (_, i) => ({
  "--dx": `${Math.cos(i / 12 * Math.PI * 2) * (31 + i % 3 * 8)}px`,
  "--dy": `${Math.sin(i / 12 * Math.PI * 2) * (31 + i % 3 * 8)}px`,
  animationDelay: `${i % 3 * 55}ms`,
} as CSSProperties));

export function ScrollStage({ onSelect }: { onSelect?: (partId: string) => void }) {
  const t = useT();
  const { lang } = useLang();
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const film = useRef<HTMLCanvasElement>(null);
  const calm = useReducedMotion();
  const widescreen = "(min-width: 850px) and (min-aspect-ratio: 1/1)";
  const [wide, setWide] = useState(() => __SHOWCASE_HAS_WIDE__ && matchMedia(widescreen).matches);
  useEffect(() => {
    if (!__SHOWCASE_HAS_WIDE__) return;
    const m = matchMedia(widescreen);
    const update = () => setWide(m.matches);
    m.addEventListener("change", update);
    return () => m.removeEventListener("change", update);
  }, []);
  const [failed, setFailed] = useState(false);
  const [settled, setSettled] = useState<{ index: number; time: number } | null>(null);
  const sound = useRef<FilmSound | null>(null);
  const enabled = useRef(false);
  const [audio, setAudio] = useState<"off" | "loading" | "on" | "error">("off");
  const [focus, setFocus] = useState<{x:number;y:number}|null>(null);
  const focusTimer = useRef(0);
  function focusPart(id: string, x: number, y: number) {
    if (!onSelect) return;
    window.clearTimeout(focusTimer.current);
    setFocus({x: x / FILM_WIDTH * 100, y: y / FILM_HEIGHT * 100});
    focusTimer.current = window.setTimeout(() => onSelect(id), 620);
  }
  useEffect(() => () => { sound.current?.close(); sound.current = null; enabled.current = false; }, []);
  async function toggleSound() {
    if (enabled.current) {
      enabled.current = false;
      sound.current?.silence();
      setAudio("off");
      return;
    }
    const service = sound.current ??= new FilmSound();
    setAudio("loading");
    try {
      await service.enable();
      if (sound.current === service) { enabled.current = true; setAudio("on"); }
    } catch { if (sound.current === service) setAudio("error"); }
  }
  const withOpening = HAS_OPENING && !onSelect;
  const staticFrame = !__SHOWCASE_HAS_FILM__ || !!calm || failed;
  const final = staticFrame || (settled?.time ?? 0) >= FILM_END - 0.02;
  const active = !final && settled && settled.index >= 0 ? BEATS[settled.index] : null;
  const part = active && settled ? BEAT_RECORD[settled.index] : null;

  useEffect(() => {
    const root = section.current, pin = stage.current, canvas = film.current;
    if (!root || !pin || !canvas || staticFrame) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) { setFailed(true); return; }
    let top = 0, range = 1, height = 1;
    let goal = 0, actual = 0, raf = 0, last = 0, settledTimer = 0;
    let presented = -1, presentedClip = 1, lastDraw = 0, lastInput = -Infinity, lastGoal = 0;
    let lastReport = "", visible = false, disposed = false;
    let seam = -1, intro = -1;
    const frames = new FilmFrames(wide, ctx, queue, () => setFailed(true));

    function queue() { if (!raf && !disposed) raf = requestAnimationFrame(tick); }
    function input() {
      goal = clamp((scrollY - top) / range);
      setFocus(f => f ? null : f);
      lastInput = performance.now();
      if (lastReport) { lastReport = ""; setSettled(null); }
      window.clearTimeout(settledTimer);
      settledTimer = window.setTimeout(queue, 92);
      queue();
    }
    function layout() {
      top = root!.getBoundingClientRect().top + scrollY;
      height = pin!.clientHeight;
      range = Math.max(1, root!.offsetHeight - height);
      input();
    }
    function tick(now: number) {
      raf = 0;
      const dt = last ? Math.min(50, now - last) : 16.7;
      last = now;
      // One-frame response for a flick; only sub-frame damping during a drag.
      lastGoal = goal;
      const delta = goal - actual;
      actual = Math.abs(delta) > 0.025 ? goal : actual + delta * (1 - Math.pow(0.26, dt / 16.7));
      const elapsed = now - lastInput;
      const quiet = elapsed >= 92;
      if (quiet || Math.abs(actual - goal) < 0.0008) actual = goal;
      const point = stageAt(actual, withOpening);
      frames.setClip(point.clip);
      const frame = frameAt(point.clip, point.time);
      const bridge = point.clip === 1 ? bridgeAlphaAt(actual, withOpening) : 1;
      const shown = bridge < 1 ? frames.drawBridge(bridge) : frames.draw(frame);
      if (shown !== null) {
        if (!visible) { canvas!.dataset.ready = "true"; visible = true; }
        const scrollDirection = goal - lastGoal || shown - presented;
        const direction = point.clip === presentedClip ? shown - presented : scrollDirection * CLIPS[point.clip].fps / 24;
        canvas!.dispatchEvent(new CustomEvent("rigframe", { detail: { clip: point.clip, seconds: shown } }));
        if (enabled.current && !quiet && !document.hidden && direction !== 0) {
          const speed = Math.abs(direction) / Math.max(0.022, (now - lastDraw) / 1000);
          sound.current?.grain(point.clip, shown, direction, speed);
        }
        lastDraw = now;
        presented = shown; presentedClip = point.clip;
      }
      if (quiet || document.hidden) sound.current?.silence();
      // Like rig 1, tie the handoff to raw geometry so a fast flick never exposes an unfaded edge.
      const seamAmount = Math.round(clamp((scrollY - top - range + height * 0.34) / (height * 0.48)) * 100);
      if (seamAmount !== seam) { seam = seamAmount; pin!.style.setProperty("--handoff", String(seam / 100)); }
      if (!onSelect) {
        const lift = Math.round(clamp(goal / 0.115) * 100);
        if (lift !== intro) { intro = lift; pin!.style.setProperty("--lift", String(lift / 100)); }
      }
      if (quiet && presentedClip === 1 && presented >= 0) {
        const index = beatAt(presented);
        const key = `${index}:${frame}`;
        if (key !== lastReport) { lastReport = key; setSettled({ index, time: presented }); }
      } else if (quiet && presentedClip === 0 && lastReport) { lastReport = ""; setSettled(null); }
      if (!quiet && Math.abs(actual - goal) > 0.0008) queue();
      else last = 0;
    }
    const resize = new ResizeObserver(layout);
    resize.observe(root);
    window.addEventListener("scroll", input, { passive: true });
    const conceal = () => { if (document.hidden) sound.current?.silence(); };
    document.addEventListener("visibilitychange",conceal);
    layout(); actual = goal;
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(settledTimer);
      sound.current?.silence();
      frames.close(); resize.disconnect();
      window.clearTimeout(focusTimer.current);
      window.removeEventListener("scroll", input);
      document.removeEventListener("visibilitychange",conceal);
    };
  }, [staticFrame, wide, !!onSelect]);

  if (!__SHOWCASE_HAS_FILM__) return (
    <section className="stage-section stage-static" aria-label={lang === "ar" ? "معاينة الحفارة" : "Rig preview"}>
      <div className="stage-pin stage-empty">
        <div className="beat-copy"><strong>{t("filmUnavailable")}</strong></div>
      </div>
    </section>
  );

  const position = active && settled ? spot(...anchorAt(settled.index, settled.time)) : undefined;
  const label = active ? active[lang] : "";
  return (
    <section ref={section} className={`stage-section${staticFrame ? " stage-static" : ""}`} aria-label={lang === "ar" ? "بناء الحفارة" : "Rig assembly"}>
      <div ref={stage} className={`stage-pin${wide ? " stage-wide" : ""}`} style={wide ? undefined : {backgroundImage:`url(${AMBIENT_URL})`}}>
        {!staticFrame && <button type="button" className="chip stage-sound" aria-pressed={audio === "on"} disabled={audio === "loading"} onClick={() => void toggleSound()}>{t(audio === "on" ? "soundOff" : audio === "loading" ? "soundLoading" : audio === "error" ? "soundRetry" : "soundOn")}</button>}
        <div className={`stage-frame${focus ? " stage-focus" : ""}`} style={focus ? { transformOrigin: `${focus.x}% ${focus.y}%` } : undefined}>
          {staticFrame ? <img className="stage-film" src={wide ? WIDE_STILL_URL : ASSEMBLED_STILL_URL} alt="" /> : (
            <>
              <img className="stage-film stage-first" src={wide ? (withOpening ? OPENING_WIDE_POSTER_URL : WIDE_POSTER_URL) : (withOpening ? OPENING_POSTER_URL : ASSEMBLY_POSTER_URL)} alt="" />
              <canvas key={wide ? "wide" : "portrait"} ref={film} className="stage-film rig-render" width={wide ? 1200 : 360} height={640} aria-hidden="true" />
            </>
          )}
          <div className="stage-vignette" aria-hidden="true" />
          {active && settled && (
            <div className="beat-accent" key={`${settled.index}:${settled.time}`} style={position}>
              <span className="beat-ring" aria-hidden="true" />
              {MOTES.map((style, i) => <i key={i} style={style} aria-hidden="true" />)}
            </div>
          )}
          {active && part && onSelect && <button type="button" className="hotspot" style={position} aria-label={label} onClick={() => { const [x,y] = anchorAt(settled!.index, settled!.time); focusPart(part, x, y); }}><span className="hotspot-dot" /></button>}
          {final && onSelect && FILM_MARKERS.map(({id,x,y}) => {
            const item = PARTS.find(p => p.id === id)!;
            return <button type="button" key={id} className="hotspot" style={spot(x,y)} aria-label={item[lang]} onClick={() => focusPart(id, x, y)}><span className="hotspot-dot" /></button>;
          })}
        </div>
        {onSelect && !active && !final && settled?.index === -1 && <div className="stage-hint"><div className="stage-hint-title">{t("scrollHint")}</div><div className="stage-cue" aria-hidden="true"><span /><span /></div></div>}
        {!onSelect && !staticFrame && <div className="landing-opening">
          <div className="opening-type">
            <div className="opening-kicker">{lang === "ar" ? "فياض برقن للخدمات النفطية" : "FAIAD BERGIN OIL SERVICES"}</div>
            <h1>{lang === "ar" ? <>من الأرض<br />إلى برج الحفر</> : <>From the ground<br />to the derrick</>}</h1>
            <p>{lang === "ar" ? "مرّر لترى الحفارة تتكوّن مرحلةً بعد مرحلة." : "Scroll to see the rig take shape, stage by stage."}</p>
          </div>
          <figure className="opening-preview">
            <img src={ASSEMBLED_STILL_URL} alt={lang === "ar" ? "حفارة برية مكتملة عند الغروب" : "Complete land rig at dusk"} />
            <figcaption>{lang === "ar" ? "حفارة برية" : "LAND DRILLING RIG"}</figcaption>
          </figure>
          <div className="opening-lift" aria-hidden="true">
            <div className="opening-cable" /><div className="opening-block"><span /><span /><span /></div>
            <div className="opening-sling" />
            <div className="opening-tag"><img src={brandMark} alt="" /></div>
          </div>
        </div>}
        <div className="stage-seam" aria-hidden="true"><i /></div>
        <div className="stage-annotation" aria-live="polite">
          {active && <div className="beat-copy" key={active.en}><small dir="ltr">{String((settled?.index ?? 0) + 1).padStart(2, "0")} / {BEATS.length}</small><strong>{label}</strong><span>{lang === "ar" ? "مشهد توضيحي" : "Illustrative assembly"}</span></div>}
          {final && <div className="beat-copy"><strong>{t("assembled")}</strong>{onSelect && <span>{t("tapPart")}</span>}</div>}
        </div>
      </div>
    </section>
  );
}
