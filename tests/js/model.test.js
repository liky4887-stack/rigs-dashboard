const test = require("node:test");
const assert = require("node:assert");
const M = require("../../public/js/model.js");
const I = require("../../public/js/i18n.js");
const DATA = require("../../public/js/demo.js");

test("tree matches the owner's sketch order exactly", () => {
  const root = M.TREE[0];
  assert.strictEqual(root.id, "root");
  assert.deepStrictEqual(root.children.map((n) => n.id), ["equipment", "crew", "location", "status", "type", "mr"]);
  assert.deepStrictEqual(root.children[0].children.map((n) => n.id), ["books", "parts", "pms"]);
  assert.deepStrictEqual(root.children[1].children.map((n) => n.id), ["onboard", "offrig"]);
  assert.deepStrictEqual(M.leaves(), ["books", "parts", "pms", "onboard", "offrig", "location", "status", "type", "mr"]);
});

test("demo data: 12 rigs, every crew member has a home rig, split by status", () => {
  assert.strictEqual(DATA.rigs.length, 12);
  const ids = new Set(DATA.rigs.map((r) => r.id));
  DATA.crew.forEach((c) => {
    assert.ok(ids.has(c.rig), "crew rig must be a real rig: " + JSON.stringify(c));
    assert.ok(["On board", "Off rig"].includes(c.status));
  });
  assert.ok(M.crewOn(DATA.crew).length > 0);
  assert.ok(M.crewOff(DATA.crew).length > 0);
  assert.strictEqual(M.crewOn(DATA.crew).length + M.crewOff(DATA.crew).length, DATA.crew.length);
});

test("counts: root=12, leaves match their datasets, groups cover all rigs", () => {
  assert.strictEqual(M.countFor(DATA, "root"), 12);
  assert.strictEqual(M.countFor(DATA, "books"), DATA.books.length);
  assert.strictEqual(M.countFor(DATA, "parts"), DATA.parts.length);
  assert.strictEqual(M.countFor(DATA, "pms"), DATA.pms.length);
  assert.strictEqual(M.countFor(DATA, "mr"), DATA.mr.length);
  for (const key of ["location", "status", "type"]) {
    const sum = M.groupBy(DATA.rigs, key).reduce((a, g) => a + g.items.length, 0);
    assert.strictEqual(sum, 12, key + " groups must cover every rig");
  }
});

test("panel rows and heads align", () => {
  const t = (k) => I.t("en", k);
  for (const p of ["books", "parts", "pms", "offrig", "mr"]) {
    const rows = M.panelRows(DATA, p, t);
    assert.ok(rows.length > 0, p + " rows");
    const head = M.panelHead(p, t);
    assert.strictEqual(head.length, rows[0].length, p + " head/row width");
  }
});

test("i18n: ar and en key parity, no empty strings", () => {
  const ar = Object.keys(I.STR.ar).sort();
  const en = Object.keys(I.STR.en).sort();
  assert.deepStrictEqual(ar, en);
  ar.forEach((k) => {
    assert.ok(I.STR.ar[k].trim().length > 0, "ar " + k);
    assert.ok(I.STR.en[k].trim().length > 0, "en " + k);
  });
});

test("i18n: every demo status and type has a translated label", () => {
  DATA.rigs.forEach((r) => {
    assert.notStrictEqual(I.t("ar", "status." + r.status), "status." + r.status);
    assert.notStrictEqual(I.t("ar", "type." + r.type), "type." + r.type);
  });
});
