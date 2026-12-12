const test = require("node:test");
const assert = require("node:assert");
const M = require("../../public/js/model.js");
const I = require("../../public/js/i18n.js");
const DATA = require("./fixtures.js");

test("tree: the root holds the 12 rigs, each with its own complete record (his 2026-12-10 15:30 voice)", () => {
  const tree = M.treeFor(DATA);
  const root = tree[0];
  assert.strictEqual(root.id, "root");
  assert.deepStrictEqual(root.children.map((n) => n.id), DATA.rigs.map((r, i) => "rig:" + i));
  root.children.forEach((rigNode, i) => {
    assert.strictEqual(rigNode.raw, DATA.rigs[i].id);
    assert.deepStrictEqual(rigNode.children.map((n) => n.id),
      ["rig-equipment:" + i, "rig-crew:" + i, "rig-location:" + i, "rig-status:" + i, "rig-type:" + i, "rig-mr:" + i]);
  });
  // nothing is split out at fleet level any more
  const ids = JSON.stringify(root.children.map((n) => n.id));
  ["fleet", "equipment", "crew", "location", "status", "type", "mr"].forEach((id) => assert.ok(!ids.includes('"' + id + '"'), id));
  const leaves = M.leaves(tree);
  // per rig: 6 empty equipment-category leaves + onboard/offrig + location/status/type + mr
  assert.strictEqual(leaves.length, DATA.rigs.length * 12 + 3);
  ["rig-onboard:0", "rig-offrig:0", "rig-location:11", "rig-mr:11", "rqbm:0:service", "rqsheets:3", "rqsched:3"].forEach((id) => assert.ok(leaves.includes(id), id));
});

test("diagram layout: only the root at first, rigs appear when it is pressed", () => {
  const tree = M.treeFor(DATA);
  const first = M.layout({}, M.DG, tree);
  assert.strictEqual(first.nodes.length, 1);
  assert.strictEqual(first.paths.length, 0);
  assert.strictEqual(first.nodes[0].id, "root");

  const open = M.layout({ root: true }, M.DG, tree);
  assert.deepStrictEqual(open.nodes.map((n) => n.id), ["root", ...DATA.rigs.map((r, i) => "rig:" + i)]);
  assert.strictEqual(open.paths.length, 12);
  const byId = Object.fromEntries(open.nodes.map((n) => [n.id, n]));
  assert.ok(byId["rig:0"].x > byId.root.x);
  assert.strictEqual(byId.root.y, (byId["rig:0"].y + byId["rig:11"].y) / 2);

  // one rig record fully opened: sections, categories and kinds
  const full = M.layout({ root: true, "rig:0": true, "rig-equipment:0": true, "rqbm:0": true, "rqpms:0": true, "rig-crew:0": true }, M.DG, tree);
  assert.strictEqual(full.nodes.length, 1 + 12 + 6 + 3 + 3 + 2 + 2 + 2);
  assert.strictEqual(full.paths.length, full.nodes.length - 1);
  const f = Object.fromEntries(full.nodes.map((n) => [n.id, n]));
  assert.strictEqual(f["rig:0"].y, (f["rig-equipment:0"].y + f["rig-mr:0"].y) / 2);
  assert.strictEqual(f["rqpms:0"].y, (f["rqsheets:0"].y + f["rqsched:0"].y) / 2);
  // per-depth widths: the full-phrase columns are wider so labels fit on two lines
  assert.strictEqual(f["rqpms:0"].w, 250);
  assert.strictEqual(f["rqsheets:0"].w, 220);
  assert.strictEqual(f["rig-equipment:0"].w, 170);
  // every path is an elbow connector between two visible nodes
  full.paths.forEach((p) => assert.match(p.d, /^M [\d.]+ [\d.]+ H [\d.]+ V [\d.]+ H [\d.]+$/));

  // phones use the compact geometry: strictly narrower, same node set
  const compact = M.layout({ root: true, "rig:0": true, "rig-equipment:0": true, "rqbm:0": true }, M.DG_COMPACT, tree);
  const desktopSame = M.layout({ root: true, "rig:0": true, "rig-equipment:0": true, "rqbm:0": true }, M.DG, tree);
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
  const expanded = M.layout({ root: true }, M.DG, tree);
  assert.deepStrictEqual(expanded.nodes.filter(n => n.id.startsWith("rig:")).map(n => n.raw), DATA.rigs.map(r => r.id));
  for (const [i, rig] of DATA.rigs.entries()) {
    const panel = "rig-equipment:" + i;
    const open = M.layout({ root: true, ["rig:" + i]: true }, M.DG_COMPACT, tree);
    assert.ok(open.paths.some(e => e.from === "rig:" + i && e.to === panel), rig.id);
    assert.strictEqual(M.countFor(DATA, panel), i === 0 ? 2 : 0);
  }
  const scoped = { ...DATA, equipment: DATA.equipment.map((e, i) => i ? e : { ...e, rig: DATA.rigs[11].id }) };
  const scopedDiagram = M.layout({ root: true, "rig:11": true, "rig-equipment:11": true }, M.DG, M.treeFor(scoped));
  assert.ok(scopedDiagram.paths.some(e => e.from === "rig-equipment:11" && e.to === "eq:" + scoped.equipment[0].id + ":rig-11"));
  assert.strictEqual(M.countFor(scoped, "rig-equipment:11"), 1);
  assert.strictEqual(M.countFor(scoped, "rig-equipment:0"), 2);
});

test("each rig's equipment keeps the original category shape, clearly empty, with no copied samples", () => {
  const tree = M.treeFor(DATA);
  tree[0].children.forEach((rigNode, i) => {
    const eq = rigNode.children[0];
    const lead = i === 0 ? ["eqgrp:0:rig-0", "eqgrp:1:rig-0"] : [];
    assert.deepStrictEqual(eq.children.map((n) => n.id), lead.concat(["rqbm:" + i, "rqparts:" + i, "rqpms:" + i]));
    assert.deepStrictEqual(eq.children[lead.length].children.map((n) => n.id),
      ["rqbm:" + i + ":service", "rqbm:" + i + ":parts", "rqbm:" + i + ":operation"]);
    assert.deepStrictEqual(eq.children[lead.length + 2].children.map((n) => n.id), ["rqsheets:" + i, "rqsched:" + i]);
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

test("flexible categories: a rig's Equipment branch lists each named category with its items as nodes", () => {
  const tree = M.treeFor(DATA);
  const rd1 = tree[0].children[0];
  const eq = rd1.children[0];
  const engines = eq.children.find((n) => n.id === "eqgrp:0:rig-0");
  assert.strictEqual(engines.raw, "محركات"); // stored values stay as entered
  assert.deepStrictEqual(engines.children.map((n) => [n.id, n.raw]),
    [["eqitem:0:rig-0", "Rig Generator 1"], ["eqitem:1:rig-0", "Rig Generator 2"]]);
  const pumps = eq.children.find((n) => n.id === "eqgrp:1:rig-0");
  assert.strictEqual(pumps.raw, "مضخات");
  assert.strictEqual(pumps.children, undefined); // empty category: a node, no fake items
  // No zero badges (empty = missing records, not verified empty); filled category counts its items
  assert.strictEqual(M.countFor(DATA, "eqgrp:0:rig-0"), 2);
  assert.strictEqual(M.countFor(DATA, "eqgrp:1:rig-0"), 0);
});

test("category panels: records, rows and head come from the category's own items, staged nulls pass through", () => {
  const t = (k) => I.t("en", k);
  const recs = M.panelRecords(DATA, "eqgrp:0:rig-0");
  assert.strictEqual(recs.length, 2);
  const rows = M.panelRows(DATA, "eqgrp:0:rig-0", t);
  assert.deepStrictEqual(rows[0], ["Rig Generator 1", "Example Works", "M-100", "SN-1001", "A-01", "1200", I.t("en", "status.Operating")]);
  assert.deepStrictEqual(rows[1], ["Rig Generator 2", null, null, null, null, null, null]); // staged fill
  const head = M.panelHead("eqgrp:0:rig-0", t);
  assert.strictEqual(head.length, rows[0].length);
  // A single item node shows that one record
  assert.deepStrictEqual(M.panelRecords(DATA, "eqitem:1:rig-0").map((x) => x.name), ["Rig Generator 2"]);
});

test('maintenance due status uses explicit approved thresholds and holds uncertain meter readings', () => {
  const model = require('../../public/js/model.js');
  const row={lifecycle:'scheduled',due_date:'2026-02-10',due_hours:30,due_soon_days:2,due_soon_hours:2,trigger_mode:'any'};
  assert.strictEqual(model.pmDueStatus(row,'2026-02-08',20),'soon');
  assert.strictEqual(model.pmDueStatus(row,'2026-02-10',null),'due');
  assert.strictEqual(model.pmDueStatus(row,'2026-02-08',null),'unverified');
  assert.strictEqual(model.pmDueStatus({...row,trigger_mode:'all'},'2026-02-11',null),'unverified');
  assert.strictEqual(model.pmDueStatus({...row,trigger_mode:'all'},'2026-02-11',30),'due');
  assert.strictEqual(model.pmDueStatus({...row,trigger_mode:'all'},'2026-02-11',31),'overdue');
  assert.strictEqual(model.pmDueStatus({...row,lifecycle:'deferred'},'2026-02-11',31),'deferred');
});

test('new equipment branches stay inside their existing category and order the workflow leaves', () => {
 const d={...DATA,equipGroups:[{id:'fixture-group',rig:DATA.rigs[0].id,name:'Fixture',defaultEngines:false}],equipItems:[{grp:'fixture-group',name:'Fixture',archiveSupported:true}]};
 const n=M.treeFor(d)[0].children[0].children[0].children[0].children[0];
 assert.strictEqual(n.id,'eqitem:0:rig-0');
 assert.deepStrictEqual(n.children.map(x=>x.id.split(':')[0]),['item-profile','item-library','item-spares','item-pm']);
 assert.deepStrictEqual(n.children[1].children.map(x=>x.id.split(':')[0]),['item-lib-maintenance','item-lib-parts','item-lib-operation']);
 assert.deepStrictEqual(n.children[3].children.map(x=>x.id.split(':')[0]),['item-pm-templates','item-pm-schedules','item-pm-history']);
});


test("legacy technical workflows keep original tree nodes and stable source identity", () => {
  const example = { ...DATA, equipment: [{ id: "e0000000-0000-0000-0000-000000000001", name: "Legacy fixture", rig: DATA.rigs[0].id }] };
  const legacy = M.treeFor(example)[0].children[0].children[0].children.find(n => n.id.startsWith("eq:"));
  const sid = example.equipment[0].id, end = ':' + sid + ':rig-0';
  assert.deepStrictEqual(legacy.children.map(n => n.id), ['eqbm','eqparts','eqpms'].map(p => p + end));
  assert.deepStrictEqual(legacy.children[0].children.map(n => n.id), ['service','parts','operation'].map(p => 'eqbm:' + sid + ':' + p + ':rig-0'));
  assert.deepStrictEqual(legacy.children[2].children.map(n => n.id), ['eqsheets','eqsched','eqhistory'].map(p => p + end));
  assert.strictEqual(M.equipmentFor(example,'eqhistory'+end).id,sid);
});
