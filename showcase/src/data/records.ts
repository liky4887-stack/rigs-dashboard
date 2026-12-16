/*
 * Per-part records. EVERYTHING in `PLACEHOLDER_RECORDS` is demo content so
 * the screens render their final shape before the wiring lands.
 *
 * THE SEAM: screens never read `PLACEHOLDER_RECORDS` directly; they call
 * `getPartRecord(rigId, partId)`. When the wiring lands, this function reads
 * from the live system records (the rigs dashboard's Supabase: equipment
 * with its books & manuals, spare parts in stock and preventive
 * maintenance), and the demo badge in the UI comes off. Nothing else in the
 * app changes.
 */

export interface ManualEntry { titleAr: string; titleEn: string; kind: "service" | "parts" | "operation" }
export interface SpareEntry { nameAr: string; nameEn: string; qty: number }
export interface PmEntry { taskAr: string; taskEn: string; intervalAr: string; intervalEn: string; nextDueAr: string; nextDueEn: string }

export interface PartRecord {
  summaryAr: string;
  summaryEn: string;
  manuals: ManualEntry[];
  spares: SpareEntry[];
  pm: PmEntry[];
}

const GENERIC: Omit<PartRecord, "summaryAr" | "summaryEn"> = {
  manuals: [
    { titleAr: "دليل الصيانة", titleEn: "Service manual", kind: "service" },
    { titleAr: "كتالوج قطع الغيار", titleEn: "Parts catalogue", kind: "parts" },
    { titleAr: "دليل التشغيل", titleEn: "Operation manual", kind: "operation" },
  ],
  spares: [
    { nameAr: "طقم حشوات", nameEn: "Gasket set", qty: 4 },
    { nameAr: "فلتر هيدروليك", nameEn: "Hydraulic filter", qty: 12 },
    { nameAr: "بلي (محمل)", nameEn: "Bearing", qty: 6 },
  ],
  pm: [
    { taskAr: "فحص وتشحيم عام", taskEn: "General inspection & greasing", intervalAr: "أسبوعي", intervalEn: "Weekly", nextDueAr: "يُربط بالسجل", nextDueEn: "From records" },
    { taskAr: "فحص أحمال وشدات", taskEn: "Load & torque check", intervalAr: "شهري", intervalEn: "Monthly", nextDueAr: "يُربط بالسجل", nextDueEn: "From records" },
    { taskAr: "صيانة شاملة", taskEn: "Full overhaul service", intervalAr: "كل ٦ أشهر", intervalEn: "6-monthly", nextDueAr: "يُربط بالسجل", nextDueEn: "From records" },
  ],
};

const SUMMARIES: Record<string, [string, string]> = {
  substructure: ["الهيكل الحامل لطابق الحفر والبرج، يوزع أحمال الحفر على الأرض.", "Load-bearing base under the drill floor and derrick, spreading drilling loads to the ground."],
  "mud-tanks": ["خزانات تخزين ومعالجة طين الحفر مع المحرّضات.", "Drilling-mud storage and treatment tanks with agitators."],
  "mud-pumps": ["مضخات تدوير طين الحفر داخل البئر تحت ضغط عالٍ.", "High-pressure pumps circulating drilling mud downhole."],
  "shale-shakers": ["غربال اهتزازي يفصل قصاصات الصخر عن الطين الراجع.", "Vibrating screens separating cuttings from returning mud."],
  "drill-floor": ["منصة العمل الرئيسية حيث تتم عمليات الحفر والربط.", "Main working platform where drilling and connections happen."],
  bop: ["مجمع صمامات أمان يغلق رأس البئر عند الطوارئ.", "Safety valve stack sealing the wellhead in an emergency."],
  drawworks: ["الونش الرئيسي: يرفع ويخفض سلسلة الحفر عبر نظام البكرات.", "Main hoist: raises and lowers the drill string through the block system."],
  "pipe-deck": ["سطح تخزين الأنابيب ومنطقة ترتيب القوائم الجاهزة.", "Pipe storage deck and the setback area for racked stands."],
  "pipe-crane": ["رافعة تحريك الأنابيب بين السطح وطابق الحفر.", "Crane moving tubulars between the deck and the drill floor."],
  doghouse: ["غرفة تحكم الطاقم وممشى الوصول لطابق الحفر.", "Crew control cabin and the catwalk up to the drill floor."],
  derrick: ["البرج الشبكي الحامل لنظام الرفع كاملاً.", "Lattice mast carrying the entire hoisting system."],
  fingerboard: ["رفوف تثبيت قوائم الأنابيب أعلى البرج أثناء الرفع.", "Fingers racking pipe stands high in the derrick while tripping."],
  "pipe-handler": ["ذراع ميكانيكية تنقل الأنابيب بين اللوح والبئر.", "Mechanical arm moving stands between the fingerboard and well centre."],
  "traveling-block": ["الكتلة المتحركة والخطاف: يحملان سلسلة الحفر أثناء الرفع.", "Traveling block and hook carrying the drill string."],
  "top-drive": ["محرك علوي يدير سلسلة الحفر بدل طاولة الدوران.", "Top-mounted motor rotating the drill string in place of a rotary table."],
  "crown-block": ["كتلة البكرات الثابتة أعلى البرج، قمة نظام الرفع.", "Fixed sheave assembly at the very top of the derrick."],
};

const PLACEHOLDER_RECORDS: Record<string, PartRecord> = Object.fromEntries(
  Object.entries(SUMMARIES).map(([id, [summaryAr, summaryEn]]) => [id, { summaryAr, summaryEn, ...GENERIC }]),
);

/** Record for one part of one rig. Demo content until the system seam lands. */
export function getPartRecord(_rigId: string, partId: string): PartRecord | undefined {
  return PLACEHOLDER_RECORDS[partId];
}
