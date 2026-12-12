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

  var TABLES = ["rigs", "crew", "equipment", "manuals", "parts", "sheets", "sched", "mr", "equip_groups", "equip_items"];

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

  // Natural string compare (digit runs compare numerically): RD-2 sorts before
  // RD-10. Panels address rigs and categories by INDEX, so display order must be
  // deterministic or a refetch would silently move the open panel to another rig.
  function natCmp(a, b) {
    var pa = String(a).split(/(\d+)/), pb = String(b).split(/(\d+)/);
    for (var i = 0; i < pa.length && i < pb.length; i++) {
      if (pa[i] === pb[i]) continue;
      var na = /^\d+$/.test(pa[i]) ? +pa[i] : NaN, nb = /^\d+$/.test(pb[i]) ? +pb[i] : NaN;
      if (!isNaN(na) && !isNaN(nb) && na !== nb) return na < nb ? -1 : 1;
      return pa[i] < pb[i] ? -1 : 1;
    }
    return pa.length - pb.length;
  }

  // DB rows -> the plain data object the model and panels already consume.
  // rig is the rig id text on crew/equipment/mr; eq is the equipment uuid on the
  // equipment child tables. Nulls stay null: unset fields render as "not set".
  function toAppData(t) {
    return {
      rigs: (t.rigs || []).map(function (r) { return { id: r.id, type: r.type, status: r.status, location: r.location }; })
        .sort(function (a, b) { return natCmp(a.id, b.id); }),
      crew: (t.crew || []).map(function (c) { return { id: c.id, rig: c.rig, name: c.name, position: c.position, status: c.status }; }),
      equipment: (t.equipment || []).map(function (e) { return { id: e.id, rig: e.rig, name: e.name }; })
        .sort(function (a, b) { return natCmp(a.name || "", b.name || "") || natCmp(a.id, b.id); }),
      manuals: (t.manuals || []).map(function (m) { return { id: m.id, eq: m.eq, kind: m.kind, title: m.title, rev: m.rev, updated: m.updated }; }),
      parts: (t.parts || []).map(function (x) { return { id: x.id, eq: x.eq, part: x.part, qty: x.qty }; }),
      sheets: (t.sheets || []).map(function (x) { return { id: x.id, eq: x.eq, title: x.title, rev: x.rev, updated: x.updated }; }),
      sched: (t.sched || []).map(function (x) { return { id: x.id, eq: x.eq, task: x.task, interval: x.interval_hours, last: x.last, next: x.next }; }),
      mr: (t.mr || []).map(function (m) { return { id: m.id, rig: m.rig, date: m.date, item: m.item, text: m.text }; }),
      equipGroups: (t.equip_groups || []).map(function (g) { return { id: g.id, rig: g.rig, name: g.name, defaultEngines: g.default_engines === true }; })
        .sort(function (a, b) { return Number(b.defaultEngines) - Number(a.defaultEngines) || natCmp(a.name || "", b.name || "") || natCmp(a.id, b.id); }),
      equipItems: (t.equip_items || []).filter(function (x) { return x.archived_at == null; }).map(function (x) {
        return { id: x.id, grp: x.grp, name: x.name, archiveSupported: Object.prototype.hasOwnProperty.call(x, "archived_at"), manufacturer: x.manufacturer, model: x.model,
                 serial: x.serial, asset_no: x.asset_no, hours: x.hours, status: x.status };
      }).sort(function (a, b) { return natCmp(a.name || "", b.name || "") || natCmp(a.id, b.id); })
    };
  }

  // Follow the primary key, not page offsets. Deletions or insertions before
  // the cursor won't shift later pages. Read to an empty page in case the API
  // has a lower response cap than our requested 999 rows.
  function fetchTable(client, table) {
    var records = [];
    function page(after) {
      var query = client.from(table).select("*").order("id", { ascending: true }).limit(999);
      if (after != null) query = query.gt("id", after);
      return query.then(function (res) {
        if (res.error) throw res.error;
        var rows = res.data || [];
        if (!rows.length) return records;
        var last = rows[rows.length - 1].id;
        if (last == null || last === after) throw new Error("invalid pagination cursor: " + table);
        records.push.apply(records, rows);
        return page(last);
      });
    }
    return page(null);
  }

  function fetchAll(client) {
    var out = {};
    return TABLES.reduce(function (p, table) {
      return p.then(function () {
        return fetchTable(client, table).then(function (rows) { out[table] = rows; });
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

  function archiveEquipmentItem(client, id, reason) {
    return client.rpc("archive_equipment_item", { p_id: id, p_reason: reason }).then(function (res) {
      if (res.error) throw res.error;
    });
  }

  function loadAssetProfile(client, source, id) {
    var field = source === "equipment" ? "equipment_id" : "item_id";
    return client.from("asset_profiles").select("*").eq(field, id).then(function (res) {
      if (res.error && ["42P01", "PGRST205"].includes(res.error.code)) return { enabled: false };
      if (res.error) throw res.error;
      return { enabled: true, profile: (res.data || [])[0] || null };
    });
  }

  function saveAssetProfile(client, source, id, version, fields, reason) {
    return client.rpc("save_asset_profile", { p_source: source, p_source_id: id,
      p_version: version, p_fields: fields, p_reason: reason || null }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function loadMeterReadings(client, profileId) {
    return client.from("operating_meter_readings").select("*").eq("profile_id", profileId)
      .order("read_at", {ascending:false}).limit(100).then(function (res) {
        if (res.error && ["42P01", "PGRST205"].includes(res.error.code)) return { enabled: false };
        if (res.error) throw res.error;
        return { enabled: true, rows: res.data || [] };
      });
  }
  function appendMeterReading(client, profileId, readAt, hours, source, replaced, notes) {
    return client.rpc("record_operating_meter", {p_profile_id:profileId,p_read_at:readAt,p_hours:hours,
      p_reading_source:source,p_meter_replaced:replaced,p_notes:notes||null}).then(function(res){
      if(res.error) throw res.error;
      return res.data;
    });
  }

  function optionalData(query) {
    return query.then(function (r) {
      if (r.error && ["42P01", "PGRST205"].includes(r.error.code)) return null;
      if (r.error) throw r.error;
      return r.data || [];
    });
  }
  function specsFor(client, itemId, groupId) {
    return Promise.all([
      optionalData(client.from("equipment_spec_definitions").select("*").order("field_key").eq("category_id",groupId)),
      optionalData(client.from("equipment_spec_values").select("*").eq("item_id",itemId))
    ]).then(function (r) {return r[0] && r[1] ? {defs:r[0],values:r[1]} : null;});
  }
  function equipmentRpc(client, name, args) {
    return client.rpc(name,args).then(function(r){if(r.error) throw r.error;return r.data;});
  }

  function componentContext(client, ownId, choices) {
    function query(direction) {
      return optionalData(client.from("equipment_components").select("parent_id,component_id").eq(direction,ownId));
    }
    function lookup(field, keys) {
      if (!keys.length) return Promise.resolve([]);
      // Small chunks keep URLs within limits and do not silently truncate matches.
      var batches=[];
      for(var i=0;i<keys.length;i+=50) batches.push(keys.slice(i,i+50));
      return batches.reduce(function(pr,batch){return pr.then(function(rows){
        return optionalData(client.from("asset_profiles").select("id,equipment_id,item_id").in(field,batch)).then(function(r){return rows.concat(r||[]);});
      });},Promise.resolve([]));
    }
    return Promise.all([query("parent_id"),query("component_id")]).then(function(links){
      if(!links[0]||!links[1])return null;
      return Promise.all([lookup("equipment_id",choices.legacy.map(function(x){return x.id;})),lookup("item_id",choices.items.map(function(x){return x.id;}))])
        .then(function(p){return {links:links[0].concat(links[1]),profiles:p[0].concat(p[1])};});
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

  return { TABLES: TABLES, VENDOR_URL: VENDOR_URL, configured: configured, ensureVendor: ensureVendor, createClient: createClient, toAppData: toAppData, natCmp: natCmp, fetchAll: fetchAll, saveRow: saveRow, deleteRow: deleteRow, archiveEquipmentItem: archiveEquipmentItem, loadAssetProfile: loadAssetProfile, saveAssetProfile: saveAssetProfile, loadMeterReadings: loadMeterReadings, appendMeterReading: appendMeterReading, specsFor: specsFor, equipmentRpc: equipmentRpc, optionalData: optionalData, componentContext: componentContext };
});
