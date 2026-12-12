/* The root is the sign-in page. The dashboard template is mounted only after an
   authenticated role and the live records have both been confirmed. */
(function () {
  "use strict";
  var STR = {
    ar: {
      sub: "المعدات والطاقم وحالة الحفارات", lang: "English", worker: "دخول لوحة الحفارات",
      password: "كلمة السر", show: "إظهار", hide: "إخفاء",
      signin: "دخول",
      empty: "اكتب كلمة السر",
      failed: "تعذّر الدخول. تأكد من بيانات الدخول وحاول من جديد.", busy: "جاري التحقق من الدخول…",
      denied: "هذا الحساب ليس لديه صلاحية دخول اللوحة.", unavailable: "تعذّر تحميل اللوحة. حاول من جديد.",
      unconfigured: "الربط غير مهيأ بعد", title: "لوحة الحفارات"
    },
    en: {
      sub: "Equipment, crew and rig status", lang: "العربية", worker: "Rigs dashboard sign-in",
      password: "Password", show: "Show", hide: "Hide",
      signin: "Sign in",
      empty: "Enter your password",
      failed: "Couldn't sign in. Check your sign-in details and try again.", busy: "Checking your sign-in…",
      denied: "This account doesn't have access to the dashboard.", unavailable: "Couldn't load the dashboard. Try again.",
      unconfigured: "Connection is not set up yet", title: "Rigs dashboard"
    }
  };
  var DB = window.RigDb, cfg = window.RigConfig || {};
  var lang = "ar", status = "busy", busy = true, revision = 0, client, locked = false, localSignOut = false;
  function id(name) { return document.getElementById(name); }
  var login = id("login-page"), pw = id("pw"), eye = id("eye"), go = id("go");
  function t(key) { return STR[lang][key]; }

  function update() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = t("title");
    id("login-title").textContent = t("title");
    id("login-lang").textContent = t("lang");
    id("login-sub").textContent = t("sub");
    id("login-mode").textContent = t("worker");
    id("password-label").textContent = t("password");
    eye.textContent = t(pw.type === "password" ? "show" : "hide");
    go.textContent = t("signin");
    id("msg").textContent = status ? t(status) : "";
    go.disabled = pw.disabled = eye.disabled = busy || locked;
  }

  function hideDashboard() {
    var page = id("dashboard-page");
    if (page) {
      lang = document.documentElement.lang;
      page.remove();
      window.RigApp.clear();
    }
    window.RigEdit.configure(null, null);
    login.hidden = false;
  }

  function onSignedOut() {
    revision++;
    hideDashboard();
    status = "";
    busy = false;
    update();
  }

  async function signOut() {
    if(localSignOut)return;
    localSignOut=true;
    revision++;
    hideDashboard();
    busy=true;status="";update();
    try{
      var result=await client.auth.signOut({scope:"local"});
      if(result&&result.error)throw result.error;
      status="";
    }catch(_){status="unavailable";}
    finally{localSignOut=false;busy=false;update();}
  }

  async function showDashboard(session, attempt) {
    if (!session || !session.user) return false;
    var lookup = await Promise.all(["rig_editors", "rig_viewers"].map(function (table) {
      return client.from(table).select("user_id").eq("user_id", session.user.id);
    }));
    if (attempt !== revision) return false;
    // A positive editor lookup is sufficient even if the optional viewer lookup fails.
    var mappedEditor = !lookup[0].error && lookup[0].data && lookup[0].data.length > 0;
    var editor = false;
    if(mappedEditor){
      var effective = await client.rpc("is_rig_editor",{});
      if(attempt!==revision)return false;
      if(effective.error)throw new Error("unavailable");
      editor = effective.data===true;
    }
    var viewer = mappedEditor || (!lookup[1].error && lookup[1].data && lookup[1].data.length > 0);
    if (!viewer && (lookup[0].error || lookup[1].error)) throw new Error("unavailable");
    if (!editor && !viewer) {
      await client.auth.signOut({ scope: "local" });
      throw new Error("denied");
    }
    var data = await DB.fetchAll(client);
    if (attempt !== revision) return false;
    if (!data.rigs.length) throw new Error("unavailable");
    if (id("dashboard-page")) return true;
    window.RigEdit.configure(client, editor ? "editor" : "viewer");
    var template = id("dashboard-template");
    var dashboard = template.content.firstElementChild.cloneNode(true);
    login.hidden = true;
    template.after(dashboard);
    window.RigApp.mount(data, lang);
    id("signout").addEventListener("click", signOut);
    return true;
  }

  id("login-lang").addEventListener("click", function () {
    lang = lang === "ar" ? "en" : "ar";
    update();
  });
  eye.addEventListener("click", function () {
    pw.type = pw.type === "password" ? "text" : "password";
    update();
    pw.focus();
  });

  id("signin").addEventListener("submit", async function (event) {
    event.preventDefault();
    if (busy || locked || !client) return;
    if (!pw.value) { status = "empty"; update(); return; }
    var attempt = ++revision;
    var secret = pw.value;
    pw.value = "";
    pw.type = "password";
    busy = true;
    status = "busy";
    update();
    try {
      var result = await client.auth.signInWithPassword({ email: cfg.workerEmail, password: secret });
      if (result.error || !result.data || !result.data.session) throw new Error("failed");
      await showDashboard(result.data.session, attempt);
    } catch (error) {
      if (attempt !== revision && error.message !== "denied") return;
      if (id("dashboard-page")) hideDashboard();
      status = error.message === "failed" || error.message === "denied" ? error.message : "unavailable";
      busy = false;
      update();
      pw.focus();
    } finally {
      secret = null;
    }
  });

  (async function () {
    if (!DB.configured() || !cfg.workerEmail) {
      locked = true;
      status = "unconfigured";
      update();
      return;
    }
    try {
      await DB.ensureVendor();
      client = DB.createClient();
      if (client.auth.onAuthStateChange) {
        client.auth.onAuthStateChange(function (event) {
          if (event === "SIGNED_OUT" && !localSignOut) onSignedOut();
        });
      }
      var attempt = ++revision;
      var saved = await client.auth.getSession();
      if (saved.error) throw saved.error;
      if (await showDashboard(saved.data && saved.data.session, attempt)) return;
      if (attempt !== revision) return;
      status = "";
    } catch (error) {
      if (id("dashboard-page")) hideDashboard();
      status = error.message === "denied" ? "denied" : "unavailable";
      locked = !client;
    }
    busy = false;
    update();
  })();
})();
