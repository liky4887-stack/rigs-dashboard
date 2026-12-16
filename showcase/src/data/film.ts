/** Coordinates refer to the 720 × 1280 source frame, not the viewport. */
export const FILM_WIDTH = 720;
export const FILM_HEIGHT = 1280;
export const FILM_END = 7.65;
export const FINAL_HOLD = 0.985;
export const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** Give the rapid base and first equipment drops more room, without inserting dead stops. */
const KNOTS = [[0,0],[.19,1.15],[.37,2.27],[.57,3.97],[.76,5.58],[.91,6.88],[FINAL_HOLD,FILM_END],[1,FILM_END]] as const;
const RATE = KNOTS.slice(1).map(([x,y], i) => (y - KNOTS[i][1]) / (x - KNOTS[i][0]));
const SLOPE = KNOTS.map((_,i) => {
  if (i === 0) return RATE[0];
  if (i === KNOTS.length - 1 || RATE[i] === 0 || RATE[i-1] === 0) return 0;
  return 2 / (1 / RATE[i-1] + 1 / RATE[i]);
});
export function secondsAt(progress: number) {
  const p = clamp(progress);
  let i = 0;
  while (i < KNOTS.length - 2 && p > KNOTS[i+1][0]) i++;
  const [x0,y0] = KNOTS[i], [x1,y1] = KNOTS[i+1];
  const h = x1-x0, t = (p-x0)/h, t2 = t*t, t3 = t2*t;
  return (2*t3-3*t2+1)*y0+(t3-2*t2+t)*h*SLOPE[i]+(-2*t3+3*t2)*y1+(t3-t2)*h*SLOPE[i+1];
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

/** Opening walk-in clip A: 8s at 24fps, then the assembly clip B. */
export const OPENING_SECONDS = 8.0;
const OPENING_SHARE = 0.4;
export interface StagePoint { clip: 0 | 1; time: number; }
export function stageAt(progress: number, withOpening: boolean): StagePoint {
  const p = clamp(progress);
  if (!withOpening) return { clip: 1, time: secondsAt(p) };
  if (p < OPENING_SHARE) return { clip: 0, time: (p / OPENING_SHARE) * OPENING_SECONDS };
  return { clip: 1, time: Math.max(0, secondsAt((p - OPENING_SHARE) / (1 - OPENING_SHARE)) - BRIDGE_SECONDS) };
}

/** Assembly opacity for the scroll seam: 1 outside the A->B bridge window. */
export function bridgeAlphaAt(progress: number, withOpening: boolean) {
  if (!withOpening) return 1;
  const p = clamp(progress);
  if (p < OPENING_SHARE) return 1;
  return bridgeAt(secondsAt((p - OPENING_SHARE) / (1 - OPENING_SHARE)));
}

/** A->B join: the two generations render the same pad within +-4% size and +-1%
 *  center, but textures, shadow and cloud detail differ. A short crossfade from the
 *  opening's last frame into the frozen assembly first frame hides the style jump;
 *  assembly playback starts only after the fade, so its first part lands crisply. */
export const BRIDGE_SECONDS = 0.35;
/** B-content opacity across the bridge: 0 (all A) -> 1 (all B). 1 past the bridge. */
export function bridgeAt(rawTime: number) {
  if (rawTime >= BRIDGE_SECONDS) return 1;
  const t = clamp(rawTime / BRIDGE_SECONDS);
  return t * t * (3 - 2 * t);
}
