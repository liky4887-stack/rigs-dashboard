/*
 * Hash routing so the static build works from any path with no server
 * rewrites: #/ (login), #/rigs (fleet), #/rig/RD-n (one rig).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { LangContext, type Lang } from "./i18n.ts";
import { Login } from "./screens/Login.tsx";
import { RigPicker } from "./screens/RigPicker.tsx";
import { rigById } from "./data/rigs.ts";
import { RigPage } from "./screens/RigPage.tsx";

const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
const getHash = () => window.location.hash || "#/";

export function App() {
  const [lang, setLangState] = useState<Lang>(() => (sessionStorage.getItem("showcase-lang") === "en" ? "en" : "ar"));
  const [authed, setAuthed] = useState(() => sessionStorage.getItem("showcase-auth") === "1");
  const hash = useSyncExternalStore(subscribe, getHash);

  const setLang = useCallback((l: Lang) => {
    sessionStorage.setItem("showcase-lang", l);
    setLangState(l);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = lang === "ar" ? "فياض برقن — الحفارات" : "Faiad Bergin — Rigs";
  }, [lang]);

  const go = useCallback((h: string) => {
    window.location.hash = h;
    window.scrollTo(0, 0);
  }, []);

  const rigMatch = hash.match(/^#\/rig\/(RD-\d{1,2})$/);

  let screen;
  if (!authed) {
    screen = <Login onEnter={() => { setAuthed(true); go("#/rigs"); }} />;
  } else if (rigMatch && rigById(rigMatch[1])) {
    screen = <RigPage key={rigMatch[1]} rigId={rigMatch[1]} onBack={() => go("#/rigs")} />;
  } else {
    screen = (
      <RigPicker
        onPick={(id) => go(`#/rig/${id}`)}
        onSignOut={() => {
          sessionStorage.removeItem("showcase-auth");
          setAuthed(false);
          go("#/");
        }}
      />
    );
  }

  return <LangContext.Provider value={{ lang, setLang }}>{screen}</LangContext.Provider>;
}
