import { FILM_FRAME_RATE, FRAME_DIRECTORY, WIDE_DIRECTORY } from "../data/media.ts";

export const FRAME_COUNT = 231;
const HEIGHT = 640;
export function frameAt(time: number) { return Math.min(FRAME_COUNT - 1, Math.max(0, Math.round(time * FILM_FRAME_RATE))); }

/** Decode nearby tiles off the scroll critical path and bound resident pixels. */
export class FilmFrames {
  private resident = new Map<number, ImageBitmap>();
  private pending = new Map<number, Promise<void>>();
  private requests = new AbortController();
  private center = 0;
  private direction = 1;
  private last = -1;
  private closed = false;

  private get tile(){ return this.wide ? 3 : 6; }
  private get sheets(){ return Math.ceil(FRAME_COUNT / this.tile); }
  private get columns(){ return this.wide ? 1 : 3; }
  private get width(){ return this.wide ? 1200 : 360; }

  constructor(private wide: boolean, private ctx: CanvasRenderingContext2D, private onReady: () => void, private onFailure: () => void) {
    this.load(this.sheets - 1); // Keep the handoff ready even when a visitor flicks to the end.
  }

  private trim() {
    const distance = (id: number) => id === this.sheets - 1 ? -1 : Math.abs(id - this.center);
    const order = [...this.resident.entries()].sort(([a], [b]) => distance(a) - distance(b));
    for (const [id, bitmap] of order.slice(this.wide ? 8 : 7)) { this.resident.delete(id); bitmap.close(); }
  }

  private load(id: number) {
    if (id < 0 || id >= this.sheets || this.closed || this.resident.has(id) || this.pending.has(id)) return;
    const url = `${this.wide ? WIDE_DIRECTORY : FRAME_DIRECTORY}${String(id).padStart(2,"0")}.webp`;
    const action = fetch(url, { signal: this.requests.signal }).then(response => {
      if (!response.ok) throw new Error("Frame sheet missing");
      return response.blob();
    }).then(blob => createImageBitmap(blob)).then(bitmap => {
      if (this.closed) { bitmap.close(); return; }
      this.resident.set(id, bitmap);
      this.trim();
      this.onReady();
    }).catch(() => {
      if (!this.closed && (id === this.center || id === 0)) this.onFailure();
    }).finally(() => this.pending.delete(id));
    this.pending.set(id, action);
  }

  draw(frame: number) {
    const id = Math.floor(frame / this.tile);
    if (id !== this.center) { this.direction = Math.sign(id - this.center); this.center = id; }
    this.load(id);
    this.load(id + this.direction);
    this.load(id - this.direction);
    this.load(id + 2 * this.direction);
    this.load(id + 3 * this.direction);
    if (this.wide) this.load(id + 4 * this.direction);
    const image = this.resident.get(id);
    if (!image || frame === this.last) return null;
    const tile = frame % this.tile;
    this.ctx.drawImage(image, (tile % this.columns) * this.width, Math.floor(tile / this.columns) * HEIGHT, this.width, HEIGHT, 0, 0, this.width, HEIGHT);
    this.last = frame;
    return frame / FILM_FRAME_RATE;
  }

  close() {
    this.closed = true;
    this.requests.abort();
    this.resident.forEach(bitmap => bitmap.close());
    this.resident.clear();
  }
}
