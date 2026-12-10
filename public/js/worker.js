/* Worker sign-in (worker.html): password-only entry into the shared worker account.
   The account address lives in public/js/config.js as workerEmail and is never shown
   on the page; there is no email field and no signup here. A successful sign-in
   continues to the dashboard (index.html), where the normal rig_editors membership
   check turns on edit controls. Failed attempts stay on this page. */
(function () {
  "use strict";

  var STR = {
    ar: {
      title: "لوحة الحفارات",
      sub: "المعدات والطاقم وحالة الحفارات",
      lang: "English",
      tagline: "تسجيل دخول فريق التعديل",
      password: "الرمز السري",
      show: "إظهار",
      hide: "إخفاء",
      signin: "دخول",
      empty: "اكتب الرمز السري",
      failed: "تعذّر الدخول. تأكد من الرمز وحاول من جديد.",
      busy: "جاري تسجيل الدخول…",
      back: "الرجوع للوحة",
      unconfigured: "الربط غير مهيأ بعد"
    },
    en: {
      title: "Rigs dashboard",
      sub: "Equipment, crew and rig status",
      lang: "العربية",
      tagline: "Editing team sign-in with a secret code",
      password: "Secret code",
      show: "Show",
      hide: "Hide",
      signin: "Sign in",
      empty: "Enter the secret code",
      failed: "Couldn't sign in. Check the code and try again.",
      busy: "Signing in…",
      back: "Back to dashboard",
      unconfigured: "Connection is not set up yet"
    }
  };

  var lang = "ar";
  var status = "";
  var cfg = window.RigConfig || {};
  var enabled = !!(window.RigDb && window.RigDb.configured() && cfg.workerEmail);

  var pw = document.getElementById("pw");
  var go = document.getElementById("go");
  var eye = document.getElementById("eye");
  var form = document.getElementById("signin");

  function t(k) { return STR[lang][k] || k; }

  function setDisabled(disabled) {
    pw.disabled = disabled;
    go.disabled = disabled;
    eye.disabled = disabled;
  }

  function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.getElementById("title").textContent = t("title");
    document.getElementById("sub").textContent = t("sub");
    document.getElementById("langbtn").textContent = t("lang");
    document.getElementById("tagline").textContent = t("tagline");
    document.getElementById("backlink").textContent = t("back");
    eye.textContent = t(pw.type === "password" ? "show" : "hide");
    var labels = document.querySelectorAll("[data-l]");
    for (var i = 0; i < labels.length; i++) {
      if (labels[i].id !== "eye") labels[i].textContent = t(labels[i].getAttribute("data-l"));
    }
    document.getElementById("msg").textContent = status ? t(status) : "";
  }

  document.getElementById("langbtn").addEventListener("click", function () {
    lang = lang === "ar" ? "en" : "ar";
    applyLang();
  });

  eye.addEventListener("click", function () {
    pw.type = pw.type === "password" ? "text" : "password";
    applyLang();
    pw.focus();
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!enabled || go.disabled) return;
    if (!pw.value) { status = "empty"; applyLang(); return; }
    var secret = pw.value;
    pw.value = "";
    pw.type = "password";
    status = "busy";
    setDisabled(true);
    applyLang();
    window.RigDb.ensureVendor().then(function () {
      var client = window.RigDb.createClient();
      return client.auth.signInWithPassword({ email: cfg.workerEmail, password: secret });
    }).then(function (res) {
      secret = null;
      if (res && res.error) throw res.error;
      window.location.replace("index.html");
    }).catch(function () {
      secret = null;
      status = "failed";
      setDisabled(false);
      applyLang();
      pw.focus();
    });
  });

  if (!enabled) {
    status = "unconfigured";
    setDisabled(true);
  } else {
    // A live session skips this page entirely (owner or an already signed-in worker).
    window.RigDb.ensureVendor().then(function () {
      return window.RigDb.createClient().auth.getSession();
    }).then(function (res) {
      if (res && res.data && res.data.session) window.location.replace("index.html");
    }).catch(function () { /* stay on the sign-in page */ });
  }

  applyLang();
})();
