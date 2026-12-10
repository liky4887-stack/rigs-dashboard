// Real-site screenshots: serves the static build locally (BASE env), opens it in Arabic and
// English, clicks every tree node, and writes one screenshot per panel plus debug.txt.
// Fails the job when a panel does not render its demo content or the font did not load.
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const BASE = process.env.BASE || "http://127.0.0.1:8000";
const OUT = process.env.OUT || "screenshots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const debug = [];

const CHECKS = {
  root: [/RD-1/, /RD-12/],
  books: [/دليل تشغيل الحفار/],
  parts: [/فلتر هيدروليكي|RD-/],
  pms: [/مضخة الطين|الدافعة|الونش|مولد/],
  mservice: [/دليل صيانة/],
  mparts: [/كتالوج قطع|قائمة القطع/],
  moperation: [/دليل تشغيل الحفار|إجراءات التشغيل/],
  onboard: [/أحمد المبروك/],
  offrig: [/علي القمودي|خارج الحفار|Off rig/],
  location: [/North Field|West Desert/],
  status: [/عاملة|Operating/],
  type: [/بري|Land/],
  mr: [/إصلاح مضخة|MR|سجل/]
};
const NODES = ["root", "books", "parts", "pms", "mservice", "mparts", "moperation", "onboard", "offrig", "location", "status", "type", "mr"];
// Branches start collapsed (his 2026-12-10 voice note). Expand everything, proving both states.
const BRANCHES = ["equipment", "manuals", "crew"];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-gpu"], headless: "new" });
  const page = await browser.newPage();
  // fullPage + dir=rtl misplaces the page in headless Chrome, so a tall fixed viewport instead
  await page.setViewport({ width: 1280, height: 1100 });
  page.on("pageerror", (e) => debug.push("pageerror " + e.message));
  page.on("console", (m) => debug.push("console " + m.type() + " " + m.text()));
  page.on("response", (r) => { if (r.status() >= 400) debug.push("http " + r.status() + " " + r.url()); });
  let failed = null;
  try {
    await page.goto(BASE + "/index.html", { waitUntil: "networkidle2" });
    await page.waitForSelector(".tbtn", { timeout: 20000 });
    await sleep(600);
    debug.push("lang/dir " + (await page.evaluate(() => document.documentElement.lang + "/" + document.documentElement.dir)));
    const fontOk = await page.evaluate(() => document.fonts.check('16px "Readex Pro"') && document.fonts.check('700 16px "Readex Pro"', "ا"));
    debug.push("readex pro loaded " + fontOk);
    if (!fontOk) throw new Error("Readex Pro did not load (woff2 path or @font-face broken)");
    for (const langRound of ["ar", "en"]) {
      if (langRound === "en") { await page.click("#langbtn"); await sleep(400); }
      // collapsed by default: no leaf button is in the DOM before its branch is pressed
      if (langRound === "ar") {
        const hidden = await page.evaluate(() => !document.querySelector('.tbtn[data-node="books"]') && !document.querySelector('.tbtn[data-node="onboard"]'));
        debug.push("collapsed by default " + hidden);
        if (!hidden) throw new Error("tree leaves are visible before any branch is pressed");
        await page.screenshot({ path: OUT + "/tree-collapsed-ar.png" });
      }
      for (const br of BRANCHES) {
        // idempotent: expand only when collapsed (state persists across the language switch)
        const state = await page.evaluate((id) => {
          const b = document.querySelector('.tbtn[data-node="' + id + '"]');
          if (!b) return "missing";
          const open = b.querySelector(".caret") && b.querySelector(".caret").textContent === "\u25BE";
          if (!open) { b.click(); return "opened"; }
          return "already";
        }, br);
        if (state === "missing") throw new Error("branch button missing: " + br);
        await sleep(250);
        if (langRound === "ar" && state === "opened") await page.screenshot({ path: OUT + "/expand-" + br + "-ar.png" });
      }
      if (langRound === "ar") {
        const shown = await page.evaluate(() => !!document.querySelector('.tbtn[data-node="mservice"]') && !!document.querySelector('.tbtn[data-node="onboard"]'));
        debug.push("branches expanded " + shown);
        if (!shown) throw new Error("pressing a branch did not reveal its children");
      }
      for (const node of NODES) {
        const ok = await page.evaluate((id) => {
          const b = document.querySelector('.tbtn[data-node="' + id + '"]');
          if (!b) return false; b.click(); return true;
        }, node);
        if (!ok) throw new Error("tree button missing for node " + node);
        await sleep(350);
        const name = node + "-" + langRound;
        await page.screenshot({ path: OUT + "/" + name + ".png" });
        const txt = await page.evaluate(() => document.querySelector(".main").innerText);
        debug.push(name + " text: " + txt.replace(/\n/g, " | ").slice(0, 240));
        if (langRound === "ar") {
          const checks = CHECKS[node] || [];
          for (const re of checks) if (!re.test(txt)) throw new Error(node + " panel did not show its demo content (" + re + ")");
        }
      }
      if (langRound === "en") await page.click("#langbtn");
    }
  } catch (e) { failed = e; }
  debug.push(failed ? "FAILED " + failed.message : "OK all panels rendered");
  fs.writeFileSync(OUT + "/debug.txt", debug.join("\n") + "\n");
  await browser.close();
  if (failed) { console.error(failed); process.exit(1); }
})();
