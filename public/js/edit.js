/* Dashboard editing. Only the authenticated gate initializes the client and role.
   Writes use audited RPCs, never raw table mutations. */
(function () {
  var M = window.DashModel, I = window.DashI18n, DB = window.RigDb;
  if (!DB || !DB.configured()) return;

  var client = null, isEditor = false, openForm = null, mountVersion = 0;

  function lang() { return document.documentElement.lang === "en" ? "en" : "ar"; }
  function t(k) { return I.t(lang(), k); }
  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  // Field specs per table. select = fixed option set (stored values stay as entered;
  // the fixed sets get translated labels). date/number map to typed columns.
  var TYPES = ["Land", "Jack-up", "Drillship", "Other"];
  var STATUSES = ["Operating", "Standby", "Maintenance", "Moving"];
  var CREW_STATUS = ["On board", "Off rig"];
  var KINDS = ["Service", "Parts", "Operation"];
  var SPECS = {
    rigs: [
      { k: "id", label: "f.rig", type: "text", required: true },
      { k: "type", label: "tree.type", type: "select", options: TYPES, tr: "type." },
      { k: "status", label: "tree.status", type: "select", options: STATUSES, tr: "status." },
      { k: "location", label: "tree.location", type: "text" }
    ],
    crew: [
      { k: "name", label: "f.name", type: "text", required: true },
      { k: "position", label: "f.position", type: "text" },
      { k: "status", label: "tree.status", type: "select", options: CREW_STATUS, tr: "crewst." }
    ],
    equipment: [{ k: "name", label: "f.name", type: "text", required: true }],
    manuals: [
      { k: "kind", label: "tree.eqbm", type: "select", options: KINDS, tr: "kind.", required: true },
      { k: "title", label: "f.title", type: "text" },
      { k: "rev", label: "f.rev", type: "text" },
      { k: "updated", label: "f.updated", type: "date" }
    ],
    parts: [
      { k: "part", label: "f.part", type: "text", required: true },
      { k: "qty", label: "f.qty", type: "number" }
    ],
    sheets: [
      { k: "title", label: "f.title", type: "text" },
      { k: "rev", label: "f.rev", type: "text" },
      { k: "updated", label: "f.updated", type: "date" }
    ],
    sched: [
      { k: "task", label: "f.task", type: "text", required: true },
      { k: "interval_hours", label: "f.interval", type: "number" },
      { k: "last", label: "f.last", type: "date" },
      { k: "next", label: "f.next", type: "date" }
    ],
    mr: [
      { k: "date", label: "f.date", type: "date" },
      { k: "item", label: "f.item", type: "text" },
      { k: "text", label: "f.text", type: "text" }
    ],
    // A named category the editor adds under a rig's Equipment (محركات first).
    equip_groups: [
      { k: "name", label: "f.name", type: "text", required: true }
    ],
    // One item inside a category. Fields mirror the owner's real documents
    // (DESCRIPTION / MANUFACTURER / MODEL No. / SERIAL No. / ASSET No.); every
    // detail field is nullable so a record fills in stages.
    equip_items: [
      { k: "name", label: "f.name", type: "text", required: true },
      { k: "manufacturer", label: "f.manufacturer", type: "text" },
      { k: "model", label: "f.model", type: "text" },
      { k: "serial", label: "f.serial", type: "text" },
      { k: "asset_no", label: "f.asset", type: "text" },
      { k: "hours", label: "f.rhours", type: "number" },
      { k: "status", label: "tree.status", type: "select", options: STATUSES, tr: "status." }
    ]
  };

  // Tables the server-side delete_record function covers. Category tables are
  // not in it (20261211 delete migration), so no delete control is offered.
  var DELETE_TABLES = { equipment: 1, manuals: 1, parts: 1, sheets: 1, sched: 1, crew: 1, mr: 1 };

  // Which table + fixed parent values a panel id maps to, or null if not editable.
  function panelSpec(panel) {
    var p = panel.split(":");
    var rig = function () { return { rig: window.RigApp.getData().rigs[+p[1]].id }; };
    var item = M.equipmentFor(window.RigApp.getData(), panel);
    var eq = function () { return { eq: item.id }; };
    if (p[0] === "rig-location" || p[0] === "rig-status" || p[0] === "rig-type")
      return { table: "rigs", base: { id: window.RigApp.getData().rigs[+p[1]].id }, single: true };
    if (p[0] === "rig" && p.length === 2) return { table: "rigs", base: { id: window.RigApp.getData().rigs[+p[1]].id }, single: true };
    if (p[0] === "rig-onboard" || p[0] === "rig-offrig") return { table: "crew", base: rig(), rows: M.panelRecords(window.RigApp.getData(), panel) };
    if (p[0] === "rig-mr") return { table: "mr", base: rig(), rows: M.panelRecords(window.RigApp.getData(), panel) };
    if (p[0] === "rig-equipment") return { table: "equipment", base: rig(), rows: M.panelRecords(window.RigApp.getData(), panel), extra: { table: "equip_groups", base: rig() } };
    if (p[0] === "eqgrp") {
      var g = window.RigApp.getData().equipGroups[+p[1]];
      if (!g) return null;
      return { table: "equip_items", base: { grp: g.id }, rows: M.panelRecords(window.RigApp.getData(), panel),
               extra: { table: "equip_groups", base: { rig: g.rig }, row: g } };
    }
    if (p[0] === "eqitem") {
      var xitem = window.RigApp.getData().equipItems[+p[1]];
      if (!xitem) return null;
      return { table: "equip_items", base: { grp: xitem.grp }, rows: [xitem], editOnly: true };
    }
    if (item && p[0] === "eq") return { table: "equipment", base: { rig: item.rig }, rows: [item], editOnly: true };
    if (item && p[0] === "eqbm") {
      var base = eq(), kind = M.MANUAL_KIND[p[2]];
      if (kind) base.kind = kind;
      return { table: "manuals", base: base, rows: M.panelRecords(window.RigApp.getData(), panel) };
    }
    if (item && p[0] === "eqparts") return { table: "parts", base: eq(), rows: M.panelRecords(window.RigApp.getData(), panel) };
    if (item && p[0] === "eqsheets") return { table: "sheets", base: eq(), rows: M.panelRecords(window.RigApp.getData(), panel) };
    if (item && p[0] === "eqsched") return { table: "sched", base: eq(), rows: M.panelRecords(window.RigApp.getData(), panel) };
    return null;
  }

  function refreshTag(tag) {
    if (tag) tag.textContent = t(isEditor ? "auth.editor" : "auth.viewer");
  }

  // ---- edit forms -----------------------------------------------------------

  function closeForm() {
    if (openForm) { openForm.remove(); openForm = null; }
  }

  function openEdit(spec, row) {
    if (!isEditor || !client) return;
    closeForm();
    var card = el("div", "edform");
    card.appendChild(el("h3", "", (row ? t("edit.edit") : t("edit.add")) + " · " + t("tbl." + spec.table)));
    var inputs = {};
    SPECS[spec.table].forEach(function (f) {
      if (spec.base && Object.prototype.hasOwnProperty.call(spec.base, f.k) && f.k !== "id" && spec.table !== "rigs") return; // fixed parent link
      var label = el("label", "edlabel", t(f.label));
      label.htmlFor = "edit-field-" + f.k;
      card.appendChild(label);
      var inp;
      if (f.type === "select") {
        inp = el("select", "edin");
        inp.appendChild(el("option", "", t("p.unset")));
        inp.firstChild.value = "";
        f.options.forEach(function (o) {
          var op = el("option", "", t(f.tr + o));
          op.value = o;
          inp.appendChild(op);
        });
      } else {
        inp = el("input", "edin");
        inp.type = f.type;
      }
      if (row && row[f.k] != null) inp.value = row[f.k];
      if (f.k === "id" && row) { inp.disabled = true; }
      inp.id = label.htmlFor;
      inputs[f.k] = inp;
      card.appendChild(inp);
    });
    var reasonLabel = el("label", "edlabel", t("edit.reason"));
    reasonLabel.htmlFor = "edit-reason";
    card.appendChild(reasonLabel);
    var reason = el("input", "edin"); reason.type = "text"; reason.id = "edit-reason";
    card.appendChild(reason);
    var msg = el("div", "edmsg", "");
    var row2 = el("div", "edrow");
    var save = el("button", "chip on", t("edit.save")); save.type = "button";
    var cancel = el("button", "chip", t("edit.cancel")); cancel.type = "button";
    cancel.addEventListener("click", closeForm);
    save.addEventListener("click", function () {
      var payload = {};
      Object.keys(inputs).forEach(function (k) {
        var v = inputs[k].value;
        if (inputs[k].type === "number") v = v === "" ? null : +v;
        payload[k] = v === "" ? null : v;
      });
      if (row && row.id && spec.table !== "rigs") payload.id = row.id;
      Object.assign(payload, spec.base && !spec.single ? spec.base : {});
      if (spec.table === "rigs") payload.id = spec.base.id; // rename blocked: id immutable in the form
      for (var f2 of SPECS[spec.table]) {
        if (f2.required && (payload[f2.k] == null || payload[f2.k] === "")) { msg.textContent = t("edit.missing") + " " + t(f2.label); return; }
      }
      save.disabled = true;
      msg.textContent = "";
      var saveClient = client, version = mountVersion;
      DB.saveRow(saveClient, spec.table, payload, { reason: reason.value.trim() || null })
        .then(function () { if (version === mountVersion) return DB.fetchAll(saveClient); })
        .then(function (data) {
          if (version !== mountVersion) return;
          closeForm();
          window.RigApp.setData(data);
          document.getElementById("save-status").textContent = t("edit.saved");
        })
        .catch(function () {
          save.disabled = false;
          msg.textContent = t("edit.error");
        });
    });
    row2.appendChild(save); row2.appendChild(cancel);
    card.appendChild(row2);
    card.appendChild(msg);
    document.getElementById("dashboard-page").appendChild(card);
    openForm = card;
  }

  function rowName(row) { return row.name || row.title || row.part || row.task || row.item || row.date || row.id; }

  function confirmDelete(spec, row) {
    var archive = spec.table === "equip_items" && row.archiveSupported;
    if (!client || !isEditor || !row.id || spec.table === "rigs") return;
    closeForm();
    var card = el("div", "edform");
    var actionLabel = archive ? "edit.archive" : "edit.delete";
    card.appendChild(el("h3", "", t(actionLabel) + " · " + rowName(row)));
    card.appendChild(el("p", "meta", t(archive ? "edit.archiveConfirm" : "edit.deleteConfirm")));
    var label = el("label", "edlabel", t(archive ? "edit.archiveReasonLabel" : "edit.reason"));
    label.htmlFor = "delete-reason";
    card.appendChild(label);
    var reason = el("input", "edin"); reason.type = "text"; reason.id = label.htmlFor;
    if (archive) { reason.required = true; reason.maxLength = 2000; reason.dir = "auto"; }
    card.appendChild(reason);
    var msg = el("div", "edmsg"); msg.setAttribute("role", "status");
    var actions = el("div", "edrow");
    var remove = el("button", "chip danger", t(actionLabel)); remove.type = "button";
    var cancel = el("button", "chip", t("edit.cancel")); cancel.type = "button";
    cancel.addEventListener("click", closeForm);
    remove.addEventListener("click", function () {
      var version = mountVersion, saveClient = client;
      var why = reason.value.trim();
      if (archive && !why) { msg.textContent = t("edit.archiveReason"); reason.focus(); return; }
      remove.disabled = cancel.disabled = true;
      var request = archive ? DB.archiveEquipmentItem(saveClient, row.id, why) : DB.deleteRow(saveClient, spec.table, row.id, why);
      request.then(function () {
        if (version !== mountVersion) return;
        closeForm();
        var status = document.getElementById("save-status");
        status.textContent = t(archive ? "edit.archived" : "edit.deleted");
        return DB.fetchAll(saveClient).then(function (data) {
          if (version === mountVersion) window.RigApp.setData(data);
        }).catch(function () { status.textContent = t("edit.reloadAfterDelete"); });
      }).catch(function (error) {
        if (version !== mountVersion) return;
        remove.disabled = cancel.disabled = false;
        msg.textContent = t(archive ? "edit.archiveError" : (error.code === "23503" ? "edit.deleteChildren" : "edit.deleteError"));
      });
    });
    actions.appendChild(remove); actions.appendChild(cancel);
    card.appendChild(actions); card.appendChild(msg);
    document.getElementById("dashboard-page").appendChild(card);
    openForm = card;
    cancel.focus();
  }

  // Called by app.js after every main-panel render.
  function decorate(host, panel) {
    if (!client || !isEditor) return;
    var spec = panelSpec(panel);
    if (!spec) return;
    var bar = el("div", "edbar");
    if (spec.single) {
      var current = window.RigApp.getData().rigs.filter(function (r) { return r.id === spec.base.id; })[0];
      var b = el("button", "chip gold-action", t("edit.edit")); b.type = "button";
      b.addEventListener("click", function () { openEdit(spec, current); });
      bar.appendChild(b);
    } else {
      var add = el("button", "chip gold-action", t("edit.add")); add.type = "button";
      add.addEventListener("click", function () { openEdit(spec, null); });
      if (!spec.editOnly) bar.appendChild(add);
      (spec.rows || []).forEach(function (r) {
        var eb = el("button", "chip gold-action", t("edit.edit") + " · " + rowName(r));
        eb.type = "button";
        eb.addEventListener("click", function () { openEdit(spec, r); });
        bar.appendChild(eb);
        if (r.id && (DELETE_TABLES[spec.table] || (spec.table === "equip_items" && r.archiveSupported))) {
          var remove = el("button", "chip danger", t(spec.table === "equip_items" ? "edit.archive" : "edit.delete") + " · " + rowName(r));
          remove.type = "button";
          remove.addEventListener("click", function () { confirmDelete(spec, r); });
          bar.appendChild(remove);
        }
      });
    }
    if (spec.extra) {
      // Second record kind on the same panel: on Equipment it adds a category,
      // on a category panel it renames that category.
      var ex = spec.extra;
      var xb = el("button", "chip gold-action", ex.row ? t("edit.editcat") : t("edit.addcat")); xb.type = "button";
      xb.addEventListener("click", function () { openEdit({ table: ex.table, base: ex.base || {}, rows: [] }, ex.row || null); });
      bar.appendChild(xb);
    }
    host.insertBefore(bar, host.firstChild);
  }

  // Read-only viewers can open profiles; only editors receive the form.
  // Detached panels cannot render stale replies after navigation or sign-out.
  function mountAssetProfile(host, source, row, rig) {
    if (!client || !row || !row.id) return;
    var section = el("section", "card asset-profile");
    section.setAttribute("aria-label", t("profile.title"));
    host.appendChild(section);
    var viewClient = client, version = mountVersion;
    var labels = { manufacturer: "f.manufacturer", model: "f.model", serial: "f.serial", asset_no: "f.asset",
      department: "profile.department", location: "tree.location", installed_on: "profile.installed", commissioned_on: "profile.commissioned", notes: "profile.notes" };
    var fields = Object.keys(labels).filter(function (key) {
      return source === "equipment" || !["manufacturer","model","serial","asset_no"].includes(key);
    });
    function active() { return version === mountVersion && section.isConnected; }
    function val(key, v) {
      var p = el("div", "row");
      p.appendChild(el("span", "", t(key)));
      var b = el("bdi", "", v == null || v === "" ? t("p.unset") : v);
      p.appendChild(b); section.appendChild(p);
    }
    function draw(profile, message) {
      section.replaceChildren(el("h3", "", t("profile.title")));
      val("f.rig", rig);
      fields.forEach(function (key) { val(labels[key], profile && profile[key]); });
      if (message) { var status = el("div", "edmsg", message); status.setAttribute("role", "status"); section.appendChild(status); }
      if (profile) mountMeterReadings(section, profile.id, viewClient, active);
      if (!isEditor) return;
      var edit = el("button", "chip gold-action", t("profile.edit")); edit.type = "button";
      edit.addEventListener("click", function () {
        if (!active()) return;
        closeForm();
        var card = el("div", "edform");
        card.appendChild(el("h3", "", t("profile.edit")));
        var inputs = {};
        fields.forEach(function (key) {
          var input = el(key === "notes" ? "textarea" : "input", "edin");
          if (key !== "notes") input.type = key.endsWith("_on") ? "date" : "text";
          input.id = "profile-" + key; input.dir = "auto";
          if (key !== "notes") input.maxLength = 500; else input.maxLength = 4000;
          input.value = profile && profile[key] || "";
          var label = el("label", "edlabel", t(labels[key])); label.htmlFor = input.id;
          inputs[key] = input; card.appendChild(label); card.appendChild(input);
        });
        var reason = el("input", "edin"); reason.id = "profile-reason"; reason.type = "text"; reason.maxLength = 2000; reason.dir = "auto";
        var label = el("label", "edlabel", t("edit.reason")); label.htmlFor = reason.id; card.appendChild(label); card.appendChild(reason);
        var actions = el("div", "edrow");
        var save = el("button", "chip on", t("edit.save")); save.type = "button";
        var cancel = el("button", "chip", t("edit.cancel")); cancel.type = "button";
        var status = el("div", "edmsg"); status.setAttribute("role", "status");
        cancel.addEventListener("click", function () { closeForm(); if (active()) edit.focus(); });
        save.addEventListener("click", function () {
          if (!active()) { closeForm(); return; }
          var values = {};
          Object.keys(inputs).forEach(function (key) { values[key] = inputs[key].value.trim() || null; });
          save.disabled = cancel.disabled = true;
          DB.saveAssetProfile(viewClient, source, row.id, profile ? profile.version : 0, values, reason.value.trim())
            .then(function (updated) { if (active()) { closeForm(); draw(updated, t("edit.saved")); } })
            .catch(function (err) { if (active()) { save.disabled = cancel.disabled = false; status.textContent = t(err.code === "40001" ? "profile.stale" : "edit.error"); } });
        });
        actions.appendChild(save); actions.appendChild(cancel); card.appendChild(actions); card.appendChild(status);
        document.getElementById("dashboard-page").appendChild(card); openForm = card;
        inputs[fields[0]].focus({preventScroll:true});
      });
      section.appendChild(edit);
    }
    section.hidden = true;
    // Wait for the caller to attach its panel before considering it detached.
    DB.loadAssetProfile(viewClient, source, row.id).then(function (snapshot) {
      if (!active() || !snapshot.enabled) return;
      section.hidden = false;
      draw(snapshot.profile);
    }).catch(function () {
      if (active()) { section.hidden = false; section.textContent = t("profile.unavailable"); }
    });
  }

  function mountMeterReadings(parent, profileId, viewClient, active) {
    var host = el("section", "asset-profile meter-profile");
    parent.appendChild(host);
    function current() { return active() && host.isConnected; }
    function refresh() {
      DB.loadMeterReadings(viewClient,profileId).then(function (data) {
        if (!current() || !data.enabled) return;
        host.replaceChildren(el("h3","",t("meter.title")));
        if (!data.rows.length) host.appendChild(el("p","meta",t("meter.empty")));
        else {
          host.appendChild(el("p","meta",t("meter.latest")+" · "+data.rows[0].hours+" "+t("f.hours")));
          var list = el("ul","meter-list");
          data.rows.forEach(function (row) {
            var li = el("li");
            var ts = el("time","",new Date(row.read_at).toLocaleString(lang()==="ar"?"ar":"en")); ts.dateTime = row.read_at;
            li.appendChild(ts);
            li.appendChild(el("bdi","",String(row.hours)+" "+t("f.hours")+" · "+row.reading_source));
            if (row.meter_replaced || row.notes) li.appendChild(el("bdi","",[row.meter_replaced?t("meter.replaced"):null,row.notes].filter(Boolean).join(" · ")));
            list.appendChild(li);
          });
          host.appendChild(list);
        }
        if (!isEditor) return;
        var add = el("button","chip gold-action",t("meter.add")); add.type="button";
        add.addEventListener("click", function () {
          if (!current()) return;
          closeForm();
          var card=el("div","edform"); card.appendChild(el("h3","",t("meter.add")));
          var inp={};
          [["time","datetime-local"],["hours","number"],["source","text"],["replaced","checkbox"],["notes","text"]].forEach(function(field){
            var input=el("input","edin");input.id="meter-"+field[0];input.type=field[1];input.dir="auto";
            if(field[0]==="hours"){input.min="0";input.step="any";} if(field[0]==="source")input.maxLength=500;if(field[0]==="notes")input.maxLength=2000;
            inp[field[0]]=input;
            var label=el("label","edlabel",t(field[0]==="hours"?"f.rhours":"meter."+field[0]));label.htmlFor=input.id;
            card.appendChild(label);card.appendChild(input);
          });
          var status = el("div","edmsg");status.setAttribute("role","status");
          var row=el("div","edrow"), save=el("button","chip on",t("edit.save")), cancel=el("button","chip",t("edit.cancel"));save.type=cancel.type="button";
          cancel.addEventListener("click",closeForm);
          save.addEventListener("click",function(){
            if(!current()){closeForm();return;}
            var dt=new Date(inp.time.value), h=Number(inp.hours.value), src=inp.source.value.trim(), notes=inp.notes.value.trim();
            if(!inp.hours.value||!Number.isFinite(h)||h<0||!src||!Number.isFinite(dt.getTime())||(inp.replaced.checked&&!notes)){
              status.textContent=t("meter.invalid");return;
            }
            save.disabled=cancel.disabled=true;
            DB.appendMeterReading(viewClient,profileId,dt.toISOString(),h,src,inp.replaced.checked,notes)
              .then(function(){if(current()){closeForm();refresh();}})
              .catch(function(error){if(current()){save.disabled=cancel.disabled=false;status.textContent=t(error.code==="22023"?"meter.sequence":"edit.error");}});
          });
          row.append(save,cancel); card.append(row,status); document.getElementById("dashboard-page").appendChild(card);openForm=card;
          inp.time.focus();
        });
        host.appendChild(add);
      }).catch(function () { if(current()) host.textContent=t("meter.unavailable"); });
    }
    refresh();
  }

  window.RigEdit = {
    mountAssetProfile: mountAssetProfile,
    configure: function (authClient, role) {
      mountVersion++;
      closeForm();
      client = authClient;
      isEditor = role === "editor";
    },
    decorateRigCard: function (card, rig) {
      if (!client || !isEditor) return;
      var edit = el("button", "chip gold-action rig-card-edit", t("edit.edit"));
      edit.type = "button";
      edit.setAttribute("aria-label", t("edit.edit") + " " + rig.id);
      edit.addEventListener("click", function () { openEdit({ table: "rigs", base: { id: rig.id }, single: true }, rig); });
      card.appendChild(edit);
    },
    refreshTag: refreshTag,
    decorate: decorate
  };
})();
