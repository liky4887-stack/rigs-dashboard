export interface RigPart {
  id: string;
  /** Arabic name (primary). */
  ar: string;
  /** English name. */
  en: string;
}

export const PARTS: readonly RigPart[] = [
  { id: "substructure",    ar: "القاعدة والهيكل السفلي",      en: "Substructure" },
  { id: "bop",             ar: "مانع الانفجار",               en: "BOP Stack" },
  { id: "drill-floor",     ar: "طابق الحفر",                  en: "Drill Floor" },
  { id: "drawworks",       ar: "ونش الحفر",       en: "Drawworks" },
  { id: "doghouse",        ar: "كوخ الطاقم والممشى",          en: "Doghouse & Catwalk" },
  { id: "pipe-deck",       ar: "سطح الأنابيب ومنطقة التخزين", en: "Pipe Deck & Setback" },
  { id: "pipe-crane",      ar: "رافعة سطح الأنابيب",          en: "Pipe Deck Crane" },
  { id: "derrick",         ar: "برج الحفر",                   en: "Derrick" },
  { id: "fingerboard",     ar: "لوح الأصابع",                 en: "Fingerboard" },
  { id: "pipe-handler",    ar: "ذراع مناولة الأنابيب",        en: "Pipe Handling Arm" },
  { id: "traveling-block", ar: "الكتلة المتحركة والخطاف",     en: "Traveling Block & Hook" },
  { id: "top-drive",       ar: "الدافعة العلوية",             en: "Top Drive" },
  { id: "crown-block",     ar: "كتلة التاج",                  en: "Crown Block" },
  { id: "mud-tanks",       ar: "خزانات الطين",                en: "Mud Tanks" },
  { id: "shale-shakers",   ar: "الهزازات الطينية",            en: "Shale Shakers" },
  { id: "mud-pumps",       ar: "مضخات الطين",                 en: "Mud Pumps" },
] as const;
