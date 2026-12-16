/*
 * The fleet screen: all twelve rigs as glass cards over the particle field.
 * Standing data (status, type, location) is demo until wired to the system.
 */
import { motion } from "framer-motion";
import { ParticleField } from "../components/ParticleField.tsx";
import { RIGS, type RigInfo } from "../data/rigs.ts";
import logoIcon from "../assets/logo-icon-light.png";
import { useLang, useT, type StringKey } from "../i18n.ts";

const SOFT = [0.22, 1, 0.36, 1] as const;
const STATUS_KEY: Record<RigInfo["status"], StringKey> = {
  active: "statusActive",
  maintenance: "statusMaintenance",
  standby: "statusStandby",
};

export function RigPicker({ onPick, onSignOut }: { onPick: (id: string) => void; onSignOut: () => void }) {
  const t = useT();
  const { lang, setLang } = useLang();

  return (
    <div className="picker">
      <ParticleField density={0.8} />
      <header className="topbar glass">
        <div className="topbar-brand">
          <span className="login-mark small" aria-hidden="true"><img src={logoIcon} alt="" /></span>
          <div>
            <div className="topbar-title">{t("appName")}</div>
            <div className="muted topbar-sub">{t("demo")}</div>
          </div>
        </div>
        <div className="topbar-side">
          <button type="button" className="chip" onClick={() => setLang(lang === "ar" ? "en" : "ar")}>{t("langToggle")}</button>
          <button type="button" className="chip" onClick={onSignOut}>{t("signOut")}</button>
        </div>
      </header>

      <main className="picker-main">
        <motion.h1
          className="picker-title"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: SOFT }}
        >
          {t("rigsTitle")}
        </motion.h1>
        <motion.p
          className="muted picker-sub"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.08, ease: SOFT }}
        >
          {t("rigsSub")}
        </motion.p>

        <div className="rig-grid">
          {RIGS.map((rig, i) => (
            <motion.button
              key={rig.id}
              type="button"
              className="rig-card glass"
              onClick={() => onPick(rig.id)}
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.18 }}
              transition={{ duration: 0.7, delay: 0.12 + (i % 4) * 0.045, ease: SOFT }}
              whileHover={{ y: -6 }}
            >
              <div className="rig-card-id">{rig.id}</div>
              <div className="rig-card-name">{lang === "ar" ? rig.ar : rig.en}</div>
              <div className="rig-card-meta">
                <span className={`rig-status s-${rig.status}`}>{t(STATUS_KEY[rig.status])}</span>
                <span className="muted">{lang === "ar" ? rig.typeAr : rig.typeEn}</span>
              </div>
              <div className="muted rig-card-loc">{lang === "ar" ? rig.locationAr : rig.locationEn}</div>
            </motion.button>
          ))}
        </div>
      </main>
    </div>
  );
}
