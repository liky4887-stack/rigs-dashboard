import { useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { ScrollStage } from "../components/ScrollStage.tsx";
import { useLang } from "../i18n.ts";
import logo from "../assets/logo-icon-light.png";
import { useT } from "../i18n.ts";

/** Demo-only code. Replaced by real sign-in when the records seam lands. */
export const DEMO_CODE = "2468";
const SOFT = [0.22, 1, 0.36, 1] as const;

export function Login({ onEnter }: { onEnter: () => void }) {
  const t = useT();
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [wrong, setWrong] = useState(false);
  const { lang, setLang } = useLang();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pw === DEMO_CODE) {
      sessionStorage.setItem("showcase-auth", "1");
      onEnter();
    } else {
      setWrong(true);
    }
  };

  return (
    <main className="landing">
      <header className="landing-top topbar glass">
        <div className="topbar-brand"><img src={logo} width="36" height="31" alt="" /><span>{t("company")}</span></div>
        <div className="topbar-side">
          <button type="button" className="chip" onClick={() => setLang(lang === "ar" ? "en" : "ar")}>{t("langToggle")}</button>
          <button type="button" className="chip accent" onClick={() => document.getElementById("access")?.focus()}>{t("loginTitle")}</button>
        </div>
      </header>
      <ScrollStage />
      <section className="login" id="access" tabIndex={-1} aria-labelledby="access-title">
      <div className="access-intro">
        <div className="opening-kicker">{lang === "ar" ? "01 / الأسطول" : "01 / THE FLEET"}</div>
        <h2>{lang === "ar" ? "اثنتا عشرة حفارة. وجهة واحدة." : "Twelve rigs. One place."}</h2>
        <p>{lang === "ar" ? "ادخل لاختيار الحفارة والاطلاع على معداتها وسجلاتها." : "Sign in to choose a rig and open its equipment records."}</p>
      </div>
      <motion.div
        className="login-card glass"
        initial={{ opacity: 0, y: 26 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.25 }}
        transition={{ duration: 0.9, ease: SOFT }}
      >
        <div className="login-mark" aria-hidden="true"><img src={new URL("../assets/logo-mark-light.png", import.meta.url).href} alt="" /></div>
        <h2 className="login-title" id="access-title">{t("loginSub")}</h2>
        <form onSubmit={submit} noValidate>
          <label className="login-label" htmlFor="pw">{t("password")}</label>
          <div className="login-pwrow">
            <input
              id="pw"
              className="login-input"
              type={showPw ? "text" : "password"}
              autoComplete="current-password"
              value={pw}
              onChange={(e) => {
                setPw(e.target.value);
                setWrong(false);
              }}
            />
            <button type="button" className="chip login-eye" onClick={() => setShowPw((s) => !s)}>
              {showPw ? t("hide") : t("show")}
            </button>
          </div>
          {wrong && <div className="login-error" role="alert">{t("wrongCode")}</div>}
          <button type="submit" className="chip accent login-go">{t("enter")}</button>
        </form>
        <span className="badge-demo">{t("demo")}</span>
      </motion.div>
      </section>
    </main>
  );
}
