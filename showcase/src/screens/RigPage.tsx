/*
 * One rig: the scroll stage (build the rig, touch a part), then every part's
 * records as cards below it — the same content the sheet shows, listed for
 * direct access. Records are demo until the system seam lands.
 */
import { useState } from "react";
import { motion } from "framer-motion";
import { ScrollStage } from "../components/ScrollStage.tsx";
import { HotspotPanel } from "../components/HotspotPanel.tsx";
import { PARTS } from "../data/parts.ts";
import { getPartRecord } from "../data/records.ts";
import { rigById } from "../data/rigs.ts";
import { useLang, useT } from "../i18n.ts";

const SOFT = [0.22, 1, 0.36, 1] as const;

export function RigPage({ rigId, onBack }: { rigId: string; onBack: () => void }) {
  const t = useT();
  const { lang, setLang } = useLang();
  const rig = rigById(rigId);
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="rigpage">
      <header className="topbar glass rigpage-top">
        <div className="topbar-brand">
          <button type="button" className="chip" onClick={onBack}>‹ {t("back")}</button>
          <div>
            <div className="topbar-title">{rigId} · {rig ? (lang === "ar" ? rig.ar : rig.en) : ""}</div>
            <div className="muted topbar-sub">{t("company")}</div>
          </div>
        </div>
        <div className="topbar-side">
          <button type="button" className="chip" onClick={() => setLang(lang === "ar" ? "en" : "ar")}>{t("langToggle")}</button>
        </div>
      </header>

      <ScrollStage onSelect={setSelected} />

      <main className="records">
        <motion.h2
          className="records-title"
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.7, ease: SOFT }}
        >
          {t("recordsTitle")}
        </motion.h2>
        <p className="muted records-sub">{t("recordsSub")}</p>
        <div className="records-grid">
          {PARTS.map((part, i) => {
            const rec = getPartRecord(rigId, part.id);
            return (
              <motion.button
                key={part.id}
                type="button"
                className="record-card glass"
                onClick={() => setSelected(part.id)}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ duration: 0.6, delay: (i % 4) * 0.06, ease: SOFT }}
              >
                <div className="record-card-head">
                  <span className="record-card-num muted">{String(i + 1).padStart(2, "0")}</span>
                  <span className="record-card-name">{lang === "ar" ? part.ar : part.en}</span>
                </div>
                {rec && (
                  <div className="record-card-meta muted">
                    <span>{rec.manuals.length} · {t("manuals")}</span>
                    <span>{rec.spares.length} · {t("spares")}</span>
                    <span>{rec.pm.length} · {t("pm")}</span>
                  </div>
                )}
              </motion.button>
            );
          })}
        </div>
        <div className="records-foot">
          <span className="badge-demo">{t("demoData")}</span>
        </div>
      </main>

      <HotspotPanel rigId={rigId} partId={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
