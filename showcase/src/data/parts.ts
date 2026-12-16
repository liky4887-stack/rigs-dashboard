/*
 * The land-rig parts, in the order they assemble from the ground up.
 *
 * PLACEHOLDER GEOMETRY. `window` says over which stretch of scroll the part
 * rises and locks in, `hotspot` is where its button sits over the locked
 * frame, as a percentage of the stage. Both were laid out against the
 * procedural SVG stand-in. When the real A-to-Z assembly video lands, these
 * windows and points get re-measured against its final frame — the video is
 * a locked-off camera, so percentage coordinates stay valid once measured.
 *
 * Part list: land rig, per the owner's correction away from the offshore
 * diagram (no riser or heave-compensation equipment).
 */
export interface RigPart {
  id: string;
  /** Arabic name (primary). */
  ar: string;
  /** English name. */
  en: string;
  /** Scroll progress over which the part assembles: [start, locked]. */
  window: readonly [number, number];
  /** Hotspot centre over the locked frame, in content-frame coordinates
      (the 1200x900 frame the stand-in SVG is drawn in; re-measured against
      the film's frame when it lands). The stage converts these to pixels
      with the same cover-fit maths the film uses, so points stay glued to
      their part at any viewport shape. */
  hotspot: { x: number; y: number };
}

export const PARTS: readonly RigPart[] = [
  { id: "substructure",  ar: "القاعدة والهيكل السفلي",     en: "Substructure",            window: [0.0, 0.08],  hotspot: { x: 600, y: 742 } },
  { id: "mud-tanks",     ar: "خزانات الطين",               en: "Mud Tanks",               window: [0.05, 0.14], hotspot: { x: 887, y: 718 } },
  { id: "mud-pumps",     ar: "مضخات الطين",                en: "Mud Pumps",               window: [0.1, 0.19], hotspot: { x: 891, y: 760 } },
  { id: "shale-shakers", ar: "الهزازات الطينية",           en: "Shale Shakers",           window: [0.14, 0.23], hotspot: { x: 791, y: 752 } },
  { id: "drill-floor",   ar: "طابق الحفر",                 en: "Drill Floor",             window: [0.19, 0.29], hotspot: { x: 560, y: 668 } },
  { id: "bop",           ar: "مانع الانفجار",              en: "BOP Stack",               window: [0.24, 0.34], hotspot: { x: 600, y: 734 } },
  { id: "drawworks",     ar: "ونش الحفر (الدراوركس)",      en: "Drawworks",               window: [0.29, 0.39], hotspot: { x: 684, y: 655 } },
  { id: "pipe-deck",     ar: "سطح الأنابيب ومنطقة التخزين", en: "Pipe Deck & Setback",    window: [0.34, 0.44], hotspot: { x: 272, y: 692 } },
  { id: "pipe-crane",    ar: "رافعة سطح الأنابيب",         en: "Pipe Deck Crane",         window: [0.38, 0.48], hotspot: { x: 100, y: 700 } },
  { id: "doghouse",      ar: "كوخ الطاقم والممشى",         en: "Doghouse & Catwalk",      window: [0.43, 0.53], hotspot: { x: 994, y: 754 } },
  { id: "derrick",       ar: "برج الحفر",                  en: "Derrick",                 window: [0.48, 0.64], hotspot: { x: 558, y: 428 } },
  { id: "fingerboard",   ar: "لوح الأصابع",                en: "Fingerboard",             window: [0.58, 0.68], hotspot: { x: 649, y: 344 } },
  { id: "pipe-handler",  ar: "ذراع مناولة الأنابيب",       en: "Pipe Handling Arm",       window: [0.62, 0.72], hotspot: { x: 553, y: 487 } },
  { id: "traveling-block", ar: "الكتلة المتحركة والخطاف",  en: "Traveling Block & Hook",  window: [0.67, 0.78], hotspot: { x: 600, y: 249 } },
  { id: "top-drive",     ar: "الدافعة العلوية",            en: "Top Drive",               window: [0.73, 0.84], hotspot: { x: 600, y: 196 } },
  { id: "crown-block",   ar: "كتلة التاج",                 en: "Crown Block",             window: [0.79, 0.9],  hotspot: { x: 600, y: 112 } },
] as const;

/** Progress at which the stage rests, fully assembled. */
export const ASSEMBLED = 0.94;

/*
 * Scroll progress -> seconds of the assembly film. The points mirror the
 * agreed 8-second choreography: base, drill floor, derrick, mid-tower
 * systems, crown and lights. The scroll stage interpolates between them
 * with a monotone cubic (Fritsch-Carlson), so the build slows into each
 * hold instead of hitting it — the same filmTime map as the reference
 * scroll component.
 */
export const TRAVEL: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.14, 1.2],
  [0.34, 2.4],
  [0.64, 4.8],
  [0.84, 6.4],
  [0.94, 8.0],
  [1, 8.0],
] as const;

export const FILM_SECONDS = 8;
