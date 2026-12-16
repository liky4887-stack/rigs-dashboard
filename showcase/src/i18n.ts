/*
 * Arabic-first, proper Arabic (never Arabized English), full Arabic or full
 * English — the owner's standing language rule. The toggle switches the
 * whole UI and the document direction.
 */
import { createContext, useContext } from "react";

export type Lang = "ar" | "en";

const STR = {
  ar: {
    appName: "فياض برقن — الحفارات",
    company: "فياض برقن للخدمات النفطية",
    loginTitle: "دخول",
    loginSub: "لوحة الحفارات",
    password: "كلمة السر",
    enter: "دخول",
    wrongCode: "كلمة السر غير صحيحة",
    show: "إظهار",
    hide: "إخفاء",
    demo: "نسخة تجريبية",
    rigsTitle: "الحفارات",
    rigsSub: "اختر حفارة لعرضها",
    signOut: "خروج",
    back: "رجوع",
    statusActive: "عاملة",
    statusMaintenance: "قيد الصيانة",
    statusStandby: "احتياط",
    scrollHint: "مرّر لبناء الحفارة",
    scrollHintSub: "الحفارة تُبنى معك قطعة قطعة، من الأسفل إلى الأعلى",
    assembled: "اكتمل البناء",
    tapPart: "المس أي جزء مضيء لعرض سجله",
    recordsTitle: "سجلات الأجزاء",
    recordsSub: "كل جزء وسجلاته: الكتب، قطع الغيار، والصيانة الوقائية",
    manuals: "الكتب والأدلة",
    spares: "قطع الغيار بالمخزون",
    pm: "الصيانة الوقائية",
    nextDue: "الاستحقاق القادم",
    qty: "الكمية",
    close: "إغلاق",
    demoData: "بيانات تجريبية — تُستبدل بسجلات النظام",
    langToggle: "English",
    filmUnavailable: "الفيديو غير مرفق بهذه النسخة",
    soundOn: "تشغيل صوت الفيديو",
    soundOff: "كتم صوت الفيديو",
    soundLoading: "جارٍ تحميل الصوت",
    soundRetry: "أعد محاولة تشغيل الصوت",
    part: "جزء",
  },
  en: {
    appName: "Faiad Bergin — Rigs",
    company: "Faiad Bergin Oil Services",
    loginTitle: "Sign in",
    loginSub: "Rigs dashboard",
    password: "Password",
    enter: "Enter",
    wrongCode: "Wrong password",
    show: "Show",
    hide: "Hide",
    demo: "Demo build",
    rigsTitle: "Rigs",
    rigsSub: "Pick a rig to open it",
    signOut: "Sign out",
    back: "Back",
    statusActive: "Active",
    statusMaintenance: "Maintenance",
    statusStandby: "Standby",
    scrollHint: "Scroll to build the rig",
    scrollHintSub: "The rig assembles with you, piece by piece, bottom to top",
    assembled: "Assembly complete",
    tapPart: "Touch a lit part to open its record",
    recordsTitle: "Part records",
    recordsSub: "Every part with its books, spare parts and preventive maintenance",
    manuals: "Books & manuals",
    spares: "Spare parts in stock",
    pm: "Preventive maintenance",
    nextDue: "Next due",
    qty: "Qty",
    close: "Close",
    demoData: "Demo data — replaced by system records",
    langToggle: "العربية",
    filmUnavailable: "This preview does not include the film",
    soundOn: "Enable film sound",
    soundOff: "Mute film sound",
    soundLoading: "Loading sound",
    soundRetry: "Retry film sound",
    part: "part",
  },
} as const;

export type StringKey = keyof (typeof STR)["ar"];

export const LangContext = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({
  lang: "ar",
  setLang: () => {},
});

export function useT(): (k: StringKey) => string {
  const { lang } = useContext(LangContext);
  return (k) => STR[lang][k];
}

export function useLang() {
  return useContext(LangContext);
}
