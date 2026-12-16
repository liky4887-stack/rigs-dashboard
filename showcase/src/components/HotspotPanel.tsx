/*
 * The record sheet that opens when a part is touched. Spring glass panel —
 * bottom sheet on a phone, side card on a wide screen — showing the part's
 * books & manuals, spare parts in stock and preventive maintenance, the
 * same three sections the system keeps per equipment item. All content is
 * demo data until the records seam (src/data/records.ts) is wired.
 */
import { AnimatePresence, motion } from "framer-motion";
import { PARTS } from "../data/parts.ts";
import { getPartRecord } from "../data/records.ts";
import { useLang, useT } from "../i18n.ts";

const SOFT = [0.22, 1, 0.36, 1] as const;

export function HotspotPanel({ rigId, partId, onClose }: { rigId: string; partId: string | null; onClose: () => void }) {
  const t = useT();
  const { lang } = useLang();
  const part = PARTS.find((p) => p.id === partId) ?? null;
  const record = part ? getPartRecord(rigId, part.id) : undefined;

  return (
    <AnimatePresence>
      {part && record && (
        <>
          <motion.div
            className="sheet-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
          />
          <motion.aside
            className="sheet glass"
            role="dialog"
            aria-label={lang === "ar" ? part.ar : part.en}
            initial={{ y: "108%" }}
            animate={{ y: 0 }}
            exit={{ y: "108%" }}
            transition={{ duration: 0.55, ease: SOFT }}
          >
            <div className="sheet-head">
              <div>
                <div className="sheet-count muted">{rigId} · {lang === "ar" ? part.en : part.ar}</div>
                <h3 className="sheet-title">{lang === "ar" ? part.ar : part.en}</h3>
              </div>
              <button type="button" className="chip" onClick={onClose}>{t("close")}</button>
            </div>
            <span className="badge-demo">{t("demoData")}</span>
            <p className="sheet-summary">{lang === "ar" ? record.summaryAr : record.summaryEn}</p>

            <h4 className="sheet-h">{t("manuals")}</h4>
            <ul className="sheet-list">
              {record.manuals.map((m) => (
                <li key={m.kind} className="sheet-row">
                  <span>{lang === "ar" ? m.titleAr : m.titleEn}</span>
                  <span className="muted">{lang === "ar" ? m.titleEn : m.titleAr}</span>
                </li>
              ))}
            </ul>

            <h4 className="sheet-h">{t("spares")}</h4>
            <ul className="sheet-list">
              {record.spares.map((s) => (
                <li key={s.nameEn} className="sheet-row">
                  <span>{lang === "ar" ? s.nameAr : s.nameEn}</span>
                  <span className="muted">{t("qty")}: {s.qty}</span>
                </li>
              ))}
            </ul>

            <h4 className="sheet-h">{t("pm")}</h4>
            <ul className="sheet-list">
              {record.pm.map((p) => (
                <li key={p.taskEn} className="sheet-row sheet-row-pm">
                  <span>{lang === "ar" ? p.taskAr : p.taskEn}</span>
                  <span className="muted">
                    {lang === "ar" ? p.intervalAr : p.intervalEn} · {t("nextDue")}: {lang === "ar" ? p.nextDueAr : p.nextDueEn}
                  </span>
                </li>
              ))}
            </ul>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
