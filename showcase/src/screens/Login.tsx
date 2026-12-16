/*
 * Entry page, in the H&E login's pattern: a single glass card over the
 * sunset field, password only (the shared editor code pattern — no email
 * field, no signup).
 *
 * PLACEHOLDER GATE: the demo code below stands in until sign-in is wired to
 * the system's real accounts. It guards demo data only; nothing behind it
 * touches the live records.
 */
import { useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { ParticleField } from "../components/ParticleField.tsx";
import logoMark from "../assets/logo-mark-light.png";
import { useT } from "../i18n.ts";

/** Demo-only code. Replaced by real sign-in when the records seam lands. */
export const DEMO_CODE = "2468";
const SOFT = [0.22, 1, 0.36, 1] as const;

export function Login({ onEnter }: { onEnter: () => void }) {
  const t = useT();
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [wrong, setWrong] = useState(false);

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
    <div className="login">
      <ParticleField />
      <motion.div
        className="login-card glass"
        initial={{ opacity: 0, y: 26 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.9, ease: SOFT }}
      >
        <div className="login-mark" aria-hidden="true"><img src={logoMark} alt="" /></div>
        <h1 className="login-title">{t("loginSub")}</h1>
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
              autoFocus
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
    </div>
  );
}
