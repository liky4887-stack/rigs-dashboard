/* Supabase data layer for the rigs dashboard. Loaded always, used only when
   public/js/config.js carries a Project URL + anon key. The vendored supabase-js
   bundle (public/js/vendor/supabase.umd.js) is fetched on demand so template-mode
   visitors never download it. Pure mapping functions are exported for node tests;
   the browser path is exercised through the mock client seam (window.RigDbMock),
   which the CI screenshot helper uses. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RigDb = factory();
})(typeof self !== "undefined" ? self : this, function () {
  // Content hash of public/js/vendor/supabase.umd.js; tests/python/test_frontend.py
  // fails the build if the file changes without this string being refreshed.
  var VENDOR_URL = "public/js/vendor/supabase.umd.js?v=7e292638db9d";

  var TABLES = ["rigs", "crew", "equipment", "manuals", "parts", "sheets", "sched", "mr"];

  function configured(cfg) {
    cfg = cfg || (typeof window !== "undefined" ? window.RigConfig : null);
    if (typeof window !== "undefined" && window.RigDbMock) return true;
    return !!(cfg && cfg.supabaseUrl && cfg.supabaseAnonKey);
  }

  function ensureVendor() {
    if (typeof window === "undefined") return Promise.reject(new Error("browser only"));
    if (window.supabase || window.RigDbMock) return Promise.resolve();
    if (ensureVendor._p) return ensureVendor._p;
    ensureVendor._p = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = VENDOR_URL;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("vendor load failed")); };
      document.head.appendChild(s);
    });
    return ensureVendor._p;
  }

  function createClient() {
    if (window.RigDbMock) return window.RigDbMock;
    var cfg = window.RigConfig || {};
    return window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  }

  // DB rows -> the plain data object the model and panels already consume.
  // rig is the rig id text on crew/equipment/mr; eq is the equipment uuid on the
  // equipment child tables. Nulls stay null: unset fields render as "not set".
  function toAppData(t) {
    return {
      rigs: (t.rigs || []).map(function (r) { return { id: r.id, type: r.type, status: r.status, location: r.location }; }),
      crew: (t.crew || []).map(function (c) { return { id: c.id, rig: c.rig, name: c.name, position: c.position, status: c.status }; }),
      equipment: (t.equipment || []).map(function (e) { return { id: e.id, rig: e.rig, name: e.name }; }),
      manuals: (t.manuals || []).map(function (m) { return { id: m.id, eq: m.eq, kind: m.kind, title: m.title, rev: m.rev, updated: m.updated }; }),
      parts: (t.parts || []).map(function (x) { return { id: x.id, eq: x.eq, part: x.part, qty: x.qty }; }),
      sheets: (t.sheets || []).map(function (x) { return { id: x.id, eq: x.eq, title: x.title, rev: x.rev, updated: x.updated }; }),
      sched: (t.sched || []).map(function (x) { return { id: x.id, eq: x.eq, task: x.task, interval: x.interval_hours, last: x.last, next: x.next }; }),
      mr: (t.mr || []).map(function (m) { return { id: m.id, rig: m.rig, date: m.date, item: m.item, text: m.text }; })
    };
  }

  function fetchAll(client) {
    var out = {};
    return TABLES.reduce(function (p, table) {
      return p.then(function () {
        return client.from(table).select("*").then(function (res) {
          if (res.error) throw res.error;
          out[table] = res.data || [];
        });
      });
    }, Promise.resolve()).then(function () { return toAppData(out); });
  }

  // Add or edit one row through the save_record RPC: the record write and its
  // audited reason are ONE transaction server-side, and the audit actor comes
  // from the login token, never from the client.
  function saveRow(client, table, row, meta) {
    meta = meta || {};
    return client.rpc("save_record", {
      p_table: table,
      p_payload: stripKeys(row),
      p_id: row.id != null ? String(row.id) : null,
      p_reason: meta.reason || null
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function deleteRow(client, table, id, reason) {
    return client.rpc("delete_record", { p_table: table, p_id: id, p_reason: reason || null }).then(function (res) {
      if (res.error) throw res.error;
    });
  }

  function stripKeys(row) {
    var out = {};
    Object.keys(row).forEach(function (k) {
      if (k === "id" || k === "created_at" || k === "updated_at") return;
      if (row[k] === "" ) out[k] = null; else out[k] = row[k];
    });
    return out;
  }

  return { TABLES: TABLES, VENDOR_URL: VENDOR_URL, configured: configured, ensureVendor: ensureVendor, createClient: createClient, toAppData: toAppData, fetchAll: fetchAll, saveRow: saveRow, deleteRow: deleteRow };
});
