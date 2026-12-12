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
    if (pRigEquipment(panel)) mountImportReview(host);
  }

  // Read-only viewers can open profiles; only editors receive the form.
  // Detached panels cannot render stale replies after navigation or sign-out.
  function mountAssetProfile(host, source, row, rig, subview) {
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
      if(!subview||subview === "profile"){
        val("f.rig", rig);
        if(profile)val("import.profile",profile.id);
        fields.forEach(function (key) { val(labels[key], profile && profile[key]); });
      } else if(profile) section.replaceChildren();
      else section.appendChild(el("p","meta",t("profile.requiredForWorkflow")));
      if (message) { var status = el("div", "edmsg", message); status.setAttribute("role", "status"); section.appendChild(status); }
      if ((!subview || subview === "profile") && source === "equip_items" && row.grp) mountSpecifications(section, row, viewClient, active);
      if (profile) {
        if(!subview || subview === "profile") { mountMeterReadings(section, profile.id, viewClient, active); mountComponents(section, profile.id, rig, viewClient, active); }
        if(!subview || subview === "library" || subview.startsWith("lib-")) mountTechnicalLibrary(section, profile.id, viewClient, active, subview && subview.startsWith("lib-") ? subview.slice(4) : null);
        if(!subview || subview.startsWith("pm")) mountPreventiveMaintenance(section, profile.id, viewClient, active, subview);
        if(!subview || subview === "spares") mountSpareParts(section,profile.id,viewClient,active);
      }
      if (!isEditor || (subview && subview!=="profile" && profile)) return;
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

  function featureForm(title, fields, action, active, done) {
    closeForm();
    var form=el("div","edform");form.appendChild(el("h3","",t(title)));
    var inputs={};
    fields.forEach(function (f) {
      var input=el(Array.isArray(f.type)?"select":f.type==="textarea"?"textarea":"input","edin");
      input.id="feature-"+f.key; input.dir="auto";
      if(Array.isArray(f.type)) f.type.forEach(function (o) {var op=el("option","",o[1]);op.value=o[0];input.appendChild(op);});
      else if(f.type!=="textarea") { input.type=f.type||"text"; if(input.type==="number")input.step="any"; }
      if(f.value!=null)input.value=f.value;
      if(f.type==="file")input.accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png";
      if(f.max)input.maxLength=f.max;
      var label=el("label","edlabel",f.label);label.htmlFor=input.id;
      inputs[f.key]=input;form.append(label,input);
    });
    var status=el("div","edmsg");status.setAttribute("role","status");
    var bar=el("div","edrow"), save=el("button","chip on",t("edit.save")), cancel=el("button","chip",t("edit.cancel"));
    save.type=cancel.type="button";bar.append(save,cancel);form.append(bar,status);
    cancel.addEventListener("click",closeForm);
    save.addEventListener("click",function(){
      if (!active()){closeForm();return;}
      var vals={};fields.forEach(function(f){vals[f.key]=f.type==="file"?inputs[f.key].files[0]:inputs[f.key].value.trim();});
      if (fields.some(function(f){return f.required&&!vals[f.key];})){status.textContent=t("edit.missing");return;}
      save.disabled=cancel.disabled=true;
      Promise.resolve().then(function(){return action(vals);}).then(function(){if(active()){closeForm();done();}})
        .catch(function(e){if(active()){save.disabled=cancel.disabled=false;status.textContent=t(e.code==="40001"?"profile.stale":e.code==="FILE_INVALID"?"library.invalid":e.code==="FILE_STAGE_ONLY"?"library.uploadFailed":"edit.error");}});
    });
    document.getElementById("dashboard-page").appendChild(form);openForm=form;inputs[fields[0].key].focus();
  }

  var DOC_MIME={pdf:"application/pdf", doc:"application/msword",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",xls:"application/vnd.ms-excel",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg"};
  var DOC_BUCKET="rigs-technical-originals";
  async function fingerprintOriginal(file) {
    var ext=file&&file.name.toLowerCase().split(".").pop();
    if(!file||!DOC_MIME[ext]||file.size<1||file.size>52428800)throw Object.assign(Error(),{code:"FILE_INVALID"});
    var bytes=new Uint8Array(await file.arrayBuffer());
    var header=ext==="pdf"?[37,80,68,70,45]:ext==="png"?[137,80,78,71,13,10,26,10]:ext==="jpg"||ext==="jpeg"?[255,216,255]:ext==="doc"||ext==="xls"?[208,207,17,224,161,177,26,225]:[80,75,3,4];
    if(!header.every(function(x,i){return bytes[i]===x;}))throw Object.assign(Error(),{code:"FILE_INVALID"});
    // File prefix checks are only screening. A staged original still needs an
    // independent scanner/content verification, not an assertion by the uploader.
    var sha=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
    return {mime:DOC_MIME[ext],sha:Array.from(sha,function(x){return x.toString(16).padStart(2,"0");}).join("")};
  }
  function mountTechnicalLibrary(parent,profile,viewClient,active,onlyCategory) {
    var panel=el("section","asset-profile library-profile");parent.appendChild(panel);
    function current(){return active()&&panel.isConnected;}
    function refresh(){
      DB.optionalData(viewClient.from("technical_document_assets").select("technical_documents(*,technical_document_versions(*))").eq("profile_id",profile))
        .then(async function(rows){
          if(!current()||!rows)return;
          var canVerify=await DB.equipmentRpc(viewClient,"is_rig_document_verifier",{});
          if(!current())return;
          var docs=rows.map(function(r){return r.technical_documents;}).filter(function(d){return d&&d.archived_at==null;});
          panel.replaceChildren(el("h3","",t("library.title")));
          var filter=el("input","edin");filter.type="search";filter.placeholder=t("library.search");filter.setAttribute("aria-label",filter.placeholder);
          var lists=el("div");panel.append(filter,lists);
          var categories=onlyCategory?[onlyCategory]:["maintenance","parts","operation"];
          function show() {
            lists.replaceChildren();
            var needle=filter.value.trim().toLocaleLowerCase();
            categories.forEach(function(cat){
              var box=el("section","asset-profile library-category");box.appendChild(el("h3","",t("library."+cat)));
              var subset=docs.filter(function(d){return d.category===cat&&[d.title,d.document_number,d.manufacturer,d.model,d.language].filter(Boolean).join(" ").toLocaleLowerCase().includes(needle);});
              if(!subset.length)box.appendChild(el("p","meta",t("library.empty")));
              subset.forEach(function(doc){
                var block=el("article","card library-document");block.appendChild(el("h3","",doc.title));
                var meta=[doc.document_number,doc.manufacturer,doc.model,doc.language].filter(Boolean).join(" · ");
                if(meta)block.appendChild(el("bdi","meta",meta));
                if(doc.notes)block.appendChild(el("p","meta",doc.notes));
                var versions=(doc.technical_document_versions||[]).slice().sort(function(a,b){return String(b.created_at).localeCompare(String(a.created_at));});
                versions.forEach(function(v){
                  var line=el("div","row");line.appendChild(el("bdi","",[v.original_name,v.revision,v.issue_date,t("library.state."+v.state)].filter(Boolean).join(" · ")));
                  if(v.state==="current"||v.state==="superseded"||(v.state==="staged"&&canVerify)){
                    var download=el("button","chip",t("library.download"));download.type="button";
                    download.addEventListener("click",async function(){
                      download.disabled=true;
                      try {
                        var res=await viewClient.storage.from(DOC_BUCKET).download(v.object_key);
                        if(res.error)throw res.error;
                        if(!current())return;
                        var url=URL.createObjectURL(new Blob([res.data],{type:"application/octet-stream"}));
                        var a=el("a");a.href=url;a.download=v.original_name;a.rel="noopener";a.click();setTimeout(function(){URL.revokeObjectURL(url);},60000);
                      } catch(_) { if(current())line.appendChild(el("span","edmsg",t("library.downloadFailed"))); }
                      finally {download.disabled=false;}
                    });
                    line.appendChild(download);
                  }
                  if(canVerify&&v.state==="staged"){
                    var review=el("button","chip",t("library.verify"));review.type="button";
                    review.addEventListener("click",function(){
                      featureForm("library.verify",[{key:"reason",label:t("library.scanEvidence"),required:true,max:2000}],async function(vals){
                        var res=await viewClient.storage.from(DOC_BUCKET).download(v.object_key);
                        if(res.error)throw res.error;
                        var bytes=new Uint8Array(await res.data.arrayBuffer());
                        if(bytes.length!==Number(v.object_bytes))throw Object.assign(Error(),{code:"FILE_INVALID"});
                        var sha=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
                        var hex=Array.from(sha,function(x){return x.toString(16).padStart(2,"0");}).join("");
                        if(!current()||hex!==v.content_sha256)throw Object.assign(Error(),{code:"FILE_INVALID"});
                        return DB.equipmentRpc(viewClient,"verify_technical_document",{p_version:v.id,p_verified_sha:hex,p_verified_bytes:bytes.length,p_verification_note:vals.reason});
                      },current,refresh);
                    });
                    line.appendChild(review);
                  }
                  if((v.state==="current"||v.state==="superseded")&&["image/png","image/jpeg"].includes(v.mime_type)){
                    var preview=el("button","chip",t("library.preview"));preview.type="button";
                    preview.addEventListener("click",async function(){
                      preview.disabled=true;
                      try {
                        var res=await viewClient.storage.from(DOC_BUCKET).download(v.object_key);
                        if(res.error)throw res.error;
                        var file=new File([res.data],v.original_name,{type:v.mime_type});
                        var checked=await fingerprintOriginal(file);
                        if(checked.sha!==v.content_sha256||!current())throw Error();
                        var url=URL.createObjectURL(file);
                        var image=el("img","rig-library-preview");image.alt=v.original_name;image.src=url;
                        image.addEventListener("load",function(){URL.revokeObjectURL(url);},{once:true});
                        image.addEventListener("error",function(){URL.revokeObjectURL(url);image.remove();},{once:true});
                        preview.after(image);
                      } catch(_) { if(current())line.appendChild(el("span","edmsg",t("library.downloadFailed"))); }
                      finally {preview.disabled=false;}
                    });
                    line.appendChild(preview);
                  }
                  block.appendChild(line);
                });
                if(isEditor){
                  var newV=el("button","chip",t("library.newVersion"));newV.type="button";newV.addEventListener("click",function(){openUpload(cat,doc);});
                  var arc=el("button","chip danger",t("edit.archive"));arc.type="button";arc.addEventListener("click",function(){
                    featureForm("edit.archive",[{key:"reason",label:t("edit.archiveReasonLabel"),required:true,max:2000}],function(v){return DB.equipmentRpc(viewClient,"archive_technical_document",{p_document:doc.id,p_reason:v.reason});},current,refresh);
                  });block.append(newV,arc);
                }
                box.appendChild(block);
              });
              if(isEditor){var add=el("button","chip gold-action",t("library.add"));add.type="button";add.addEventListener("click",function(){openUpload(cat,null);});box.appendChild(add);}
              lists.appendChild(box);
            });
          }
          filter.addEventListener("input",show);show();
        }).catch(function(){if(current())panel.textContent=t("library.unavailable");});
    }
    function openUpload(cat,doc){
      var fields=[{key:"file",label:t("library.file"),required:true,type:"file"},
        {key:"revision",label:t("f.rev"),max:100},{key:"date",label:t("library.issueDate"),type:"date"},
        {key:"reason",label:t("library.reason"),required:true,max:2000}];
      if(!doc)fields.unshift({key:"title",label:t("f.title"),required:true,max:250},{key:"number",label:t("library.number"),max:250},
        {key:"manufacturer",label:t("f.manufacturer"),max:250},{key:"model",label:t("f.model"),max:250},
        {key:"language",label:t("library.language"),max:100},{key:"notes",label:t("profile.notes"),max:2000});
      featureForm(doc?"library.newVersion":"library.add",fields,async function(v){
        var staged=null;
        var check=await fingerprintOriginal(v.file);
        if(!current())throw Error();
        staged=await DB.equipmentRpc(viewClient,"stage_technical_document",{p_profile:profile,p_document:doc&&doc.id,
          p_category:cat,p_title:v.title||null,p_doc_number:v.number||null,p_manufacturer:v.manufacturer||null,p_model:v.model||null,
          p_language:v.language||null,p_notes:v.notes||null,p_revision:v.revision||null,p_issue_date:v.date||null,
          p_reason:v.reason,p_original_name:v.file.name,p_mime:check.mime,p_bytes:v.file.size,p_sha:check.sha});
        if(Array.isArray(staged))staged=staged[0];
        try {
          if(!current()||!staged||!staged.object_key)throw Error();
          var result=await viewClient.storage.from(DOC_BUCKET).upload(staged.object_key,v.file,{contentType:check.mime,upsert:false});
          if(result.error)throw result.error;
        } catch(_) { throw Object.assign(Error(),{code:"FILE_STAGE_ONLY"}); }
      },current,refresh);
    }
    refresh();
  }

  function mountSpareParts(parent,profile,viewClient,active){
    var panel=el("section","asset-profile spare-profile");parent.appendChild(panel);
    function current(){return active()&&panel.isConnected;}
    function refresh(){
      DB.optionalData(viewClient.from("spare_part_compatibility").select("*,spare_parts_catalog(*)").eq("profile_id",profile)).then(function(rows){
        if(!current()||!rows)return;
        panel.replaceChildren(el("h3","",t("spare.title")));
        if(!rows.length)panel.appendChild(el("p","meta",t("spare.empty")));
        rows.forEach(function(r){
          var x=r.spare_parts_catalog;if(!x)return;
          var row=el("article","card");row.appendChild(el("h3","",x.name));
          [x.part_number,x.oem_part_number,x.manufacturer,x.model,x.description,x.notes,r.evidence].filter(Boolean).forEach(function(v){row.appendChild(el("p","meta",v));});
          panel.appendChild(row);
        });
        if(!isEditor)return;
        var button=el("button","chip gold-action",t("spare.add"));button.type="button";panel.appendChild(button);
        button.addEventListener("click",function(){
          featureForm("spare.add",[
            {key:"name",label:t("f.part"),required:true,max:250},{key:"number",label:t("spare.number"),max:250},
            {key:"oem",label:t("spare.oem"),max:250},{key:"maker",label:t("f.manufacturer"),max:250},{key:"model",label:t("f.model"),max:250},
            {key:"description",label:t("pm.description"),max:2000},{key:"notes",label:t("profile.notes"),max:2000},{key:"document",label:t("spare.doc"),max:50},
            {key:"evidence",label:t("spare.evidence"),required:true,max:2000}
          ],function(v){return DB.equipmentRpc(viewClient,"save_rig_spare_part",{p_profile:profile,p_part:null,p_name:v.name,p_number:v.number,p_oem:v.oem,p_manufacturer:v.maker,p_model:v.model,
            p_description:v.description,p_notes:v.notes,p_evidence:v.evidence,p_catalog_document:v.document||null});},current,refresh);
        });
      }).catch(function(){if(current())panel.textContent=t("spare.unavailable");});
    }
    refresh();
  }

  function printableMaintenanceRecord(record, approvals, dir) {
    // Construct a local print view with DOM text nodes only. No attachments or
    // application credentials leave the dashboard, and no unsafe HTML is parsed.
    var view=window.open("about:blank","_blank");
    if(!view)return false;
    view.opener=null;
    var doc=view.document;doc.documentElement.lang=lang();doc.documentElement.dir=dir;
    doc.title=t("pm.history");
    var style=doc.createElement("style");
    style.textContent="body{max-width:760px;margin:28px auto;padding:0 16px;color:#1f2328;background:white;font:14px/1.5 system-ui,sans-serif}h1,h2{line-height:1.2}dl{display:grid;grid-template-columns:minmax(130px,1fr) 2fr;gap:6px 16px}dt{font-weight:700}dd{margin:0;overflow-wrap:anywhere}li{margin-block:.45rem;overflow-wrap:anywhere}button{padding:.5rem 1rem}@page{margin:15mm}@media print{button{display:none}body{margin:0;padding:0}}";
    doc.head.appendChild(style);
    function make(parent,tag,value){var node=doc.createElement(tag);if(value!=null)node.textContent=String(value);parent.appendChild(node);return node;}
    function prop(list,label,value){if(value!=null&&value!==""){make(list,"dt",label);make(list,"dd",value).dir="auto";}}
    function list(title,values){if(!values.length)return;make(doc.body,"h2",title);var ul=make(doc.body,"ul");values.forEach(function(parts){var li=make(ul,"li");parts.filter(function(x){return x!=null&&x!=="";}).forEach(function(value){make(li,"bdi",value);li.append(" · ");});if(li.lastChild)li.lastChild.remove();});}
    var w=record.frozen_order,a=record.frozen_template;
    make(doc.body,"h1",t("pm.history"));make(doc.body,"h2",a.title);
    var meta=make(doc.body,"dl");
    prop(meta,t("pm.workRef"),w.work_reference||w.id);prop(meta,t("import.profile"),record.profile_id);prop(meta,t("pm.code"),a.template_code+" / "+a.revision);
    prop(meta,t("pm.reference"),a.approved_reference);prop(meta,t("pm.performed"),new Date(w.performed_at).toLocaleString(lang()));prop(meta,t("pm.meterHours"),w.hours);
    prop(meta,t("pm.findings"),w.findings);prop(meta,t("pm.repair"),w.repair);prop(meta,t("pm.parts"),w.parts);prop(meta,t("pm.downtime"),w.downtime_minutes);
    prop(meta,t("pm.approve"),[new Date(record.closed_at).toLocaleString(lang()),record.closed_by_label||record.closed_by].join(" · "));
    prop(meta,t("pm.supersedes"),record.supersedes_record_id);prop(meta,t("pm.correction"),w.correction_reason);
    list(t("pm.checklist"),a.source_definition.map(function(q){var f=w.answers[q.id]||{};return [q.section,q.label,f.status?t("pm.status."+f.status):null,f.reading,f.unit,f.note];}));
    list(t("pm.approvalTrail"),approvals.slice().sort(function(a,b){return a.observed_revision-b.observed_revision;}).map(function(f){return [t("pm."+f.action),new Date(f.signed_at).toLocaleString(lang()),f.actor_label||f.actor_id,f.note];}));
    list(t("pm.attachment"),(record.frozen_attachments||[]).map(function(x){return [x.original_name,x.kind?t("pm."+x.kind):null,x.note,x.sha256];}));
    var button=make(doc.body,"button",t("pm.print"));button.type="button";button.addEventListener("click",function(){view.print();});
    return true;
  }

  function mountPreventiveMaintenance(parent, profile, viewClient, active, subview) {
    var panel=el("section","asset-profile pm-profile");parent.appendChild(panel);
    function current(){return active()&&panel.isConnected;}
    function label(key){return t("pm."+key);}
    function field(key,type,required,value){return {key:key,label:label(key),type:type,required:required,value:value};}
    function add(parent, key, handler) {var b=el("button","chip gold-action",t(key));b.type="button";b.addEventListener("click",handler);parent.appendChild(b);}
    function rpc(fn,args){return DB.equipmentRpc(viewClient,fn,args);}
    function optionalNumber(value) { return value===""||value==null?null:Number(value); }
    function localValue(ts){var d=new Date(ts);if(!Number.isFinite(d.getTime()))return "";return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
    function refresh(){
      Promise.all([
        DB.optionalData(viewClient.from("pm_templates").select("*,pm_schedules(*),pm_work_orders(*,pm_approvals(*))").eq("profile_id",profile)),
        DB.optionalData(viewClient.from("maintenance_records").select("*").order("closed_at",{ascending:false}).eq("profile_id",profile)),
        DB.loadMeterReadings(viewClient,profile),
        viewClient.auth.getSession()
      ]).then(async function(data){
        if(!current()||!data[0]||!data[1])return;
        var extras=await Promise.all([rpc("pm_action_capabilities",{}),data[0].length?DB.optionalData(viewClient.from("pm_order_attachments").select("*,pm_work_orders!inner(template_id),technical_document_versions(original_name)").in("pm_work_orders.template_id",data[0].map(function(x){return x.id;}))):Promise.resolve([])]);
        if(!current())return;
        var caps=extras[0], attachmentRows=extras[1];
        var uid=data[3].data.session.user.id;
        var now=new Date(), today=localValue(now).slice(0,10);
        var meter=(data[2].rows||[])[0];
        var hrs=meter&&!meter.meter_replaced?Number(meter.hours):null;
        panel.replaceChildren(el("h3","",label("title")));
        if(isEditor&&(!subview||["pm","pm-templates"].includes(subview)))add(panel,"pm.addTemplate",addTemplate);
        if(!data[0].length)panel.appendChild(el("p","meta",label("empty")));
        if(subview!=="pm-history") data[0].slice().sort(function(a,b){return String(b.created_at).localeCompare(String(a.created_at));}).forEach(function(template){
          var box=el("article","card pm-template");
          box.appendChild(el("h3","",template.title));
          box.appendChild(el("bdi","meta",template.template_code+" · "+template.revision+" · "+template.approved_reference));
          if(isEditor){
            add(box,"pm.addDraft",function(){editOrder(template,null,null);});
            add(box,"pm.addSchedule",function(){addSchedule(template);});
          }
          (template.pm_schedules||[]).forEach(function(schedule){
            var row=el("div","row");
            var due=window.DashModel.pmDueStatus(schedule,today,hrs);
            row.append(el("span","",schedule.task),el("bdi","",[schedule.due_date,schedule.due_hours==null?null:schedule.due_hours+" "+t("f.hours"),label("due."+due)].filter(Boolean).join(" · ")));
            if(isEditor&&schedule.lifecycle==="scheduled")add(row,"pm.addDraft",function(){editOrder(template,null,schedule.id);});
            box.appendChild(row);
          });
          (template.pm_work_orders||[]).forEach(function(order){
            var row=el("article","pm-order");
            row.appendChild(el("h3","",[order.work_reference||order.id,label("state."+order.state)].join(" · ")));
            if(order.findings)row.appendChild(el("p","meta",order.findings));
            if(order.correction_reason)row.appendChild(el("p","meta",label("correction")+" · "+order.correction_reason));
            template.source_definition.forEach(function(item){
              var answer=order.answers&&order.answers[item.id];if(!answer)return;
              var result=el("div","row");result.append(el("span","",item.section+" · "+item.label),el("bdi","",[label("status."+answer.status),answer.reading,answer.unit,answer.note].filter(function(x){return x!=null&&x!=="";}).join(" · ")));row.appendChild(result);
            });
            (order.pm_approvals||[]).slice().sort(function(a,b){return a.observed_revision-b.observed_revision;}).forEach(function(event){
              var log=el("div","pm-event");
              log.append(el("span","",label(event.action)),el("bdi","",new Date(event.signed_at).toLocaleString(lang()==="ar"?"ar":"en")),el("bdi","",event.actor_label||event.actor_id));
              if(event.note)log.appendChild(el("bdi","",event.note));
              row.appendChild(log);
            });
            (attachmentRows||[]).filter(function(a){return a.work_order_id===order.id;}).forEach(function(a){
              var an=(a.technical_document_versions||{}).original_name;
              row.appendChild(el("p","meta",[label(a.kind),an||a.document_version_id,a.note].filter(Boolean).join(" · ")));
            });
            if(isEditor&&uid===order.submitted_by&&["draft","returned"].includes(order.state)){
              if(attachmentRows)add(row,"pm.addAttachment",function(){attachVersion(order);});
              add(row,"pm.editDraft",function(){editOrder(template,order,null);});
              add(row,"pm.submit",function(){changeOrder(order,"submit",false);});
            }
            if(uid!==order.submitted_by&&order.state==="submitted"&&caps.includes("review")){
              add(row,"pm.return",function(){changeOrder(order,"return",true);});
              add(row,"pm.review",function(){changeOrder(order,"review",false);});
            }
            if(uid!==order.submitted_by&&order.state==="reviewed"&&caps.includes("approve")&&!(order.pm_approvals||[]).some(function(e){return e.action==="review"&&e.observed_revision===order.revision-1&&e.actor_id===uid;})){
              add(row,"pm.approve",function(){changeOrder(order,"approve",false);});
            }
            box.appendChild(row);
          });
          panel.appendChild(box);
        });
        var history=el("section","asset-profile maintenance-history");
        history.appendChild(el("h3","",label("history")));
        if(!data[1].length) history.appendChild(el("p","meta",label("emptyHistory")));
        data[1].forEach(function(record){
          var w=record.frozen_order, a=record.frozen_template;
          var h=el("article","card"); h.appendChild(el("h3","",[w.work_reference||w.id,a.title].join(" · ")));
          var signed=el("div","pm-event");
          signed.append(el("span","",label("approve")),el("bdi","",new Date(record.closed_at).toLocaleString(lang()==="ar"?"ar":"en")),el("bdi","",record.closed_by_label||record.closed_by));h.appendChild(signed);
          [w.findings,w.repair,w.parts].filter(Boolean).forEach(function(f){h.appendChild(el("p","meta",f));});
          if(record.supersedes_record_id)h.appendChild(el("p","meta",label("supersedes")+" · "+record.supersedes_record_id));
          (record.frozen_attachments||[]).forEach(function(f){h.appendChild(el("p","meta",[label(f.kind),f.original_name,f.note].filter(Boolean).join(" · ")));});
          var corrected=data[0].some(function(tmp){return (tmp.pm_work_orders||[]).some(function(order){return order.corrects_record_id===record.id;});});
          add(h,"pm.print",function(){
            var full=data[0].flatMap(function(tmp){return tmp.pm_work_orders||[];}).find(function(x){return x.id===record.work_order_id;});
            if(!printableMaintenanceRecord(record,full&&full.pm_approvals||[],lang()==="ar"?"rtl":"ltr"))h.appendChild(el("p","edmsg",label("printBlocked")));
          });
          if (isEditor && !corrected && Object.prototype.hasOwnProperty.call(record,"supersedes_record_id")) {
            add(h,"pm.correction",function(){
              featureForm("pm.correction",[field("notes","text",true)],function(x){return rpc("start_pm_history_correction",{p_record:record.id,p_reason:x.notes});},current,refresh);
            });
          }
          history.appendChild(h);
        });
        if(!subview || ["pm","pm-history"].includes(subview)) panel.appendChild(history);
      }).catch(function(){if(current())panel.textContent=label("unavailable");});
    }
    function attachVersion(order) {
      DB.optionalData(viewClient.from("technical_document_assets").select("technical_documents(title,archived_at,technical_document_versions(id,original_name,revision,state))").eq("profile_id",profile)).then(function(rows){
        if(!current()||!rows)return;
        var versions=[];
        rows.forEach(function(r){var d=r.technical_documents;if(!d||d.archived_at)return;(d.technical_document_versions||[]).forEach(function(v){
          if(v.state==="current"||v.state==="superseded")versions.push([v.id,[d.title,v.original_name,v.revision,v.id].filter(Boolean).join(" · ")]);
        });});
        featureForm("pm.addAttachment",[
          field("version",[["",label("chooseOriginal")]].concat(versions),true),
          field("kind",[["attachment",label("attachment")],["photo",label("photo")]],true),
          field("notes","text")
        ],function(x){return rpc("link_pm_attachment",{p_order:order.id,p_revision:order.revision,p_version:x.version,p_kind:x.kind,p_note:x.notes||null});},current,refresh);
      }).catch(function(){if(current())panel.appendChild(el("p","edmsg",label("unavailable")));});
    }

    function addTemplate(){
      featureForm("pm.addTemplate",[field("code","text",true),field("name","text",true),field("reference","text",true),field("original","text"),field("definition","textarea",true)],function(v){
        // One authored checklist row per line, preserving exact approved instruction wording.
        var def=v.definition.split(/\r?\n/).filter(function(x){return x.trim();}).map(function(line,i){
          var p=line.split("|").map(function(x){return x.trim();});
          var a={id:"item-"+(i+1),section:p[0],label:p[1]};if(p[2])a.unit=p[2];return a;
        });
        return rpc("create_pm_template",{p_profile:profile,p_code:v.code,p_title:v.name,p_reference:v.reference,p_original:v.original||null,p_definition:def});
      },current,refresh);
    }
    function addSchedule(template){
      featureForm("pm.addSchedule",[field("task","text",true),field("reference","text",true),field("lastDate","date"),field("lastHours","number"),
        field("days","number"),field("months","number"),field("hours","number"),field("soonDays","number"),field("soonHours","number"),
        field("mode",[["",label("choose")],["any",label("any")],["all",label("all")]],true),field("description","text"),field("notes","text")],function(v){
        return rpc("create_pm_schedule",{p_template:template.id,p_task:v.task,p_reference:v.reference,p_last_date:v.lastDate||null,p_last_hours:optionalNumber(v.lastHours),
          p_days:optionalNumber(v.days),p_months:optionalNumber(v.months),p_hours:optionalNumber(v.hours),p_mode:v.mode,p_soon_days:optionalNumber(v.soonDays),p_soon_hours:optionalNumber(v.soonHours),p_description:v.description||null,p_notes:v.notes||null});
      },current,refresh);
    }
    function editOrder(template,order,schedule){
      var v=order||{}, statuses=[["",label("choose")],["done",label("status.done")],["not_done",label("status.not_done")],["n_a",label("status.n_a")],["needs_repair",label("status.needs_repair")]];
      var fields=[field("workRef","text",false,v.work_reference),field("performed","datetime-local",true,v.performed_at?localValue(v.performed_at):""),field("meterHours","number",false,v.hours),
        field("findings","textarea",false,v.findings),field("repair","textarea",false,v.repair),field("parts","textarea",false,v.parts),field("downtime","number",false,v.downtime_minutes)];
      template.source_definition.forEach(function(item,i){
        var a=(v.answers||{})[item.id]||{};
        fields.push({key:"answer-"+i,label:item.section+" · "+item.label,type:statuses,value:a.status});
        fields.push(Object.assign(field("note-"+i,"text",false,a.note),{label:label("notes")}));
        if(item.unit)fields.push({key:"reading-"+i,label:item.unit,type:"number",value:a.reading});
      });
      featureForm(order?"pm.editDraft":"pm.addDraft",fields,function(x){
        var answers={};
        template.source_definition.forEach(function(item,i){
          if(!x["answer-"+i])return;
          answers[item.id]={status:x["answer-"+i],note:x["note-"+i]||null};
          if(item.unit&&x["reading-"+i]!=="")Object.assign(answers[item.id],{reading:optionalNumber(x["reading-"+i]),unit:item.unit});
        });
        return rpc("save_pm_work_order",{p_order:order?order.id:null,p_template:template.id,p_schedule:order?order.schedule_id:schedule,p_revision:order?order.revision:0,
          p_reference:x.workRef||null,p_performed_at:new Date(x.performed).toISOString(),p_hours:optionalNumber(x.meterHours),p_answers:answers,p_findings:x.findings||null,p_repair:x.repair||null,p_parts:x.parts||null,p_downtime:optionalNumber(x.downtime)});
      },current,refresh);
    }
    function changeOrder(order,action,reasonRequired){
      featureForm("pm."+action,[field("notes","text",reasonRequired)],function(x){return rpc("transition_pm_order",{p_order:order.id,p_revision:order.revision,p_action:action,p_note:x.notes||null});},current,refresh);
    }
    refresh();
  }

  function mountComponents(parent, profileId, rig, viewClient, active) {
    var panel=el("section","asset-profile components-profile");parent.appendChild(panel);
    function current(){return active()&&panel.isConnected;}
    function refresh(){
      var data=window.RigApp.getData();
      if(!data)return;
      var groups=new Map(data.equipGroups.map(function(g){return [g.id,g];}));
      var options={legacy:data.equipment.filter(function(x){return x.rig===rig;}),
        items:data.equipItems.filter(function(x){return groups.has(x.grp)&&groups.get(x.grp).rig===rig;})};
      DB.componentContext(viewClient,profileId,options).then(function(d){
        if(!current()||!d)return;
        var raw = new Map(options.legacy.map(function(x){return ["equipment:"+x.id,x];}).concat(options.items.map(function(x){return ["equip_items:"+x.id,x];})));
        var records=new Map(d.profiles.map(function(x){return [x.id,raw.get(x.equipment_id?"equipment:"+x.equipment_id:"equip_items:"+x.item_id)];}));
        var label=function(id){var r=records.get(id);return r ? [r.name,r.serial||r.asset_no||r.id].join(" · ") : t("p.unset");};
        panel.replaceChildren(el("h3","",t("component.title")));
        if(!d.links.length)panel.appendChild(el("p","meta",t("component.empty")));
        d.links.forEach(function(x){
          var isChild=x.parent_id===profileId, parts=el("div","row");
          parts.append(el("span","",t(isChild?"component.child":"component.parent")),el("bdi","",label(isChild?x.component_id:x.parent_id)));panel.appendChild(parts);
        });
        if(!isEditor)return;
        var linked=new Set(d.links.map(function(x){return x.component_id;}));
        var candidates=d.profiles.filter(function(x){return x.id!==profileId&&!linked.has(x.id)&&records.get(x.id);}).map(function(x){return [x.id,label(x.id)];});
        if(!candidates.length){panel.appendChild(el("p","meta",t("component.noChoices")));return;}
        var add=el("button","chip gold-action",t("component.link"));add.type="button";panel.appendChild(add);
        add.addEventListener("click",function(){
          featureForm("component.link",[{key:"component",label:t("component.child"),type:[["",t("component.choose")]].concat(candidates),required:true},
            {key:"reason",label:t("component.reason"),required:true,max:2000}],function(v){
            return DB.equipmentRpc(viewClient,"link_equipment_component",{p_parent:profileId,p_component:v.component,p_reason:v.reason});
          },current,refresh);
        });
      }).catch(function(){if(current())panel.textContent=t("component.unavailable");});
    }
    refresh();
  }

  function mountSpecifications(parent,item,viewClient,active) {
    var panel=el("section","asset-profile specs-profile");parent.appendChild(panel);
    function current(){return active()&&panel.isConnected;}
    function refresh(){
      DB.specsFor(viewClient,item.id,item.grp).then(function(data){
        if(!current()||!data)return;
        panel.replaceChildren(el("h3","",t("spec.title")));
        if(!data.defs.length)panel.appendChild(el("p","meta",t("spec.empty")));
        data.defs.forEach(function (d) {
          var v=data.values.find(function(x){return x.definition_id===d.id;});
          var name=(lang()==="ar"?d.label_ar:d.label_en)+(d.unit?" ("+d.unit+")":"");
          var row=el("div","row");row.append(el("span","",name),el("bdi","",v?String(v.spec_value)+" · "+v.source_note:t("p.unset")));
          if(isEditor){
            var e=el("button","chip",t("edit.edit"));e.type="button";row.appendChild(e);
            e.addEventListener("click",function(){
              featureForm("spec.edit",[{key:"value",label:name,type:d.value_kind,value:v&&v.spec_value,required:true,max:2000},
                {key:"source",label:t("spec.source"),value:v&&v.source_note,required:true,max:500}],function(vals){
                return DB.equipmentRpc(viewClient,"save_equipment_spec_value",{p_item:item.id,p_definition:d.id,p_revision:v?v.revision:0,p_value:d.value_kind==="number"?Number(vals.value):vals.value,p_source:vals.source});
              },current,refresh);
            });
          }
          panel.appendChild(row);
        });
        if(!isEditor)return;
        var add=el("button","chip gold-action",t("spec.add"));add.type="button";panel.appendChild(add);
        add.addEventListener("click",function(){
          featureForm("spec.add",[
            {key:"key",label:t("spec.key"),required:true,max:63},
            {key:"ar",label:t("spec.ar"),required:true,max:120},
            {key:"en",label:t("spec.en"),required:true,max:120},
            {key:"kind",label:t("spec.kind"),required:true,type:[["text",t("spec.text")],["number",t("spec.number")]]},
            {key:"unit",label:t("spec.unit"),max:24}
          ],function(v){return DB.equipmentRpc(viewClient,"add_equipment_spec_definition",{p_category:item.grp,p_key:v.key,p_ar:v.ar,p_en:v.en,p_kind:v.kind,p_unit:v.unit||null});},current,refresh);
        });
      }).catch(function(){if(current()) panel.textContent=t("spec.unavailable");});
    }
    refresh();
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

  function mountRigSummary(parent, rig) {
    if (!client || !rig) return;
    var readClient=client, mount=mountVersion;
    var box=el("details","card rig-summary");box.appendChild(el("summary","",t("summary.title")));
    var body=el("div");box.appendChild(body);parent.appendChild(box);
    var loading=false, read=false;
    box.addEventListener("toggle",function(){
      if(!box.open||loading||read)return;
      loading=true; body.textContent=t("summary.loading");
      DB.equipmentRpc(readClient,"rig_work_summary",{p_rig:rig.id}).then(function(r){
        if(mount!==mountVersion||!box.isConnected)return;
        read=true;body.replaceChildren();
        var fmt=new Intl.NumberFormat(lang());
        ["legacy_assets","categorized_assets","profiles","status_unrecorded","identification_incomplete","current_documents","staged_documents","work_for_review","work_returned","approved_history"].forEach(function(k){
          if(r[k]==null)return;
          var row=el("div","row");row.append(el("span","",t("summary."+k)),el("bdi","",fmt.format(r[k])));body.appendChild(row);
        });
        body.appendChild(el("p","meta",t("summary.caveat")));
      }).catch(function(e){
        if(mount!==mountVersion||!box.isConnected)return;
        body.textContent=t(["PGRST202","42883"].includes(e.code)?"summary.notReady":"summary.unavailable");
      }).finally(function(){loading=false;});
    });
  }

  function pRigEquipment(panel) { return panel.split(":")[0] === "rig-equipment"; }
  function mountImportReview(parent) {
    var currentClient=client, epoch=mountVersion;
    var host=el("details","card import-review");parent.appendChild(host);
    host.appendChild(el("summary","",t("import.title")));
    var list=el("div");host.appendChild(list);
    function active(){return host.isConnected&&epoch===mountVersion;}
    var after=null;
    function refresh(){
      var q=currentClient.from("rig_import_review").select("*").order("id",{ascending:true}).limit(25);
      if(after)q=q.gt("id",after);
      DB.optionalData(q).then(function(rows){
        if(!active()||!rows){if(active())host.hidden=true;return;}
        list.replaceChildren();
        var nav=el("div","edrow");
        if(after){var first=el("button","chip",t("import.first"));first.type="button";first.addEventListener("click",function(){after=null;refresh();});nav.appendChild(first);}
        if(rows.length===25){var next=el("button","chip",t("import.next"));next.type="button";next.addEventListener("click",function(){after=rows[rows.length-1].id;refresh();});nav.appendChild(next);}
        list.appendChild(nav);
        if(!rows.length)list.appendChild(el("p","meta",t("import.empty")));
        rows.forEach(function(r){
          var card=el("article","card");
          card.append(el("h3","",r.original_name),el("bdi","meta",r.archive_name+" · "+r.original_path),el("p","meta",t("import.state."+r.state)));
          if(r.hold_reason)card.appendChild(el("bdi","meta",r.hold_reason));
          if(r.classification) card.appendChild(el("p","meta",t("import.kind."+r.classification)+" · "+(r.reason||"")));
          if(r.state==="needs_review"){
            var check=el("button","chip gold-action",t("import.review"));check.type="button";card.appendChild(check);
            check.addEventListener("click",function(){
              featureForm("import.review",[{key:"asset",label:t("import.profile"),required:true},
                {key:"kind",label:t("import.class"),type:[["",t("pm.choose")],["template",t("import.kind.template")],["historical_record",t("import.kind.historical_record")],["reference",t("import.kind.reference")]],required:true},
                {key:"reason",label:t("import.evidence"),required:true,max:2000}],function(v){
                return DB.equipmentRpc(currentClient,"review_rig_import_member",{p_row:r.id,p_asset:v.asset,p_kind:v.kind,p_reason:v.reason});
              },active,refresh);
            });
          }
          list.appendChild(card);
        });
      }).catch(function(){if(active())list.textContent=t("import.error");});
    }
    host.addEventListener("toggle",function(){if(host.open)refresh();});
  }

  window.RigEdit = {
    mountAssetProfile: mountAssetProfile,
    mountRigSummary: mountRigSummary,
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
