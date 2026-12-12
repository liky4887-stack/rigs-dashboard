// Data-layer tests with a recording mock client: proves the exact payload shapes the
// site sends to Supabase (add vs edit, change-log row with the typed reason) and the
// DB -> app-data mapping, without touching a live project. SQL-level access denial is
// proven separately against real Postgres in tests/sql/verify-schema.mjs.
const test = require("node:test");
const assert = require("node:assert");
const DB = require("../../public/js/db.js");

function mockClient() {
  const calls = [];
  let nextId = 100;
  const ok = (data) => Promise.resolve({ data, error: null });
  return {
    calls,
    from: () => ({ select: () => ok([]) }),
    rpc: (fn, args) => {
      calls.push({ fn, args });
      return ok({ ...args.p_payload, id: args.p_id || String(nextId++) });
    }
  };
}

test("saveRow: add calls save_record once with p_id null (record + reason are one server transaction)", async () => {
  const c = mockClient();
  await DB.saveRow(c, "crew", { rig: "RD-1", name: "سالم بوزيد", position: "رئيس طاقم", status: "On board" },
    { reason: "أول إدخال فعلي" });
  assert.strictEqual(c.calls.length, 1); // no separate client-side audit call
  assert.strictEqual(c.calls[0].fn, "save_record");
  assert.strictEqual(c.calls[0].args.p_table, "crew");
  assert.deepStrictEqual(c.calls[0].args.p_payload, { rig: "RD-1", name: "سالم بوزيد", position: "رئيس طاقم", status: "On board" });
  assert.strictEqual(c.calls[0].args.p_id, null);
  assert.strictEqual(c.calls[0].args.p_reason, "أول إدخال فعلي");
});

test("saveRow: edit passes the id as p_id and never sends created_at/updated_at", async () => {
  const c = mockClient();
  await DB.saveRow(c, "rigs", { id: "RD-2", type: "Land", status: null, location: "North Field", created_at: "x", updated_at: "y" },
    { reason: "" });
  assert.strictEqual(c.calls[0].args.p_id, "RD-2");
  assert.deepStrictEqual(c.calls[0].args.p_payload, { type: "Land", status: null, location: "North Field" });
  assert.strictEqual(c.calls[0].args.p_reason, null); // empty reason stored as null
});

test("saveRow: empty strings become null (staged fill stays nullable)", async () => {
  const c = mockClient();
  await DB.saveRow(c, "parts", { eq: "uuid-1", part: "Seal kit", qty: null, title: "" }, {});
  assert.strictEqual(c.calls[0].args.p_payload.qty, null);
  assert.strictEqual(c.calls[0].args.p_payload.title, null);
});

test("toAppData maps DB rows to the shape the model consumes", () => {
  const d = DB.toAppData({
    rigs: [{ id: "RD-1", type: null, status: "Operating", location: null }],
    crew: [{ id: "u1", rig: "RD-1", name: "A", position: "P", status: "On board" }],
    equipment: [{ id: "u2", rig: "RD-1", name: "مضخة" }],
    sched: [{ id: "u3", eq: "u2", task: "T", interval_hours: 500, last: null, next: "2026-01-01" }],
    manuals: [], parts: [], sheets: [], mr: []
  });
  assert.strictEqual(d.rigs[0].type, null);
  assert.strictEqual(d.crew[0].rig, "RD-1");
  assert.strictEqual(d.equipment[0].id, "u2");
  assert.strictEqual(d.sched[0].interval, 500);
});

test("configured: only with both URL and key", () => {
  assert.strictEqual(DB.configured({ supabaseUrl: "", supabaseAnonKey: "" }), false);
  assert.strictEqual(DB.configured({ supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "k" }), true);
});

test("empty shells: no count badges on unset rig fields", () => {
  const M = require("../../public/js/model.js");
  const E = require("./empty.js");
  assert.strictEqual(M.countFor(E, "rig-location:0"), 0);
  assert.strictEqual(M.countFor(E, "rig-status:0"), 0);
  assert.strictEqual(M.countFor(E, "rig-type:0"), 0);
  assert.strictEqual(M.countFor(E, "root"), 12);
});

test("model reads mapped Supabase data unchanged", () => {
  const M = require("../../public/js/model.js");
  const d = DB.toAppData({
    rigs: [{ id: "RD-1", type: "Land", status: "Operating", location: "F" }],
    crew: [{ id: "u1", rig: "RD-1", name: "A", position: "P", status: "On board" }],
    equipment: [{ id: "u2", rig: "RD-1", name: "مضخة الطين 1" }],
    manuals: [{ id: "u3", eq: "u2", kind: "Service", title: "دليل", rev: "1", updated: null }],
    parts: [], sheets: [], sched: [], mr: []
  });
  const tree = M.treeFor(d);
  assert.strictEqual(tree[0].children.length, 1);
  // real equipment renders instead of the empty rq* templates
  const eq = tree[0].children[0].children[0];
  assert.strictEqual(eq.children[0].raw, "مضخة الطين 1");
  assert.strictEqual(M.countFor(d, "rig-onboard:0"), 1);
  assert.deepStrictEqual(M.panelRecords(d, "eqbm:0:service").map((r) => r.id), ["u3"]);
});

test("toAppData: rigs come out in deterministic natural order, equipment by name (panel indexes must not move on refetch)", () => {
  const d = DB.toAppData({
    rigs: [{ id: "RD-10" }, { id: "RD-2" }, { id: "RD-1" }],
    equipment: [{ id: "u2", rig: "RD-1", name: "Pump 10" }, { id: "u1", rig: "RD-1", name: "Pump 2" }]
  });
  assert.deepStrictEqual(d.rigs.map((r) => r.id), ["RD-1", "RD-2", "RD-10"]);
  assert.deepStrictEqual(d.equipment.map((e) => e.name), ["Pump 2", "Pump 10"]);
});

test("fetchAll: 2,041 shuffled fixture rows, stable 999-row pages and a lower API cap, no skipped or repeated IDs", async () => {
  const fixtures = Array.from({ length: 2041 }, (_, n) => ({ id: String(n).padStart(4, "0"), name: "Synthetic" })).reverse();
  for (const cap of [1000, 300]) {
    const sizes = [];
    const c = { from(table) { return { select() {
      let cursor = null;
      const q = {
        order(key, options) { assert.equal(key, "id"); assert.equal(options.ascending, true); return q; },
        limit(n) { assert.equal(n, 999); return q; },
        gt(key, id) { assert.equal(key, "id"); cursor = id; return q; },
        then(fn) {
          const rows = (table === "crew" ? fixtures : []).filter(r => cursor === null || r.id > cursor).sort((a, b) => a.id < b.id ? -1 : 1).slice(0, Math.min(cap, 999));
          if (table === "crew") sizes.push(rows.length);
          return Promise.resolve({ data: rows }).then(fn);
        }
      };
      return q;
    } }; } };
    const result = await DB.fetchAll(c);
    assert.deepEqual(result.crew.map(r => r.id), fixtures.map(r => r.id).reverse());
    assert.equal(new Set(result.crew.map(r => r.id)).size, 2041);
    assert.equal(sizes.at(-1), 0);
    assert.equal(Math.max(...sizes), Math.min(cap, 999));
  }
});

test("archive interface is compatible with existing deployments and hides archived rows", async () => {
  const d = DB.toAppData({ equip_items: [
    { id: "legacy" }, { id: "ready", archived_at: null }, { id: "hidden", archived_at: "2026-12-12T00:00:00Z" }
  ] });
  assert.deepEqual(d.equipItems.map(x => [x.id, x.archiveSupported]), [["legacy", false], ["ready", true]]);
  const c = mockClient();
  await DB.archiveEquipmentItem(c, "item-1", "Audit reason");
  assert.deepEqual(c.calls, [{ fn: "archive_equipment_item", args: { p_id: "item-1", p_reason: "Audit reason" } }]);
});

test("profiles use the requested source ID and fail closed on non-schema errors", async () => {
  const observed = [];
  function reader(result) {
    return { from(table) { observed.push(table); return { select() { return { eq(key,id) { observed.push(key,id); return Promise.resolve(result); } }; } }; } };
  }
  assert.deepEqual(await DB.loadAssetProfile(reader({data:[{id:"profile"}]}),"equipment","legacy-id"),{enabled:true,profile:{id:"profile"}});
  assert.deepEqual(observed,["asset_profiles","equipment_id","legacy-id"]);
  assert.deepEqual(await DB.loadAssetProfile(reader({error:{code:"PGRST205"}}),"equip_items","existing"),{enabled:false});
  await assert.rejects(DB.loadAssetProfile(reader({error:{code:"42501"}}),"equip_items","existing"), e=>e.code==="42501");
});
