/** Coordinates refer to the 720 × 1280 source frame, not the viewport. */
export const FILM_WIDTH = 720;
export const FILM_HEIGHT = 1280;
export const FILM_END = 7.65;
export const FINAL_HOLD = 0.91;
export const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** Smooth entry into the final hold. Most of the film tracks scroll directly. */
export function secondsAt(progress: number) {
  const p = clamp(progress / FINAL_HOLD);
  if (p <= 0.8) return p * FILM_END;
  const t = (p - 0.8) / 0.2;
  return FILM_END * (0.8 + 0.2 * (t + t * t - t * t * t));
}

/** Phase labels are illustrative, not equipment identification for an RD asset. */
export const BEATS = [
  { at: 0.38, ar: "الهيكل السفلي", en: "Substructure", anchors: [[0.5, 360, 810], [1, 360, 815]] },
  { at: 0.99, ar: "رأس البئر ومانع الانفجار", en: "Wellhead and blowout preventer", anchors: [[1, 360, 960], [1.5, 360, 920], [1.76, 360, 910]] },
  { at: 1.77, ar: "طابق الحفر ومعداته", en: "Drill floor and equipment", anchors: [[1.8, 410, 700], [2, 390, 705], [2.72, 390, 770]] },
  { at: 2.73, ar: "ارتفاع برج الحفر", en: "Derrick rising", anchors: [[2.75, 365, 565], [3, 365, 390], [3.5, 365, 350], [4, 365, 350]] },
  { at: 4.05, ar: "منصة البرج", en: "Derrick platform", anchors: [[4, 365, 410], [4.5, 365, 480], [4.85, 365, 495]] },
  { at: 4.88, ar: "مجموعة الرفع والخطاف", en: "Traveling block and hook", anchors: [[5, 366, 595], [5.5, 366, 726], [6.18, 366, 752]] },
  { at: 6.2, ar: "المعدات حول الحفارة", en: "Surface equipment", anchors: [[6.2, 90, 1120], [6.5, 100, 1000], [7, 102, 932]] },
  { at: 7.06, ar: "منطقة تخزين الأنابيب", en: "Pipe storage", anchors: [[7.06, 390, 990], [7.65, 390, 986]] },
] as const;

export function beatAt(time: number) {
  return BEATS.findLastIndex((beat) => time >= beat.at);
}

export function anchorAt(index: number, time: number): [number, number] {
  const anchors = BEATS[index].anchors;
  let previous: readonly [number, number, number] = anchors[0];
  for (const next of anchors) {
    if (time <= next[0]) {
      const t = next[0] === previous[0] ? 0 : clamp((time - previous[0]) / (next[0] - previous[0]));
      return [previous[1] + (next[1] - previous[1]) * t, previous[2] + (next[2] - previous[2]) * t];
    }
    previous = next;
  }
  return [previous[1], previous[2]];
}

/** Only identifiable geometry gets an on-film record marker. Other records stay in the directory. */
export const FILM_MARKERS = [
  { id: "crown-block", x: 367, y: 195 },
  { id: "derrick", x: 345, y: 330 },
  { id: "traveling-block", x: 370, y: 618 },
  { id: "doghouse", x: 457, y: 717 },
  { id: "drawworks", x: 351, y: 718 },
  { id: "bop", x: 391, y: 810 },
  { id: "substructure", x: 302, y: 855 },
  { id: "pipe-deck", x: 396, y: 991 },
  { id: "mud-pumps", x: 107, y: 923 },
] as const;
