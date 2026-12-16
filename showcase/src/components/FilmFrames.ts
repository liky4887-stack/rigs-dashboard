import { ASSEMBLY_AUDIO_URL, FRAME_DIRECTORY, OPENING_AUDIO_URL, OPENING_DIRECTORY, OPENING_WIDE_DIRECTORY, WIDE_DIRECTORY } from "../data/media.ts";

export interface ClipSpec {
  frames: number;
  fps: number;
  dir: string;
  wideDir: string | null;
  audio: string;
}
export const CLIPS: ClipSpec[] = [
  { frames: 192, fps: 24, dir: OPENING_DIRECTORY, wideDir: OPENING_WIDE_DIRECTORY, audio: OPENING_AUDIO_URL },
  { frames: 231, fps: 30, dir: FRAME_DIRECTORY, wideDir: WIDE_DIRECTORY, audio: ASSEMBLY_AUDIO_URL },
];
export const HAS_OPENING = __SHOWCASE_HAS_OPENING__;
export function frameAt(clip: number, time: number) {
  const c = CLIPS[clip];
  return Math.min(c.frames - 1, Math.max(0, Math.round(time * c.fps)));
}
/** Decode nearby tiles off the scroll critical path and bound resident pixels. */
export class FilmFrames {
  private resident = new Map<string, ImageBitmap>();
  private pending = new Map<string, Promise<void>>();
  private requests = new AbortController();
  private clip = 0;
  private center = 0;
  private direction = 1;
  private closed = false;

  private get wideDir() { return CLIPS[this.clip].wideDir; }
  private get tile() { return this.wide && this.wideDir ? 3 : 6; }
  private get sheets() { return Math.ceil(CLIPS[this.clip].frames / this.tile); }
  private get columns() { return this.wide && this.wideDir ? 1 : 3; }
  private get width() { return this.wide && this.wideDir ? 1200 : 360; }
  private get directory() { return (this.wide && this.wideDir ? this.wideDir : CLIPS[this.clip].dir)!; }

  constructor(private wide: boolean, private ctx: CanvasRenderingContext2D, private onReady: () => void, private onFailure: () => void) {
    this.wide = wide && !!CLIPS[0].wideDir;
    this.load(this.key(0, 0));
    this.load(this.key(1, 0));
    this.load(this.key(1, Math.ceil(CLIPS[1].frames / this.tileFor(1)) - 1)); // handoff frame stays warm
  }
  private tileFor(clip: number) { return this.wide && CLIPS[clip].wideDir ? 3 : 6; }
  private key(clip: number, id: number) { return `${clip}:${id}`; }

  private trim() {
    const pinned = new Set([
      this.key(1, Math.ceil(CLIPS[1].frames / this.tileFor(1)) - 1), // handoff frame stays warm
      this.key(1, 0), // bridge frame stays warm
      this.key(0, Math.ceil(CLIPS[0].frames / this.tileFor(0)) - 1), // bridge source stays warm
    ]);
    const cap = this.wide ? 12 : 10;
    const scored = [...this.resident.keys()].map(k => {
      const [c, id] = k.split(":").map(Number);
      const distance = c === this.clip ? Math.abs(id - this.center) : 1000;
      return [k, distance] as [string, number];
    }).sort((a, b) => a[1] - b[1]);
    let kept = 0;
    for (const [k] of scored) {
      if (pinned.has(k) || kept < cap) { kept++; continue; }
      this.resident.get(k)?.close();
      this.resident.delete(k);
    }
  }

  private load(key: string) {
    if (this.closed || this.resident.has(key) || this.pending.has(key)) return;
    const [clip, idRaw] = key.split(":"); const id = +idRaw;
    const spec = CLIPS[+clip];
    const tile = this.tileFor(+clip);
    const dir = (this.wide && spec.wideDir ? spec.wideDir : spec.dir)!;
    if (id < 0 || id >= Math.ceil(spec.frames / tile)) return;
    const url = `${dir}${String(id).padStart(2,"0")}.webp`;
    const action = fetch(url, { signal: this.requests.signal }).then(response => {
      if (!response.ok) throw new Error("Frame sheet missing");
      return response.blob();
    }).then(blob => createImageBitmap(blob)).then(bitmap => {
      if (this.closed) { bitmap.close(); return; }
      this.resident.set(key, bitmap);
      this.trim();
      this.onReady();
    }).catch(() => {
      if (!this.closed && id === 0) this.onFailure();
    }).finally(() => this.pending.delete(key));
    this.pending.set(key, action);
  }

  setClip(clip: number) {
    if (clip === this.clip) return;
    this.clip = clip;
    this.center = -1;
    this.direction = 1;
  }

  draw(frame: number) {
    const spec = CLIPS[this.clip];
    const id = Math.floor(frame / this.tile);
    if (id !== this.center) { this.direction = Math.sign(id - this.center) || 1; this.center = id; }
    this.load(this.key(this.clip, id));
    this.load(this.key(this.clip, id + this.direction));
    this.load(this.key(this.clip, id - this.direction));
    this.load(this.key(this.clip, id + 2 * this.direction));
    this.load(this.key(this.clip, id + 3 * this.direction));
    if (this.wide) this.load(this.key(this.clip, id + 4 * this.direction));
    let image = this.resident.get(this.key(this.clip, id));
    let drawn = frame;
    if (!image) {
      // Decode miss: draw the closest resident frame of this clip rather than stall.
      let bestId = -1;
      for (const k of this.resident.keys()) {
        const [c, sid] = k.split(":").map(Number);
        if (c !== this.clip) continue;
        if (bestId < 0 || Math.abs(sid - id) < Math.abs(bestId - id)) bestId = sid;
      }
      if (bestId < 0) return null;
      image = this.resident.get(this.key(this.clip, bestId))!;
      drawn = Math.min(Math.max(frame, bestId * this.tile), bestId * this.tile + this.tile - 1);
    }
    const tile = drawn % this.tile;
    const w = this.width;
    const sx = (tile % this.columns) * w, sy = Math.floor(tile / this.columns) * 640;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.drawImage(image, sx, sy, w, 640, 0, 0, w, 640);
    return drawn / spec.fps;
  }

  /** Seam crossfade: assembly frame 0 underneath, the opening's last frame fading out on top. */
  drawBridge(alpha: number) {
    const bSheet = 0, aSheet = Math.ceil(CLIPS[0].frames / this.tileFor(0)) - 1;
    this.load(this.key(1, bSheet));
    this.load(this.key(0, aSheet));
    const bImg = this.resident.get(this.key(1, bSheet));
    const aImg = this.resident.get(this.key(0, aSheet));
    if (!bImg && !aImg) return null;
    const w = this.width;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (bImg) this.ctx.drawImage(bImg, 0, 0, w, 640, 0, 0, w, 640);
    if (aImg && alpha < 1) {
      this.ctx.globalAlpha = 1 - alpha;
      const aTile = this.tileFor(0);
      const last = CLIPS[0].frames - 1;
      const sxA = (last % aTile % this.columns) * w, syA = Math.floor((last % aTile) / this.columns) * 640;
      this.ctx.drawImage(aImg, sxA, syA, w, 640, 0, 0, w, 640);
      this.ctx.globalAlpha = 1;
    }
    return 0;
  }

  close() {
    this.closed = true;
    this.requests.abort();
    this.resident.forEach(bitmap => bitmap.close());
    this.resident.clear();
  }
}
