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
  "eqbm:0:service": [/دليل صيانة/],
  "eqbm:0:parts": [/كتالوج قطع/],
  "eqbm:0:operation": [/دليل تشغيل/],
  "eqparts:0": [/فلتر هيدروليكي|حلقة إحكام|سير ناقل|مستشعر ضغط/],
  "eqsheets:0": [/نموذج فحص|نموذج صيانة/],
  "eqsched:0": [/فحص عام|تشحيم/],
  onboard: [/أحمد المبروك/],
  offrig: [/علي القمودي|خارج الحفار|Off rig/],
  location: [/North Field|West Desert/],
  status: [/عاملة|Operating/],
  type: [/بري|Land/],
  mr: [/إصلاح مضخة|MR|سجل/]
};
const LEAVES = ["root", "eqbm:0:service", "eqbm:0:parts", "eqbm:0:operation", "eqparts:0", "eqsheets:0", "eqsched:0", "onboard", "offrig", "location", "status", "type", "mr"];
// branch id -> a child that proves it opened
const BRANCHES = [["root", "equipment"], ["equipment", "eq:0"], ["eq:0", "eqbm:0"], ["eqbm:0", "eqbm:0:service"], ["eqpms:0", "eqsheets:0"], ["crew", "onboard"]];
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
        const txt = await page.evaluate(() => document.querySelector(".main").innerText);
        debug.push(name + " text: " + txt.replace(/\n/g, " | ").slice(0, 240));
        if (langRound === "ar") {
          const checks = CHECKS[node] || [];
          for (const re of checks) if (!re.test(txt)) throw new Error(node + " panel did not show its demo content (" + re + ")");
        }
      }
      if (langRound === "en") await page.click("#langbtn");
    }
    // MOBILE PASS: 390x844 with real touch. The measured bug was children cut off past the
    // right edge in RTL; every node must be reachable by sideways scroll and tappable.
    const mob = await browser.newPage();
    await mob.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    mob.on("pageerror", (e) => debug.push("mob pageerror " + e.message));
    await mob.goto(BASE + "/index.html", { waitUntil: "networkidle2" });
    await mob.waitForSelector(".dg-node", { timeout: 20000 });
    await sleep(500);
    const tapNode = async (id) => {
      const pt = await mob.evaluate((n) => {
        const b = document.querySelector('.dg-node[data-node="' + n + '"]');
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
    await tapNode("equipment");
    // swipe cue appears once children sit past the edge (the equipment path overflows a 390px phone)
    const cueOn = await mob.evaluate(() => !document.getElementById("dgcue").hidden);
    debug.push("mobile swipe cue after opening equipment " + cueOn);
    if (!cueOn) throw new Error("mobile: swipe cue missing while the diagram overflows");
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
    await tapNode("eq:0");
    await tapNode("eqbm:0");
    await mob.screenshot({ path: OUT + "/mob-open-manuals-ar.png" });
    await tapNode("eqbm:0:service");
    const mobTxt = await mob.evaluate(() => document.querySelector(".main").innerText);
    if (!/دليل صيانة/.test(mobTxt)) throw new Error("mobile: service manuals panel did not open after the full touch path");
    const cueOff = await mob.evaluate(() => document.getElementById("dgcue").hidden);
    debug.push("mobile swipe cue hidden at the end " + cueOff);
    if (!cueOff) throw new Error("mobile: swipe cue still showing after scrolling to the end");
    await mob.screenshot({ path: OUT + "/mob-mservice-ar.png" });
    // English on the phone too
    await mob.tap("#langbtn");
    await sleep(400);
    const enLabel = await mob.evaluate(() => document.querySelector('.dg-node[data-node="eqbm:0"] .dg-label') && document.querySelector('.dg-node[data-node="eqbm:0"] .dg-label').textContent);
    if (enLabel !== "Books and manuals") throw new Error("mobile: English labels broken (got " + enLabel + ")");
    const labelFitEn = await mob.evaluate(() => {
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
    debug.push("mobile en labels spilling: " + (labelFitEn.length ? labelFitEn.join(",") : "none"));
    if (labelFitEn.length) throw new Error("mobile: English labels spill out of their nodes: " + labelFitEn.join(","));
    await mob.screenshot({ path: OUT + "/mob-open-en.png" });
    await mob.close();
    debug.push("mobile touch path root > equipment > item > books and manuals > service OK in ar and en");
  } catch (e) { failed = e; }
  debug.push(failed ? "FAILED " + failed.message : "OK diagram and all panels rendered");
  fs.writeFileSync(OUT + "/debug.txt", debug.join("\n") + "\n");
  await browser.close();
  if (failed) { console.error(failed); process.exit(1); }
})();
