const test = require("node:test");
const assert = require("node:assert");
const M = require("../../public/js/model.js");
const I = require("../../public/js/i18n.js");
const DATA = require("../../public/js/demo.js");

test("tree matches the owner's sketch + Hamza's 2026-12-10 equipment direction", () => {
  const tree = M.treeFor(DATA);
  const root = tree[0];
  assert.strictEqual(root.id, "root");
  assert.deepStrictEqual(root.children.map((n) => n.id), ["fleet", "equipment", "crew", "location", "status", "type", "mr"]);
  // Equipment lists each individual equipment directly (Hamza 1:29 PM)
  const eq = root.children[1];
  assert.strictEqual(eq.children.length, DATA.equipment.length);
  eq.children.forEach((item, i) => {
    assert.strictEqual(item.id, "eq:" + i);
    assert.strictEqual(item.raw, DATA.equipment[i].name, "equipment label is the stored name");
    assert.deepStrictEqual(item.children.map((n) => n.id), ["eqbm:" + i, "eqparts:" + i, "eqpms:" + i]);
    assert.deepStrictEqual(item.children[0].children.map((n) => n.id), ["eqbm:" + i + ":service", "eqbm:" + i + ":parts", "eqbm:" + i + ":operation"]);
    assert.deepStrictEqual(item.children[2].children.map((n) => n.id), ["eqsheets:" + i, "eqsched:" + i]);
  });
  assert.deepStrictEqual(root.children[2].children.map((n) => n.id), ["onboard", "offrig"]);
  const leaves = M.leaves(tree);
  // per rig: 6 empty equipment-category leaves + onboard/offrig + location/status/type + mr
  assert.strictEqual(leaves.length, DATA.equipment.length * 6 + 6 + DATA.rigs.length * 12);
  ["onboard", "offrig", "location", "status", "type", "mr"].forEach((id) => assert.ok(leaves.includes(id)));
});

test("diagram layout: only the root at first, children appear when a branch is pressed", () => {
  const tree = M.treeFor(DATA);
  const first = M.layout({}, M.DG, tree);
  assert.strictEqual(first.nodes.length, 1);
  assert.strictEqual(first.paths.length, 0);
  assert.strictEqual(first.nodes[0].id, "root");

  const open = M.layout({ root: true }, M.DG, tree);
  assert.deepStrictEqual(open.nodes.map((n) => n.id), ["root", "fleet", "equipment", "crew", "location", "status", "type", "mr"]);
  assert.strictEqual(open.paths.length, 7);
  const byId = Object.fromEntries(open.nodes.map((n) => [n.id, n]));
  assert.ok(byId.equipment.x > byId.root.x);
  assert.strictEqual(byId.root.y, (byId.fleet.y + byId.mr.y) / 2);

  // full expansion: root + 6 + 4 items + 4x3 + 4x3 kinds + 4x2 pms leaves + 2 crew
  const full = M.layout({ root: true, equipment: true, crew: true, "eq:0": true, "eq:1": true, "eq:2": true, "eq:3": true, "eqbm:0": true, "eqbm:1": true, "eqbm:2": true, "eqbm:3": true, "eqpms:0": true, "eqpms:1": true, "eqpms:2": true, "eqpms:3": true }, M.DG, tree);
  assert.strictEqual(full.nodes.length, 46);
  assert.strictEqual(full.paths.length, 45);
  const f = Object.fromEntries(full.nodes.map((n) => [n.id, n]));
  assert.strictEqual(f.equipment.y, (f["eq:0"].y + f["eq:3"].y) / 2);
  assert.strictEqual(f["eqpms:0"].y, (f["eqsheets:0"].y + f["eqsched:0"].y) / 2);
  // per-depth widths: the full-phrase columns are wider so labels fit on two lines
  assert.strictEqual(f["eqpms:0"].w, 250);
  assert.strictEqual(f["eqsheets:0"].w, 220);
  assert.strictEqual(f.equipment.w, 170);
  // every path is an elbow connector between two visible nodes
  full.paths.forEach((p) => assert.match(p.d, /^M [\d.]+ [\d.]+ H [\d.]+ V [\d.]+ H [\d.]+$/));

  // phones use the compact geometry: strictly narrower, same node set
  const compact = M.layout({ root: true, equipment: true, "eq:0": true, "eqbm:0": true }, M.DG_COMPACT, tree);
  const desktopSame = M.layout({ root: true, equipment: true, "eq:0": true, "eqbm:0": true }, M.DG, tree);
  assert.strictEqual(compact.nodes.length, desktopSame.nodes.length);
  assert.ok(compact.width < desktopSame.width);
});

test("equipment demo data: every item has manuals of each kind, parts, sheets and a schedule", () => {
  assert.strictEqual(DATA.equipment.length, 4);
  const kinds = new Set(["Service", "Parts", "Operation"]);
  DATA.manuals.forEach((m) => assert.ok(kinds.has(m.kind), "bad kind " + m.kind));
  for (const e of DATA.equipment) {
    const mine = DATA.manuals.filter((m) => m.eq === e.id).map((m) => m.kind);
    assert.ok(mine.includes("Service") && mine.includes("Parts") && mine.includes("Operation"), e.id + " misses a kind");
    assert.ok(DATA.parts.filter((x) => x.eq === e.id).length >= 2, e.id + " parts");
    assert.strictEqual(DATA.sheets.filter((x) => x.eq === e.id).length, 2, e.id + " sheets");
    assert.strictEqual(DATA.sched.filter((x) => x.eq === e.id).length, 2, e.id + " schedule");
  }
  assert.strictEqual(M.countFor(DATA, "equipment"), 4);
  assert.strictEqual(M.countFor(DATA, "eq:0"), DATA.manuals.filter((m) => m.eq === "EQ-1").length + DATA.parts.filter((x) => x.eq === "EQ-1").length + 4);
  assert.strictEqual(M.countFor(DATA, "eqbm:0"), DATA.manuals.filter((m) => m.eq === "EQ-1").length);
  assert.strictEqual(M.countFor(DATA, "eqbm:0:service"), DATA.manuals.filter((m) => m.eq === "EQ-1" && m.kind === "Service").length);
  assert.strictEqual(M.countFor(DATA, "eqpms:0"), 4);
  assert.strictEqual(M.countFor(DATA, "eqsheets:0"), 2);
  assert.strictEqual(M.countFor(DATA, "eqsched:0"), 2);
  assert.strictEqual(M.countFor(DATA, "eqparts:1"), DATA.parts.filter((x) => x.eq === "EQ-2").length);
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
  assert.strictEqual(M.countFor(DATA, "mr"), DATA.mr.length);
  for (const key of ["location", "status", "type"]) {
    const sum = M.groupBy(DATA.rigs, key).reduce((a, g) => a + g.items.length, 0);
    assert.strictEqual(sum, 12, key + " groups must cover every rig");
  }
});

test("panel rows and heads align", () => {
  const t = (k) => I.t("en", k);
  for (const p of ["eqbm:0:service", "eqbm:1:parts", "eqbm:2:operation", "eqparts:0", "eqsheets:1", "eqsched:2", "offrig", "mr"]) {
    const rows = M.panelRows(DATA, p, t);
    assert.ok(rows.length > 0, p + " rows");
    const head = M.panelHead(p, t);
    assert.strictEqual(head.length, rows[0].length, p + " head/row width");
  }
});

test("i18n: ar and en key parity, no empty strings, no PMS abbreviation in labels", () => {
  const ar = Object.keys(I.STR.ar).sort();
  const en = Object.keys(I.STR.en).sort();
  assert.deepStrictEqual(ar, en);
  ar.forEach((k) => {
    assert.ok(I.STR.ar[k].trim().length > 0, "ar " + k);
    assert.ok(I.STR.en[k].trim().length > 0, "en " + k);
  });
  // Hamza: all three are shortened to PMS, so write the full phrase, never PMS
  ["tree.eqpms", "tree.eqsheets", "tree.eqsched"].forEach((k) => {
    assert.ok(I.STR.en[k].startsWith("Preventative maintenance"), k + " must be the full phrase");
    assert.ok(!/\bPMS\b/.test(I.STR.en[k]) && !I.STR.ar[k].includes("PMS"), k + " must not say PMS");
  });
});

test("i18n: every demo status and type has a translated label", () => {
  DATA.rigs.forEach((r) => {
    assert.notStrictEqual(I.t("ar", "status." + r.status), "status." + r.status);
    assert.notStrictEqual(I.t("ar", "type." + r.type), "type." + r.type);
  });
});


test("all 12 rigs open independently without attaching shared sample equipment to any rig", () => {
  const tree = M.treeFor(DATA);
  const expanded = M.layout({ root: true, fleet: true }, M.DG, tree);
  assert.deepStrictEqual(expanded.nodes.filter(n => n.id.startsWith("rig:")).map(n => n.raw), DATA.rigs.map(r => r.id));
  for (const [i, rig] of DATA.rigs.entries()) {
    const panel = "rig-equipment:" + i;
    const open = M.layout({ root: true, fleet: true, ["rig:" + i]: true }, M.DG_COMPACT, tree);
    assert.ok(open.paths.some(e => e.from === "rig:" + i && e.to === panel), rig.id);
    assert.strictEqual(M.countFor(DATA, panel), 0);
  }
  const scoped = { ...DATA, equipment: DATA.equipment.map((e, i) => i ? e : { ...e, rig: DATA.rigs[11].id }) };
  const scopedDiagram = M.layout({ root: true, fleet: true, "rig:11": true, "rig-equipment:11": true }, M.DG, M.treeFor(scoped));
  assert.ok(scopedDiagram.paths.some(e => e.from === "rig-equipment:11" && e.to === "eq:0:rig-11"));
  assert.strictEqual(M.countFor(scoped, "rig-equipment:11"), 1);
  assert.strictEqual(M.countFor(scoped, "rig-equipment:0"), 0);
});

test("each rig mirrors the original diagram structure with clearly empty equipment categories", () => {
  const tree = M.treeFor(DATA);
  const fleet = tree[0].children[0];
  fleet.children.forEach((rigNode, i) => {
    assert.deepStrictEqual(rigNode.children.map((n) => n.id),
      ["rig-equipment:" + i, "rig-crew:" + i, "rig-location:" + i, "rig-status:" + i, "rig-type:" + i, "rig-mr:" + i]);
    const eq = rigNode.children[0];
    // same category skeleton as a real equipment item, but no copied sample equipment
    assert.deepStrictEqual(eq.children.map((n) => n.id), ["rqbm:" + i, "rqparts:" + i, "rqpms:" + i]);
    assert.deepStrictEqual(eq.children[0].children.map((n) => n.id),
      ["rqbm:" + i + ":service", "rqbm:" + i + ":parts", "rqbm:" + i + ":operation"]);
    assert.deepStrictEqual(eq.children[2].children.map((n) => n.id), ["rqsheets:" + i, "rqsched:" + i]);
    assert.ok(!JSON.stringify(eq).includes("EQ-"), "no demo equipment inside a rig");
    assert.deepStrictEqual(rigNode.children[1].children.map((n) => n.id), ["rig-onboard:" + i, "rig-offrig:" + i]);
  });
});

test("per-rig crew and maintenance panels come from that rig's own demo records", () => {
  const t = (k) => I.t("en", k);
  DATA.rigs.forEach((r, i) => {
    const on = DATA.crew.filter((c) => c.rig === r.id && c.status === "On board");
    const off = DATA.crew.filter((c) => c.rig === r.id && c.status === "Off rig");
    assert.strictEqual(M.countFor(DATA, "rig-onboard:" + i), on.length);
    assert.strictEqual(M.countFor(DATA, "rig-offrig:" + i), off.length);
    assert.strictEqual(M.countFor(DATA, "rig-crew:" + i), on.length + off.length);
    assert.strictEqual(M.countFor(DATA, "rig-mr:" + i), DATA.mr.filter((m) => m.rig === r.id).length);
    for (const panel of ["rig-onboard:" + i, "rig-offrig:" + i, "rig-mr:" + i]) {
      const rows = M.panelRows(DATA, panel, t);
      assert.strictEqual(rows.length, M.countFor(DATA, panel), panel);
      if (rows.length) assert.strictEqual(M.panelHead(panel, t).length, rows[0].length, panel + " head/row width");
    }
  });
  assert.ok(DATA.rigs.some((r, i) => M.countFor(DATA, "rig-onboard:" + i) > 0), "some rig has crew on board");
  assert.ok(DATA.rigs.some((r, i) => M.countFor(DATA, "rig-mr:" + i) > 0), "some rig has maintenance records");
});
