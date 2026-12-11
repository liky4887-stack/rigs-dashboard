// Real-site screenshots: serves the static build locally (BASE env), opens it in Arabic and
// English, walks the interactive diagram (touch a node, its children appear), shoots the
// initial diagram, each expansion and every leaf panel, plus debug.txt.
// Fails the job when a state or panel does not render or the font did not load.
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const BASE = process.env.BASE || "http://127.0.0.1:8000";
const OUT = process.env.OUT || "screenshots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const debug = [];
// Keep browser tests off the live project. Each new page starts signed out
// unless given the fixture for a previously authenticated, approved viewer.
const MOCK = (initialRole) => {
  const rigs = Array.from({length: 12}, (_, i) => ({id: "RD-" + (i + 1)}));
  const user = {id: "fixture-user", email: "fixture@example.test"};
  let role = initialRole;
  const ok = (data) => Promise.resolve({data, error: null});
  let listener;
  window.__rigReads = [];
  const session = () => role ? {user} : null;
  window.RigDbMock = {
    auth: {
      getSession: () => ok({session: session()}),
      onAuthStateChange: (fn) => { listener = fn; },
      signInWithPassword: ({email, password}) => {
        if (password !== "local-fixture-code") return Promise.resolve({error: new Error("denied")});
        role = email === "not-authorized@example.test" ? "none" : "editor";
        return ok({session: session()});
      },
      signOut: () => { role = null; if (listener) listener("SIGNED_OUT"); return ok({}); }
    },
    from: (name) => ({select: () => {
      window.__rigReads.push(name);
      const membership = name === "rig_editors" && role === "editor" || name === "rig_viewers" && role === "viewer";
      let cursor = null, lim = 0;
      const q = {
        eq: () => ok(membership ? [{user_id: user.id}] : []),
        order: () => q, limit: (n) => { lim = n; return q; },
        gt: (key, id) => { cursor = id; return q; },
        then: (f) => {
          let rows = name === "rigs" ? rigs.filter(r => cursor == null || r.id > cursor).sort((a, b) => a.id < b.id ? -1 : 1) : [];
          if (lim) rows = rows.slice(0, lim);
          return ok(rows).then(f);
        }
      };
      return q;
    }}),
    rpc: () => ok({})
  };
};

// Empty templates only (owner's 2026-12-10 15:56 voice): rig shells exist, every
// content field is "not set", categories carry the missing-data label.
const CHECKS = {
  root: [/RD-1/, /RD-12/],
  "rqbm:0:service": [/لا توجد بيانات معدات موثّقة/],
  "rqparts:0": [/لا توجد بيانات معدات موثّقة/],
  "rqsched:0": [/لا توجد بيانات معدات موثّقة/],
  "rig-onboard:0": [/على متن الحفار/],
  "rig-offrig:0": [/خارج الحفار/],
  "rig-location:0": [/غير محدد/],
  "rig-status:0": [/غير محدد/],
  "rig-type:0": [/غير محدد/],
  "rig-mr:0": [/سجل الصيانة والإصلاح/]
};
const LEAVES = ["root", "rqbm:0:service", "rqbm:0:parts", "rqbm:0:operation", "rqparts:0", "rqsheets:0", "rqsched:0", "rig-onboard:0", "rig-offrig:0", "rig-location:0", "rig-status:0", "rig-type:0", "rig-mr:0"];
// branch id -> a child that proves it opened
const BRANCHES = [["root", "rig:0"], ["root", "rig:11"], ["rig:0", "rig-equipment:0"], ["rig-equipment:0", "rqbm:0"], ["rqbm:0", "rqbm:0:service"], ["rqpms:0", "rqsheets:0"], ["rig:0", "rig-crew:0"], ["rig-crew:0", "rig-onboard:0"]];
const shotName = (id) => id.replace(/:/g, "_");

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-gpu"], headless: "new" });
  const page = await browser.newPage();
  // fullPage + dir=rtl misplaces the page in headless Chrome, so a tall fixed viewport instead
  await page.setViewport({ width: 1400, height: 1100 });
  page.on("pageerror", (e) => debug.push("pageerror " + e.message));
  page.on("console", (m) => debug.push("console " + m.type() + " " + m.text()));
  page.on("response", (r) => { if (r.status() >= 400) debug.push("http " + r.status() + " " + r.url()); });
  let failed = null;
  const nodeCount = () => page.evaluate(() => document.querySelectorAll(".dg-node").length);
  const hasNode = (id) => page.evaluate((n) => !!document.querySelector('.dg-node[data-node="' + n + '"]'), id);
  const clickNode = async (id) => {
    const ok = await page.evaluate((n) => {
      const b = document.querySelector('.dg-node[data-node="' + n + '"]');
      if (!b) return false; b.click(); return true;
    }, id);
    if (!ok) throw new Error("diagram node missing: " + id);
    await sleep(300);
  };
  try {
    const login = await browser.newPage();
    await login.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await login.evaluateOnNewDocument(MOCK, null);
    await login.goto(BASE + "/", { waitUntil: "networkidle2" });
    await login.waitForSelector("#go:enabled");
    if (await login.$("#dashboard-page, #owner-email:not([hidden])")) throw new Error("signed-out root must only mount the password form");
    if ((await login.evaluate(() => window.__rigReads)).length) throw new Error("signed-out app made a database request");
    await login.screenshot({path: OUT + "/mob-login-ar.png"});
    await login.type("#pw", "wrong-fixture-code");
    await login.click("#go");
    await login.waitForFunction(() => document.querySelector("#msg").textContent.includes("تعذّر الدخول"));
    await login.type("#pw", "local-fixture-code");
    await login.click("#go");
    await login.waitForSelector(".rig-card-edit");
    if (new URL(login.url()).pathname !== "/") throw new Error("sign-in moved away from the root");
    if ((await login.$$(".rig-card-edit")).length !== 12) throw new Error("each rig needs one direct edit button");
    await login.screenshot({path: OUT + "/mob-editor-ar.png"});
    await login.click(".rig-card-edit");
    await login.waitForSelector("#dashboard-page .edform");
    await login.screenshot({path: OUT + "/mob-editor-form-ar.png"});
    await login.click("#signout");
    await login.waitForSelector("#go:enabled");
    if (await login.$("#dashboard-page")) throw new Error("dashboard stayed mounted after sign-out");
    await login.click("#login-switch");
    await login.type("#owner-email", "not-authorized@example.test");
    await login.type("#pw", "local-fixture-code");
    await login.click("#go");
    await login.waitForFunction(() => document.querySelector("#msg").textContent.includes("ليس لديه صلاحية"));
    if (await login.$("#dashboard-page")) throw new Error("no-role account opened dashboard");
    await login.$eval("#owner-email", input => input.value = "");
    await login.type("#owner-email", "owner@example.test");
    await login.type("#pw", "local-fixture-code");
    await login.click("#go");
    await login.waitForSelector(".rig-card-edit");
    await login.close();
    await page.evaluateOnNewDocument(MOCK, "viewer");
    await page.goto(BASE + "/", { waitUntil: "networkidle2" });
    await page.waitForSelector(".dg-node", { timeout: 20000 });
    await sleep(600);
    debug.push("lang/dir " + (await page.evaluate(() => document.documentElement.lang + "/" + document.documentElement.dir)));
    const fontOk = await page.evaluate(() => document.fonts.check('16px "Readex Pro"') && document.fonts.check('700 16px "Readex Pro"', "ا"));
    debug.push("readex pro loaded " + fontOk);
    if (!fontOk) throw new Error("Readex Pro did not load (woff2 path or @font-face broken)");
    for (const langRound of ["ar", "en"]) {
      if (langRound === "en") { await page.click("#langbtn"); await sleep(400); }
      // initial state: only the root node, nothing else visible (his "not everything at first")
      if (langRound === "ar") {
        if (await page.$("#authbtn, .edbar, .rig-card-edit")) throw new Error("viewer unexpectedly has edit controls");
        if (!/قراءة فقط/.test(await page.$eval("#demotag", n => n.textContent))) throw new Error("viewer role missing");
        const n = await nodeCount();
        const edges = await page.evaluate(() => document.querySelectorAll(".dg-edge").length);
        debug.push("initial nodes " + n + ", edges " + edges);
        if (n !== 1 || edges !== 0) throw new Error("diagram is not collapsed at first: " + n + " nodes, " + edges + " edges");
        await page.screenshot({ path: OUT + "/diagram-initial-ar.png" });
      }
      for (const [br, child] of BRANCHES) {
        if (!(await hasNode(child))) {
          await clickNode(br);
          if (!(await hasNode(child))) throw new Error("pressing " + br + " did not reveal " + child);
        }
        if (langRound === "ar") await page.screenshot({ path: OUT + "/diagram-open-" + shotName(br) + "-ar.png" });
      }
      // every visible label fits its node: no overflow, at most two lines
      const fit = await page.evaluate(() => {
        const bad = [];
        document.querySelectorAll(".dg-node").forEach(function (n) {
          const l = n.querySelector(".dg-label");
          if (!l) return;
          const lh = parseFloat(getComputedStyle(l).lineHeight) || 14;
          if (l.scrollWidth > l.clientWidth + 2 || l.scrollHeight > l.clientHeight + 2 ||
              n.scrollHeight > n.clientHeight + 2 || l.scrollHeight > 2 * lh + 2)
            bad.push(n.getAttribute("data-node"));
        });
        return bad;
      });
      debug.push("desktop " + langRound + " labels spilling: " + (fit.length ? fit.join(",") : "none"));
      if (fit.length) throw new Error("desktop " + langRound + ": labels spill or wrap past two lines: " + fit.join(","));
      for (const node of LEAVES) {
        await clickNode(node);
        const name = shotName(node) + "-" + langRound;
        await page.screenshot({ path: OUT + "/" + name + ".png" });
        const txt = await page.evaluate(() => document.querySelector("#main").innerText);
        debug.push(name + " text: " + txt.replace(/\n/g, " | ").slice(0, 240));
        if (langRound === "ar") {
          const checks = CHECKS[node] || [];
          for (const re of checks) if (!re.test(txt)) throw new Error(node + " panel did not show its demo content (" + re + ")");
        }
      }
      if (langRound === "en") await page.click("#langbtn");
    }
    // EDITOR PASS: the sign-in + add-row flow through the mock client seam
    // (window.RigDbMock). Proves the UI writes the exact payloads db.js documents;
    // real-Postgres access denial is proven in tests/sql/verify-schema.mjs.
    const ep = await browser.newPage();
    await ep.setViewport({ width: 1400, height: 1100 });
    ep.on("pageerror", (e) => debug.push("edit pageerror " + e.message));
    await ep.evaluateOnNewDocument(() => {
      const rigs = [];
      for (let i = 12; i >= 1; i--) rigs.push({ id: "RD-" + i, type: null, status: null, location: null });
      const tables = { rigs, crew: [{ id: "c1", rig: "RD-1", name: "شخص اختباري", position: "مشغل", status: "On board" }], equipment: [], manuals: [], parts: [], sheets: [], sched: [], mr: [], equip_groups: [{id: "g-1", rig: "RD-1", name: "محركات", default_engines: true}], equip_items: [] };
      const calls = [];
      window.__calls = calls;
      const ok = (data) => Promise.resolve({ data, error: null });
      window.RigDbMock = {
        auth: {
          getSession: () => ok({ session: { user: { id: "u-ed", email: "editor@example.com" } } }),
          signOut: () => ok({})
        },
        from: (table) => ({ select() {
          let cursor = null;
          const q = {
            eq: () => ok(table === "rig_editors" ? [{ email: "editor@example.com" }] : []),
            order: () => q, limit: () => q,
            gt: (key, id) => { cursor = id; return q; },
            then: (f) => ok((tables[table] || []).filter(r => cursor == null || r.id > cursor)
              .sort((a, b) => a.id < b.id ? -1 : 1)).then(f)
          };
          return q;
        } }),
        rpc: (fn, args) => {
          calls.push({ fn, args });
          const row = { ...args.p_payload, id: args.p_id || "new-" + calls.length };
          const rows = tables[args.p_table];
          const at = rows.findIndex(r => r.id === row.id);
          if (at < 0) rows.push(row); else rows[at] = { ...rows[at], ...row };
          tables.rigs.reverse();
          return ok(row);
        }
      };
    });
    await ep.goto(BASE + "/", { waitUntil: "networkidle2" });
    await ep.waitForSelector(".rig-card-edit", { timeout: 20000 });
    await sleep(700);
    const tag = await ep.evaluate(() => document.getElementById("demotag").textContent);
    if (!/مسؤول التعديل/.test(tag)) throw new Error("editor tag missing, got: " + tag);
    // open RD-1 > crew on board: the mock crew row shows, and the edit bar appears
    const eclick = async (id) => {
      const okc = await ep.evaluate((n) => {
        const b = document.querySelector('.dg-node[data-node="' + n + '"]');
        if (!b) return false; b.click(); return true;
      }, id);
      if (!okc) throw new Error("edit pass: diagram node missing " + id);
      await sleep(300);
    };
    await eclick("root"); await eclick("rig:0"); await eclick("rig-crew:0"); await eclick("rig-onboard:0");
    const panelTxt = await ep.evaluate(() => document.querySelector("#main").innerText);
    if (!/شخص اختباري/.test(panelTxt)) throw new Error("editor pass: mock crew row not rendered");
    if (!(await ep.evaluate(() => !!document.querySelector(".edbar")))) throw new Error("editor pass: no edit bar for a signed-in editor");
    await ep.screenshot({ path: OUT + "/edit-bar-ar.png" });
    // add a crew member with a reason; the payloads must match db.js exactly
    await ep.evaluate(() => { [...document.querySelectorAll(".edbar .chip")].find((b) => b.textContent === "إضافة").click(); });
    await ep.waitForSelector(".edform", { timeout: 5000 });
    await ep.screenshot({ path: OUT + "/edit-form-ar.png" });
    await ep.evaluate(() => {
      const ins = document.querySelectorAll(".edform .edin");
      ins[0].value = "شخص جديد"; ins[1].value = "مهندس حفر";
      const sel = document.querySelector(".edform select.edin");
      sel.value = "Off rig";
      const reason = document.querySelectorAll(".edform .edin")[document.querySelectorAll(".edform .edin").length - 1];
      reason.value = "تجربة الإضافة";
    });
    await ep.evaluate(() => { [...document.querySelectorAll(".edform .chip")].find((b) => b.textContent === "حفظ").click(); });
    await sleep(700);
    const calls = await ep.evaluate(() => window.__calls);
    debug.push("edit pass calls: " + JSON.stringify(calls));
    // one atomic RPC: record + reason in a single server-side transaction,
    // no client-authored audit row, no client-supplied actor
    const ci = calls.find((c) => c.fn === "save_record");
    if (!ci || ci.args.p_table !== "crew" || ci.args.p_payload.rig !== "RD-1" ||
        ci.args.p_payload.name !== "شخص جديد" || ci.args.p_payload.status !== "Off rig" ||
        ci.args.p_reason !== "تجربة الإضافة" || "actor" in ci.args)
      throw new Error("editor pass: save_record args wrong " + JSON.stringify(ci));
    if (calls.length !== 1) throw new Error("editor pass: expected one atomic call, got " + JSON.stringify(calls));
    if (calls.some((c) => c.op === "delete")) throw new Error("editor pass: a delete call exists");
    await ep.screenshot({ path: OUT + "/edit-saved-ar.png" });
    // Saving a rig record while the mock reorders its data keeps RD-1 selected.
    await eclick("rig-status:0");
    await ep.evaluate(() => document.querySelector(".edbar .chip").click());
    await ep.waitForSelector(".edform");
    await ep.evaluate(() => {
      document.querySelectorAll(".edform select")[1].value = "Operating";
      document.querySelector(".edform .chip.on").click();
    });
    await ep.waitForSelector(".edform", { hidden: true });
    if (!(await ep.$eval("#main", el => /RD-1/.test(el.innerText)))) throw new Error("selected rig changed after save");
    await eclick("rig-equipment:0");
    await eclick("eqgrp:0:rig-0");
    await ep.evaluate(() => document.querySelector(".edbar .chip").click());
    await ep.waitForSelector(".edform");
    await ep.evaluate(() => {
      const fields = document.querySelectorAll(".edform input");
      fields[0].value = "محرك اختباري";
      fields[2].value = "نموذج اختباري";
      document.querySelector(".edform .chip.on").click();
    });
    await ep.waitForSelector(".edform", { hidden: true });
    await eclick("eqgrp:0:rig-0");
    await eclick("eqitem:0:rig-0");
    if (!(await ep.$eval("#main", el => /نموذج اختباري/.test(el.innerText)))) throw new Error("saved item not shown");
    await ep.screenshot({ path: OUT + "/equipment-item-ar.png" });
    await ep.setViewport({ width: 390, height: 844 });
    await sleep(350);
    await ep.evaluate(() => document.querySelector('[data-node="rig:0"]').click());
    await ep.evaluate(() => {
      const tap = id => document.querySelector('[data-node="'+id+'"]').click();
      tap("rig-equipment:0"); tap("eqgrp:0:rig-0"); tap("eqitem:0:rig-0");
    });
    if (!(await ep.$eval("#main", el => /نموذج اختباري/.test(el.innerText)))) throw new Error("mobile item not shown");
    if (!(await ep.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth))) throw new Error("editor mobile overflow");
    await ep.screenshot({ path: OUT + "/equipment-item-mobile-ar.png", fullPage: true });
    await ep.setViewport({ width: 1400, height: 1100 }); await sleep(350);
    // English form labels
    await ep.click("#langbtn"); await sleep(400);
    await eclick("rig-status:0");
    await ep.evaluate(() => { [...document.querySelectorAll(".edbar .chip")].find((b) => b.textContent === "Edit").click(); });
    await ep.waitForSelector(".edform", { timeout: 5000 });
    const enForm = await ep.evaluate(() => document.querySelector(".edform").innerText);
    if (!/Save/.test(enForm) || !/Reason/.test(enForm)) throw new Error("editor pass: English form labels broken");
    await ep.screenshot({ path: OUT + "/edit-form-en.png" });
    await ep.close();
    debug.push("editor pass OK: sign-in, edit bar, add crew with reason, payloads verified");

    // MOBILE PASS: 390x844 with real touch. The measured bug was children cut off past the
    // right edge in RTL; every node must be reachable by sideways scroll and tappable.
    const mob = await browser.newPage();
    await mob.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    mob.on("pageerror", (e) => debug.push("mob pageerror " + e.message));
    await mob.evaluateOnNewDocument(MOCK, "viewer");
    await mob.goto(BASE + "/", { waitUntil: "networkidle2" });
    await mob.waitForSelector(".dg-node", { timeout: 20000 });
    await sleep(500);
    const tapNode = async (id) => {
      const pt = await mob.evaluate((n) => {
        const b = document.querySelector('.dg-node[data-node="' + n + '"]') || document.querySelector('.chip[data-node="' + n + '"]');
        if (!b) return null;
        b.scrollIntoView({ block: "nearest", inline: "nearest" });
        const r = b.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, vw: window.innerWidth };
      }, id);
      if (!pt) throw new Error("mobile: node missing " + id);
      if (pt.x < 0 || pt.x > pt.vw) throw new Error("mobile: node " + id + " not scrollable into view (x=" + Math.round(pt.x) + ")");
      await mob.touchscreen.tap(pt.x, pt.y);
      await sleep(350);
    };
    const mobCount = await mob.evaluate(() => document.querySelectorAll(".dg-node").length);
    debug.push("mobile initial nodes " + mobCount);
    if (mobCount !== 1) throw new Error("mobile: diagram not collapsed at first (" + mobCount + ")");
    await mob.screenshot({ path: OUT + "/mob-initial-ar.png" });
    await tapNode("root");
    // the 12 rigs fit the phone without sideways scrolling (no swipe cue)
    const rigCount = await mob.evaluate(() => document.querySelectorAll('.dg-node[data-node^="rig:"]').length);
    if (rigCount !== 12) throw new Error("mobile: expected 12 rig nodes, got " + rigCount);
    const cueOn = await mob.evaluate(() => !document.getElementById("dgcue").hidden);
    debug.push("mobile swipe cue after opening the rigs " + cueOn);
    if (cueOn) throw new Error("mobile: rigs grid should fit without sideways scrolling");
    await mob.screenshot({ path: OUT + "/mob-rigs-ar.png" });
    // every visible label must fit its node in both axes, at most two lines (Arabic first, English below)
    const labelFit = await mob.evaluate(() => {
      const bad = [];
      document.querySelectorAll(".dg-node").forEach(function (n) {
        const l = n.querySelector(".dg-label");
        if (!l) return;
        const lh = parseFloat(getComputedStyle(l).lineHeight) || 14;
        if (l.scrollWidth > l.clientWidth + 2 || l.scrollHeight > l.clientHeight + 2 ||
            n.scrollHeight > n.clientHeight + 2 || l.scrollHeight > 2 * lh + 2)
          bad.push(n.getAttribute("data-node"));
      });
      return bad;
    });
    debug.push("mobile ar labels spilling: " + (labelFit.length ? labelFit.join(",") : "none"));
    if (labelFit.length) throw new Error("mobile: labels spill out of their nodes: " + labelFit.join(","));
    // a rig opens as a vertical record list: sections, nested categories, missing-data labels
    await tapNode("rig:0");
    for (const label of ["المعدات", "الطاقم", "الموقع", "الحالة", "النوع", "سجل الصيانة والإصلاح"]) {
      const found = await mob.evaluate((t) => [...document.querySelectorAll(".fleet-branch-list > .chip")].some((c) => c.firstChild.textContent === t), label);
      if (!found) throw new Error("mobile: rig record missing section " + label);
    }
    await tapNode("rig-equipment:0");
    const unverified = await mob.evaluate(() => document.querySelector(".fleet-branch-sub .meta") && document.querySelector(".fleet-branch-sub .meta").textContent);
    if (!/لا توجد بيانات معدات موثّقة/.test(unverified || "")) throw new Error("mobile: equipment categories not marked as unverified");
    await tapNode("rqbm:0");
    await mob.screenshot({ path: OUT + "/mob-open-manuals-ar.png" });
    await tapNode("rqbm:0:service");
    const mobTxt = await mob.evaluate(() => document.querySelector("#main").innerText);
    if (!/لا توجد بيانات معدات موثّقة/.test(mobTxt)) throw new Error("mobile: empty service category did not open its missing-data panel");
    const mobNoX = await mob.evaluate(() => document.querySelector("#dgwrap").scrollWidth - document.querySelector("#dgwrap").clientWidth);
    if (mobNoX !== 0) throw new Error("mobile: rig record scrolls sideways (" + mobNoX + ")");
    await mob.screenshot({ path: OUT + "/mob-mservice-ar.png" });
    // English on the phone too
    await mob.tap("#langbtn");
    await sleep(400);
    const enLabel = await mob.evaluate(() => {
      const c = [...document.querySelectorAll(".fleet-branch-list > .chip")][0];
      return c && c.firstChild.textContent;
    });
    if (enLabel !== "Equipment") throw new Error("mobile: English labels broken (got " + enLabel + ")");
    await mob.screenshot({ path: OUT + "/mob-open-en.png" });
    await mob.close();
    debug.push("mobile rig record path root > rig > equipment > books and manuals > service OK in ar and en");
  } catch (e) { failed = e; }
  debug.push(failed ? "FAILED " + failed.message : "OK diagram and all panels rendered");
  fs.writeFileSync(OUT + "/debug.txt", debug.join("\n") + "\n");
  await browser.close();
  if (failed) { console.error(failed); process.exit(1); }
})();
