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
const LEAVES = ["root", "books", "parts", "pms", "mservice", "mparts", "moperation", "onboard", "offrig", "location", "status", "type", "mr"];
// branch id -> a child that proves it opened
const BRANCHES = [["root", "equipment"], ["equipment", "manuals"], ["manuals", "mservice"], ["crew", "onboard"]];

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
    await page.goto(BASE + "/index.html", { waitUntil: "networkidle2" });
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
        if (langRound === "ar") await page.screenshot({ path: OUT + "/diagram-open-" + br + "-ar.png" });
      }
      for (const node of LEAVES) {
        await clickNode(node);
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
  debug.push(failed ? "FAILED " + failed.message : "OK diagram and all panels rendered");
  fs.writeFileSync(OUT + "/debug.txt", debug.join("\n") + "\n");
  await browser.close();
  if (failed) { console.error(failed); process.exit(1); }
})();
