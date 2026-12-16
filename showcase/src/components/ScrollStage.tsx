import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useReducedMotion } from "framer-motion";
import { anchorAt, beatAt, BEATS, clamp, FILM_END, FILM_HEIGHT, FILM_MARKERS, FILM_WIDTH, secondsAt } from "../data/film.ts";
import { AMBIENT_URL, ASSEMBLED_STILL_URL, ASSEMBLY_POSTER_URL, ASSEMBLY_VIDEO_URL, FILM_FRAME_RATE } from "../data/media.ts";
import { FilmSound } from "./FilmSound.ts";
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
  const film = useRef<HTMLVideoElement>(null);
  const calm = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const [settled, setSettled] = useState<{ index: number; time: number } | null>(null);
  const sound = useRef<FilmSound | null>(null);
  const enabled = useRef(false);
  const [audio, setAudio] = useState<"off" | "loading" | "on" | "error">("off");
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
  const staticFrame = !__SHOWCASE_HAS_FILM__ || !!calm || failed;
  const final = staticFrame || (settled?.time ?? 0) >= FILM_END - 0.02;
  const active = !final && settled && settled.index >= 0 ? BEATS[settled.index] : null;
  const part = active && settled ? BEAT_RECORD[settled.index] : null;

  useEffect(() => {
    const root = section.current;
    const pin = stage.current;
    const video = film.current;
    if (!root || !pin || !video || staticFrame) return;
    let goal = 0, actual = 0, raf = 0, last = 0, lastInput = -Infinity;
    let ready = video.readyState >= 2, warmed = false, waking = false, disposed = false;
    let lastPresented = -1, lastPlayed = 0;
    let lastFrame = -1, lastReport = "";

    function queue() {
      if (!raf && !disposed) raf = requestAnimationFrame(tick);
    }
    function measure() {
      goal = clamp(-root!.getBoundingClientRect().top / Math.max(1, root!.offsetHeight - pin!.clientHeight));
      lastInput = performance.now();
      if (lastReport) { lastReport = ""; setSettled(null); }
      queue();
    }
    function wake() {
      if (warmed || waking || !video || video.readyState >= 2) return;
      waking = true;
      video.muted = true;
      video.play().then(() => { video.pause(); warmed = true; queue(); }).catch(() => {}).finally(() => { waking = false; });
    }
    function loaded() { ready = true; queue(); }
    function tick(now: number) {
      raf = 0;
      const dt = last ? Math.min(50, now - last) : 16.7;
      last = now;
      actual += (goal - actual) * (1 - Math.pow(0.83, dt / 16.7));
      const tracking = Math.abs(actual - goal) > 0.0004;
      if (!tracking) actual = goal;
      const time = secondsAt(actual);
      const frame = Math.floor(time * FILM_FRAME_RATE);
      const quiet = now - lastInput >= 125;
      if (quiet || document.hidden) sound.current?.silence();
      if (enabled.current && !quiet && !document.hidden && ready && !video!.seeking) {
        const presented = video!.currentTime;
        const delta = presented - lastPresented;
        if (lastPresented >= 0 && Math.abs(delta) > 0.015) {
          sound.current?.grain(presented, delta, Math.abs(delta) / Math.max(0.035, (now - lastPlayed) / 1000));
          lastPlayed = now;
        }
        lastPresented = presented;
      } else if (quiet) lastPresented = -1;
      if (ready && !video!.seeking && frame !== lastFrame) {
        lastFrame = frame;
        video!.currentTime = Math.min((frame + 0.5) / FILM_FRAME_RATE, video!.duration - 0.5 / FILM_FRAME_RATE);
      }
      if (!tracking && quiet && ready && !video!.seeking) {
        const shown = video!.currentTime;
        const index = beatAt(shown);
        const key = `${index}:${frame}`;
        if (key !== lastReport) { lastReport = key; setSettled({ index, time: shown }); }
      }
      if (tracking || !quiet) queue();
      else last = 0;
    }
    const resize = new ResizeObserver(measure);
    resize.observe(pin);
    window.addEventListener("scroll", measure, {passive:true});
    window.addEventListener("pointerup", wake, {passive:true});
    video.addEventListener("loadeddata", loaded);
    video.addEventListener("seeked", queue);
    measure();
    actual = goal;
    wake();
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      sound.current?.silence();
      resize.disconnect();
      window.removeEventListener("scroll", measure);
      window.removeEventListener("pointerup", wake);
      video.removeEventListener("loadeddata", loaded);
      video.removeEventListener("seeked", queue);
    };
  }, [staticFrame]);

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
      <div ref={stage} className="stage-pin" style={{backgroundImage:`url(${AMBIENT_URL})`}}>
        {!staticFrame && <button type="button" className="chip stage-sound" aria-pressed={audio === "on"} disabled={audio === "loading"} onClick={() => void toggleSound()}>{t(audio === "on" ? "soundOff" : audio === "loading" ? "soundLoading" : audio === "error" ? "soundRetry" : "soundOn")}</button>}
        <div className="stage-frame">
          {staticFrame ? <img className="stage-film" src={ASSEMBLED_STILL_URL} alt="" /> : (
            <video ref={film} className="stage-film" src={ASSEMBLY_VIDEO_URL} poster={ASSEMBLY_POSTER_URL} muted playsInline preload="auto" onError={() => setFailed(true)} aria-hidden="true" />
          )}
          <div className="stage-vignette" aria-hidden="true" />
          {active && settled && (
            <div className="beat-accent" key={`${settled.index}:${settled.time}`} style={position}>
              <span className="beat-ring" aria-hidden="true" />
              {MOTES.map((style, i) => <i key={i} style={style} aria-hidden="true" />)}
            </div>
          )}
          {active && part && onSelect && <button type="button" className="hotspot" style={position} aria-label={label} onClick={() => onSelect(part)}><span className="hotspot-dot" /></button>}
          {final && onSelect && FILM_MARKERS.map(({id,x,y}) => {
            const item = PARTS.find(p => p.id === id)!;
            return <button type="button" key={id} className="hotspot" style={spot(x,y)} aria-label={item[lang]} onClick={() => onSelect(id)}><span className="hotspot-dot" /></button>;
          })}
        </div>
        {!active && !final && settled?.index === -1 && <div className="stage-hint"><div className="stage-hint-title">{t("scrollHint")}</div><div className="stage-cue" aria-hidden="true"><span /><span /></div></div>}
        <div className="stage-annotation" aria-live="polite">
          {active && <div className="beat-copy" key={active.en}><small dir="ltr">{String((settled?.index ?? 0) + 1).padStart(2, "0")} / {BEATS.length}</small><strong>{label}</strong><span>{lang === "ar" ? "مشهد توضيحي" : "Illustrative assembly"}</span></div>}
          {final && <div className="beat-copy"><strong>{t("assembled")}</strong>{onSelect && <span>{t("tapPart")}</span>}</div>}
        </div>
      </div>
    </section>
  );
}
