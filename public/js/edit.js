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
        if(!(spec.editOnly&&["equipment","equip_items"].includes(spec.table)))bar.appendChild(eb);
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
        if(source==="equipment"&&profile)val("tree.status",profile.legacy_status?t("status."+profile.legacy_status):null);
        if(profile)val("import.profile",profile.id);
        fields.forEach(function (key) { val(labels[key], profile && profile[key]); });
        if(isEditor)mountEquipmentEditHistory(section,source,row.id,viewClient,active);
      } else if(profile) section.replaceChildren();
      else section.appendChild(el("p","meta",t("profile.requiredForWorkflow")));
      if (message) { var status = el("div", "edmsg", message); status.setAttribute("role", "status"); section.appendChild(status); }
      if ((!subview || subview === "profile") && source === "equip_items" && row.grp) mountSpecifications(section, row, viewClient, active);
      if (profile) {
        if(!subview || subview === "profile") { mountEquipmentPhoto(section,profile,viewClient,active); mountEquipmentLifecycle(section,profile.id,viewClient,active); mountMeterReadings(section, profile.id, viewClient, active); mountComponents(section, profile.id, rig, viewClient, active); }
        if(!subview || subview === "library" || subview.startsWith("lib-")) mountTechnicalLibrary(section, profile.id, viewClient, active, subview && subview.startsWith("lib-") ? subview.slice(4) : null);
        if(!subview || subview.startsWith("pm")) mountPreventiveMaintenance(section, profile.id, viewClient, active, subview);
        if(subview==="pm-templates"){
          var sources=el("details","asset-profile pm-sources");sources.appendChild(el("summary","",t("pm.sourceFiles")));section.appendChild(sources);
          sources.addEventListener("toggle",function(){if(sources.open&&!sources.querySelector(".library-profile"))mountTechnicalLibrary(sources,profile.id,viewClient,active,"maintenance");});
        }
        if(!subview || subview === "spares") mountSpareParts(section,profile.id,viewClient,active);
      }
      if (!isEditor || (subview && subview!=="profile" && profile)) return;
      var edit=el("button","chip gold-action",t("profile.edit"));edit.type="button";
      section.insertBefore(edit,section.children[1]||null);
      edit.onclick=async function(){
        edit.disabled=true;
        try{
          var snap=await DB.equipmentRpc(viewClient,"equipment_edit_snapshot",{p_source:source,p_id:row.id});
          if(!active())return;
          openEquipmentProfileForm(section,viewClient,source,row.id,snap,active,edit);
        }catch(e){if(active()){edit.disabled=false;section.insertBefore(el("p","edmsg",t(e&&["PGRST202","42883"].includes(e.code)?"summary.notReady":"edit.error")),section.children[2]||null);}}
      };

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

  function mountEquipmentEditHistory(section,source,id,viewClient,active){
    var details=el("details","asset-profile equipment-edit-history"), body=el("div");
    details.append(el("summary","",t("profile.audit")),body);section.appendChild(details);
    var loading=false, before=null;
    async function load(append){
      if(loading)return;loading=true;
      var button=body.querySelector("button");if(button)button.remove();
      var status=el("p","meta",t("summary.loading"));body.appendChild(status);
      try{
        var q=viewClient.from("change_log").select("id,at,action,reason,diff").eq("table_name",source).eq("record_id",id).order("id",{ascending:false}).limit(21);
        if(before!=null)q=q.lt("id",before);
        var result=await q;if(result.error)throw result.error;
        if(!active()||!details.isConnected)return;
        status.remove();if(!append)body.replaceChildren();
        var records=result.data||[];
        if(!records.length&&!append)body.appendChild(el("p","meta",t("profile.auditEmpty")));
        records.slice(0,20).forEach(function(record){
          var event=el("details","profile-audit-event");
          var title=[new Date(record.at).toLocaleString(lang()),t("profile.action."+record.action),record.reason].filter(Boolean).join(" · ");
          event.appendChild(el("summary","",title));
          var before=record.diff&&record.diff.before, after=record.diff&&record.diff.after;
          var count=0;
          if(before&&after){
            var fields={name:"f.name",manufacturer:"f.manufacturer",model:"f.model",serial:"f.serial",asset_no:"f.asset",status:"tree.status",legacy_status:"tree.status",department:"profile.department",location:"tree.location",installed_on:"profile.installed",commissioned_on:"profile.commissioned",notes:"profile.notes"};
            Object.keys(fields).forEach(function(k){
              var b=(before.profile&&before.profile[k])??(before.source&&before.source[k])??null;
              var a=(after.profile&&after.profile[k])??(after.source&&after.source[k])??null;
              if(a===b)return;
              var line=el("div","row"), values=el("span","profile-audit-values");
              function showValue(label,value){var cell=el("span");cell.append(el("span","meta",t(label)+": "),el("bdi","",value??t("p.unset")));values.appendChild(cell);}
              if(k==="status"||k==="legacy_status"){b=b?t("status."+b):null;a=a?t("status."+a):null;}
              showValue("profile.auditBefore",b);showValue("profile.auditAfter",a);
              line.append(el("span","",t(fields[k])),values);event.appendChild(line);count++;
            });
          }
          if(!count)event.appendChild(el("p","meta",t("profile.auditNoDiff")));
          body.appendChild(event);
        });
        if(records.length>20){before=records[19].id;var more=el("button","chip",t("profile.auditMore"));more.type="button";more.onclick=function(){load(true);};body.appendChild(more);}
      }catch(_){if(active()&&details.isConnected)status.textContent=t("summary.unavailable");}
      finally{loading=false;}
    }
    details.addEventListener("toggle",function(){if(details.open){before=null;load(false);}});
  }

  function openEquipmentProfileForm(section,viewClient,source,id,snap,active,edit){
    var original=snap.source, info=snap.profile||{}, typed=source==="equip_items";
    var form=el("form","equipment-profile-form"), inputs={};
    form.appendChild(el("h3","",t("profile.edit")+" · "+original.name));
    var names=[['name','f.name'],['manufacturer','f.manufacturer'],['model','f.model'],['serial','f.serial'],['asset_no','f.asset'],['status','tree.status']];
    var placements=[['department','profile.department'],['location','tree.location'],['installed_on','profile.installed','date'],['commissioned_on','profile.commissioned','date'],['notes','profile.notes','textarea']];
    function group(title){var box=el("fieldset","profile-fields"), grid=el("div","profile-grid");box.append(el("legend","",t(title)),grid);form.appendChild(box);return grid;}
    function field(grid,key,label,kind,value){
      var wrap=el("div",kind==="textarea"?"profile-wide":""), input=el(kind==="textarea"?"textarea":kind==="select"?"select":"input","edin"), title=el("label","edlabel",t(label));
      input.id="asset-edit-"+key;title.htmlFor=input.id;input.dir="auto";
      if(kind==="select"){
        var empty=el("option","",t("p.unset"));empty.value="";input.appendChild(empty);
        STATUSES.forEach(function(code){var choice=el("option","",t("status."+code));choice.value=code;input.appendChild(choice);});
      }else if(kind!=="textarea")input.type=kind||"text";
      input.value=value==null?"":value;input.maxLength=key==="notes"?4000:key==="reason"?2000:key==="name"?250:500;
      if(key==="name")input.required=true;
      inputs[key]=input;wrap.append(title,input);grid.appendChild(wrap);return wrap;
    }
    var identity=group("profile.identity");names.forEach(function(pair){var k=pair[0];field(identity,k,pair[1],k==="status"?"select":"text",k==="name"||typed?original[k]:k==="status"?info.legacy_status:info[k]);});
    var placement=group("profile.placement");
    field(placement,"rig","f.rig","text",snap.rig).appendChild(el("p","meta",t("profile.rigLocked")));inputs.rig.readOnly=true;
    placements.forEach(function(pair){field(placement,pair[0],pair[1],pair[2],info[pair[0]]);});
    var operations=group("profile.operating");
    var row=field(operations,"hours","f.rhours","text",typed?original.hours:null);inputs.hours.readOnly=true;
    row.appendChild(el("p","meta",t("profile.hoursHistory")));
    var latest=info.id?DB.loadMeterReadings(viewClient,info.id):Promise.resolve(null);
    latest.then(function(d){if(active()&&form.isConnected&&d&&d.rows&&d.rows.length)inputs.hours.value=d.rows[0].hours;}).catch(function(){if(active()&&form.isConnected)row.appendChild(el("p","meta",t("meter.unavailable")));});
    field(operations,"reason","edit.reason","text","");
    var note=el("p","meta",t("profile.editScope"));form.appendChild(note);
    var actions=el("div","edrow"), save=el("button","chip on",t("edit.save")), cancel=el("button","chip",t("edit.cancel")), status=el("p","edmsg");
    save.type="submit";cancel.type="button";status.setAttribute("role","status");actions.append(save,cancel);form.append(actions,status);
    cancel.onclick=function(){form.remove();edit.disabled=false;edit.focus();};
    form.onsubmit=async function(ev){
      ev.preventDefault();if(!active()||!form.isConnected)return;
      var core={},profile={};names.forEach(function(f){core[f[0]]=inputs[f[0]].value.trim()||null;});placements.forEach(function(f){profile[f[0]]=inputs[f[0]].value.trim()||null;});
      if(!core.name){status.textContent=t("edit.missing");return;}
      save.disabled=cancel.disabled=true;status.textContent="";
      try{
        await DB.equipmentRpc(viewClient,"save_equipment_profile_edit",{p_source:source,p_id:id,p_updated_at:original.updated_at,p_version:info.version||0,p_core:core,p_profile:profile,p_reason:inputs.reason.value.trim()||null});
      }catch(e){if(active()){save.disabled=cancel.disabled=false;status.textContent=t(e.code==="40001"?"profile.stale":"edit.error");}return;}
      if(!active())return;
      save.disabled=true;cancel.disabled=false;status.textContent=t("edit.saved");
      try{
        var data=await DB.fetchAll(viewClient);if(active()){window.RigApp.setData(data);document.getElementById("save-status").textContent=t("edit.saved");}
      }catch(_){if(active())status.textContent=t("profile.savedRefresh");}
    };
    edit.after(form);inputs.name.focus({preventScroll:true});form.scrollIntoView({block:"start"});
  }

  function featureForm(title, fields, action, active, done) {
    closeForm();
    var form=el("div","edform");form.appendChild(el("h3","",t(title)));
    var inputs={};
    fields.forEach(function (f) {
      if(f.type==="display") {var caption=el("p","edlabel",f.label), fixed=el("p","feature-static");fixed.appendChild(el("bdi","",f.value));form.append(caption,fixed);return;}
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
      var vals={};fields.forEach(function(f){if(f.type!=="display")vals[f.key]=f.type==="file"?inputs[f.key].files[0]:inputs[f.key].value.trim();});
      if (fields.some(function(f){return f.required&&!vals[f.key];})){status.textContent=t("edit.missing");return;}
      save.disabled=cancel.disabled=true;
      Promise.resolve().then(function(){return action(vals);}).then(function(){if(active()){closeForm();done();}})
        .catch(function(e){if(active()){save.disabled=cancel.disabled=false;status.textContent=t(e.code==="40001"?"profile.stale":e.code==="FILE_INVALID"?"library.invalid":e.code==="FILE_STAGE_ONLY"?"library.uploadFailed":"edit.error");}});
    });
    document.getElementById("dashboard-page").appendChild(form);openForm=form;var first=Object.values(inputs)[0];if(first)first.focus();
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
  var pdfBase=new URL("public/js/vendor/pdfjs-6.5.438/",document.baseURI).href;
  async function mountPdfPreview(host, bytes, name, active, header) {
    var renderer=await import(pdfBase+"pdf.min.mjs");
    if(!active())return;
    renderer.GlobalWorkerOptions.workerSrc=pdfBase+"pdf.worker.min.mjs";
    // Render to pixels only. Do not build PDF action, form, attachment, link,
    // annotation or scripting layers. The original is never framed as HTML.
    var loading=renderer.getDocument({data:bytes,standardFontDataUrl:pdfBase+"standard_fonts/",wasmUrl:pdfBase+"wasm/",iccUrl:pdfBase+"iccs/",enableXfa:false,useSystemFonts:false,disableFontFace:true,maxImageSize:20000000,canvasMaxAreaInBytes:32000000,stopAtErrors:true});
    var dead=false, job=null, timeout=null;
    function stopTimer(){if(timeout!=null){clearTimeout(timeout);timeout=null;}}
    function dispose(){if(dead)return;dead=true;stopTimer();if(job)job.cancel();observer.disconnect();void loading.destroy().catch(function(){});}
    function armTimer(){stopTimer();timeout=setTimeout(function(){if(active())host.textContent=t("library.previewFailed");dispose();},12000);}
    var observer=new MutationObserver(function(){if(!active()||!host.isConnected)dispose();});
    observer.observe(document.body,{childList:true,subtree:true});
    try {
      armTimer();
      var pdf=await loading.promise;
      if(dead||!active())return dispose();
      var controls=el("div","edrow"), prev=el("button","chip",t("library.prevPage")), next=el("button","chip",t("library.nextPage")), print=el("button","chip",t("library.printPage"));
      var info=el("bdi","meta"), canvas=el("canvas","library-pdf-canvas");
      canvas.setAttribute("role","img");
      info.setAttribute("role","status");
      prev.type=next.type=print.type="button";
      var currentPage=1;
      var prepare=el("button","chip",t("library.preparePrint")), output=el("button","chip",t("library.printAll")), alert=el("p","meta");
      var start=el("input","edin"), end=el("input","edin"), ready=null;
      prepare.type=output.type="button";output.disabled=true;alert.setAttribute("role","status");
      start.type=end.type="number";start.min=end.min="1";start.max=end.max=String(pdf.numPages);start.value="1";end.value=String(Math.min(pdf.numPages,20));
      var from=el("label","",t("library.rangeStart")), to=el("label","",t("library.rangeEnd"));from.append(start);to.append(end);
      var bar=el("div","edrow library-print-range");bar.append(from,to,prepare,output);
      function resetBatch(){ready=null;output.disabled=true;alert.textContent="";}
      start.oninput=end.oninput=resetBatch;
      function busy(flag){prev.disabled=flag||currentPage<=1;next.disabled=flag||currentPage>=pdf.numPages;print.disabled=prepare.disabled=start.disabled=end.disabled=flag;}
      async function draw(target,n,maxSize){
        var page=await pdf.getPage(n);if(dead)throw Error();
        var raw=page.getViewport({scale:1});
        var viewport=page.getViewport({scale:Math.min(2,maxSize/Math.max(raw.width,raw.height))});
        if(!Number.isFinite(viewport.width)||!Number.isFinite(viewport.height)||viewport.width<1||viewport.height<1)throw Error();
        target.width=Math.ceil(viewport.width);target.height=Math.ceil(viewport.height);
        job=page.render({canvas:target,viewport:viewport,annotationMode:renderer.AnnotationMode.DISABLE});
        await job.promise;job=null;page.cleanup();
      }
      async function render(n){
        armTimer();busy(true);await draw(canvas,n,1500);stopTimer();if(dead)return;currentPage=n;
        info.textContent=t("library.page")+" "+n+" / "+pdf.numPages;
        canvas.setAttribute("aria-label",name+" · "+info.textContent);
        host.dataset.renderedPage=String(n);
        busy(false);
      }
      function safeRender(n){render(n).catch(function(){if(!dead){host.textContent=t("library.previewFailed");dispose();}});}
      prev.onclick=function(){safeRender(currentPage-1);};next.onclick=function(){safeRender(currentPage+1);};
      print.onclick=function(){if(!printLibraryImage(canvas.toDataURL("image/png"),name+" · "+info.textContent))info.textContent=t("pm.printBlocked");};
      prepare.onclick=async function(){
        resetBatch();var first=Number(start.value),last=Number(end.value);
        if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first||last>pdf.numPages||last-first>=20){alert.textContent=t("library.printLimit");return;}
        busy(true);
        var pages=[], raster=document.createElement("canvas"), bytesUsed=0;
        try{
          for(var n=first;n<=last;n++){
            if(dead||!active())return;
            alert.textContent=t("library.page")+" "+n+" / "+last;armTimer();await draw(raster,n,1100);stopTimer();
            var url=raster.toDataURL("image/png");bytesUsed+=url.length;
            if(!url.startsWith("data:image/png;")||bytesUsed>24000000)throw Error();
            pages.push({src:url,title:name+" · "+n});
          }
          ready=pages;output.disabled=false;alert.textContent=t("library.readyPrint");
        }catch(_){if(!dead)alert.textContent=t("library.previewFailed");}
        finally{stopTimer();raster.width=raster.height=0;if(!dead)busy(false);}
      };
      output.onclick=function(){if(ready&&!printLibraryBatch(ready,name))alert.textContent=t("pm.printBlocked");};
      controls.append(prev,info,next,print);
      if(header)host.replaceChildren(header,controls,bar,alert,canvas);else host.replaceChildren(controls,bar,alert,canvas);
      await render(1);
    } catch(e){if(dead)return;dispose();throw e;}
  }
  function printLibraryBatch(pages,title){
    var view=window.open("about:blank","_blank");if(!view)return false;
    view.opener=null;
    var doc=view.document;doc.title=title;doc.documentElement.lang=lang();doc.documentElement.dir=lang()==="ar"?"rtl":"ltr";
    var css=doc.createElement("style");css.textContent="body{margin:12px;font:14px system-ui,sans-serif}img{display:block;max-width:100%;max-height:255mm;object-fit:contain;margin:auto}section{break-inside:avoid}section+section{break-before:page}@page{size:A4;margin:10mm}@media print{button{display:none}body{margin:0}}";doc.head.appendChild(css);
    var print=doc.createElement("button"), container=doc.createElement("main");print.type="button";print.textContent=t("library.printAll");print.disabled=true;print.onclick=function(){view.print();};
    doc.body.append(print,container);
    var loads=pages.map(function(page){var section=doc.createElement("section"), img=doc.createElement("img");img.alt=page.title;img.src=page.src;section.appendChild(img);container.appendChild(section);return img.decode();});
    Promise.all(loads).then(function(){print.disabled=false;}).catch(function(){print.textContent=t("library.previewFailed");});return true;
  }
  function printLibraryImage(src,title) {
    var view=window.open("about:blank","_blank");if(!view)return false;
    view.opener=null;
    var doc=view.document;doc.title=title;doc.documentElement.lang=lang();doc.documentElement.dir=lang()==="ar"?"rtl":"ltr";
    var css=doc.createElement("style");css.textContent="body{margin:12px;font:14px system-ui,sans-serif}img{display:block;max-width:100%;max-height:240mm;object-fit:contain;margin:0 auto}button{margin-bottom:12px}@page{size:A4;margin:10mm}@media print{button{display:none}body{margin:0}}";doc.head.appendChild(css);
    var button=doc.createElement("button"), img=doc.createElement("img");button.type="button";button.textContent=t("library.print");button.disabled=true;button.onclick=function(){view.print();};
    img.alt=title;img.onload=function(){button.disabled=false;};img.onerror=function(){button.textContent=t("library.previewFailed");};
    doc.body.append(button,img);img.src=src;return true;
  }
  function mountEquipmentLifecycle(parent,profile,viewClient,active){
    var panel=el("details","asset-profile rig-summary lifecycle-profile"), body=el("div");
    panel.append(el("summary","",t("life.title")),body);parent.appendChild(panel);
    var kinds=["service","oil","filter","major_repair","overhaul","fault","repair"], loading=false;
    var fields="id,kind,occurred_on,source_note,notes";
    function here(){return active()&&panel.isConnected;}
    async function load(){
      if(loading)return;loading=true;body.textContent=t("summary.loading");
      function query(){return viewClient.from("equipment_lifecycle_events").select(fields).eq("profile_id",profile).order("occurred_on",{ascending:false}).order("id",{ascending:false});}
      try{
        var data=await Promise.all([query().limit(26)].concat(kinds.slice(0,5).map(function(kind){return query().eq("kind",kind).limit(1);})));if(!here())return;
        if(data.some(function(res){return res.error;}))throw Error();
        body.replaceChildren(el("p","meta",t("life.caveat")));
        var rollup=el("dl","lifecycle-rollup");
        kinds.slice(0,5).forEach(function(k,i){var event=data[i+1].data[0], label=el("dt","",t("life."+k)), value=el("dd");
          if(event){var date=el("time","",event.occurred_on);date.dir="ltr";date.dateTime=event.occurred_on;value.appendChild(date);}else{value.textContent=t("p.unset");}
          rollup.append(label,value);
        });body.appendChild(rollup);
        var list=el("ol","meter-list"), older=el("button","chip",t("profile.auditMore")), oldest=null;
        older.type="button";
        function renderRows(rows){
          rows.slice(0,25).forEach(function(x){
            var item=el("li"), grid=el("div","lifecycle-event-grid"), date=el("time","lifecycle-event-date",x.occurred_on);
            date.dateTime=x.occurred_on;date.dir="ltr";
            var kind=el("strong","lifecycle-event-kind",t("life."+x.kind)), source=el("bdi","lifecycle-event-source",x.source_note);source.dir="auto";
            grid.append(date,kind,source);
            if(x.notes){var note=el("bdi","lifecycle-event-note",x.notes);note.dir="auto";grid.appendChild(note);}
            item.appendChild(grid);list.appendChild(item);oldest=x;
          });
          older.hidden=rows.length<26;
        }
        older.onclick=async function(){
          if(!oldest||!here())return;older.disabled=true;
          try{
            var next=await query().or("occurred_on.lt."+oldest.occurred_on+",and(occurred_on.eq."+oldest.occurred_on+",id.lt."+oldest.id+")").limit(26);
            if(next.error)throw Error();if(here()&&older.isConnected)renderRows(next.data);
          }catch(_){if(here()&&older.isConnected)older.after(el("p","meta",t("summary.unavailable")));}finally{older.disabled=false;}
        };
        renderRows(data[0].data);
        body.append(el("h4","",t("life.recent")),list,older);
        if(!isEditor)return;
        var add=el("button","chip gold-action",t("life.add"));add.type="button";body.appendChild(add);
        add.onclick=function(){featureForm("life.add",[{key:"kind",label:t("life.kind"),type:[["",t("pm.choose")]].concat(kinds.map(function(k){return [k,t("life."+k)];})),required:true},{key:"date",label:t("f.date"),type:"date",required:true},{key:"source",label:t("spec.source"),max:500,required:true},{key:"notes",label:t("profile.notes"),type:"textarea",max:2000}],function(v){return DB.equipmentRpc(viewClient,"record_equipment_lifecycle_event",{p_profile:profile,p_kind:v.kind,p_date:v.date,p_source:v.source,p_notes:v.notes||null});},here,load);};
      }catch(_){if(here())body.textContent=t("summary.unavailable");}finally{loading=false;}
    }
    panel.addEventListener("toggle",function(){if(panel.open)load();});
  }
  function mountEquipmentPhoto(parent,profile,viewClient,active){
    var host=el("section","asset-profile equipment-photo");host.append(el("h3","",t("profile.photo")));parent.appendChild(host);
    var selected=profile.photo_version_id||null;
    function here(){return active()&&host.isConnected;}
    async function load(){
      try{
        var rows=await DB.optionalData(viewClient.from("technical_document_assets").select("technical_documents(archived_at,technical_document_versions(*))").eq("profile_id",profile.id));
        if(!here()||!rows)return;
        var allowed=rows.flatMap(function(r){var d=r.technical_documents;return d&&!d.archived_at?d.technical_document_versions||[]:[];}).filter(function(v){return ["current","superseded"].includes(v.state)&&["image/png","image/jpeg"].includes(v.mime_type);});
        host.replaceChildren(el("h3","",t("profile.photo")));
        var image=allowed.find(function(v){return v.id===selected;});
        var status=el("p","meta",image?image.original_name:t("p.unset"));host.appendChild(status);
        if(isEditor&&allowed.length){var edit=el("button","chip gold-action",t("profile.choosePhoto"));edit.type="button";host.appendChild(edit);edit.onclick=function(){featureForm("profile.choosePhoto",[{key:"image",label:t("profile.photo"),type:[["",t("p.unset")]].concat(allowed.map(function(v){return [v.id,[v.original_name,v.revision,t("library.state."+v.state)].filter(Boolean).join(" · ")];})),value:selected||""},{key:"reason",label:t("edit.reason"),max:2000}],function(v){return DB.equipmentRpc(viewClient,"set_equipment_photo",{p_profile:profile.id,p_version:v.image||null,p_expected:selected,p_reason:v.reason||null}).then(function(){selected=v.image||null;});},here,load);};}
        if(!image){if(isEditor&&!allowed.length)host.appendChild(el("p","meta",t("profile.photoInstructions")));return;}
        var res=await viewClient.storage.from(DOC_BUCKET).download(image.object_key);if(res.error)throw res.error;
        var file=new File([res.data],image.original_name,{type:image.mime_type}), digest=await fingerprintOriginal(file);
        if(!here()||image.id!==selected)return;
        if(file.size!==Number(image.object_bytes)||digest.sha!==image.content_sha256||digest.mime!==image.mime_type)throw Error();
        var visual=el("img","rig-library-preview"), url=URL.createObjectURL(file);visual.alt=t("profile.photo");
        visual.onload=visual.onerror=function(){URL.revokeObjectURL(url);};visual.src=url;host.appendChild(visual);
      }catch(_){if(here())host.appendChild(el("p","meta",t("profile.photoFailed")));}
    }
    load();
  }
  function mountTechnicalLibrary(parent,profile,viewClient,active,onlyCategory) {
    var panel=el("section","asset-profile library-profile"), closePreview=null;parent.appendChild(panel);
    function current(){return active()&&panel.isConnected;}
    var searchValue="",generation=0;
    function refresh(){
      var setup=++generation;
      if(closePreview)closePreview();
      panel.replaceChildren(el("p","meta",t("summary.loading")));
      DB.equipmentRpc(viewClient,"is_rig_document_verifier",{}).then(function(canVerify){
          if(!current()||setup!==generation)return;
          if(closePreview)closePreview();
          panel.replaceChildren(el("h3","",t("library.title")));
          var filter=el("input","edin");filter.type="search";filter.maxLength=250;filter.value=searchValue;filter.placeholder=t("library.search");filter.setAttribute("aria-label",filter.placeholder);
          var lists=el("div");panel.append(filter,lists);
          var categories=onlyCategory?[onlyCategory]:["maintenance","parts","operation"], searchGeneration=0, searchTimer;
          function show(){
            var request=++searchGeneration, needle=searchValue;
            if(closePreview)closePreview();lists.replaceChildren();
            categories.forEach(function(cat){
              var box=el("section","asset-profile library-category");box.appendChild(el("h3","",t("library."+cat)));
              var docList=el("div");box.appendChild(docList);
              function shown(){return current()&&setup===generation&&request===searchGeneration&&box.isConnected;}
              async function fetchDocs(after){
                var status=el("p","meta",t("summary.loading"));status.setAttribute("role","status");docList.appendChild(status);
                try{
                  var rows=await DB.equipmentRpc(viewClient,"technical_library_page",{p_profile:profile,p_category:cat,p_search:needle,p_after:after});
                  if(!shown())return;status.remove();
                  if(!rows.length&&!after)docList.appendChild(el("p","meta",t("library.empty")));
                  rows.slice(0,20).forEach(renderDoc);
                  if(rows.length>20){var more=el("button","chip",t("library.moreDocs"));more.type="button";more.onclick=function(){more.remove();fetchDocs(rows[19].id);};docList.appendChild(more);}
                }catch(_){if(shown())status.textContent=t("library.unavailable");}
              }
              function renderDoc(doc){
                var block=el("article","card library-document");block.appendChild(el("h3","",doc.title));
                var meta=[doc.document_number,doc.manufacturer,doc.model,doc.language].filter(Boolean).join(" · ");
                if(meta)block.appendChild(el("bdi","meta",meta));
                if(doc.notes)block.appendChild(el("p","meta",doc.notes));
                var updated=el("p","meta",t("library.updated")+": ");updated.appendChild(el("bdi","",(doc.updated_at||"").slice(0,10)));block.appendChild(updated);
                var vList=el("div"), footer=el("div","edrow library-version-actions");block.append(vList,footer);docList.appendChild(block);
                var canLink=false;
                async function fetchVersions(cursor){
                  var note=el("p","meta",t("summary.loading"));vList.appendChild(note);
                  try{
                    var rows=await DB.equipmentRpc(viewClient,"technical_version_page",{p_document:doc.id,p_date:cursor?cursor.created_at:null,p_after:cursor?cursor.id:null});
                    if(!shown()||!block.isConnected)return;note.remove();
                    rows.slice(0,20).forEach(renderVersion);
                    if(isEditor&&!canLink&&rows.some(function(v){return v.state==="current"||v.state==="superseded";})){
                      canLink=true;var link=el("button","chip",t("library.linkAsset"));link.type="button";link.onclick=function(){openLink(doc,block,link);};footer.appendChild(link);
                    }
                    if(rows.length>20){var more=el("button","chip",t("library.moreVersions"));more.type="button";more.onclick=function(){more.remove();fetchVersions(rows[19]);};vList.appendChild(more);}
                  }catch(_){if(shown()&&block.isConnected)note.textContent=t("library.unavailable");}
                }
                function renderVersion(v){
                  var line=el("div","library-version");
                  var actions=el("div","edrow library-version-actions");
                  var info=el("div","library-version-info");info.appendChild(el("bdi","",[v.original_name,v.revision,v.issue_date,t("library.state."+v.state)].filter(Boolean).join(" · ")));line.append(info,actions);
                  var about=el("p","meta",t("library.uploaded")+": ");
                  var uploadDate=el("time","library-date",String(v.created_at||"").slice(0,10));uploadDate.dir="ltr";about.append(uploadDate," · ",el("bdi","",v.uploaded_by));info.appendChild(about);
                  if(v.reason)info.appendChild(el("p","meta",t("library.reason")+": "+v.reason));
                  if(v.mime_type==="application/pdf"&&(isEditor||canVerify)){var versionRef=el("p","meta",t("library.officeVerifiedPdfId")+": ");versionRef.appendChild(el("bdi","",v.id));info.appendChild(versionRef);}
                  if(v.state==="current"||v.state==="superseded"||(v.state==="staged"&&canVerify)){
                    var download=el("button","chip",t("library.download"));download.type="button";
                    download.addEventListener("click",async function(){
                      download.disabled=true;
                      try {
                        var res=await viewClient.storage.from(DOC_BUCKET).download(v.object_key);
                        if(res.error)throw res.error;
                        var check=await fingerprintOriginal(new File([res.data],v.original_name,{type:v.mime_type}));
                        if(!shown()||!block.isConnected)return;
                        if(res.data.size!==Number(v.object_bytes)||check.sha!==v.content_sha256||check.mime!==v.mime_type)throw Error();
                        var url=URL.createObjectURL(new Blob([res.data],{type:"application/octet-stream"}));
                        var a=el("a");a.href=url;a.download=v.original_name;a.rel="noopener";a.click();setTimeout(function(){URL.revokeObjectURL(url);},60000);
                      } catch(_) { if(shown()&&block.isConnected)line.appendChild(el("span","edmsg",t("library.downloadFailed"))); }
                      finally {download.disabled=false;}
                    });
                    actions.appendChild(download);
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
                        if(!shown()||!block.isConnected||hex!==v.content_sha256)throw Object.assign(Error(),{code:"FILE_INVALID"});
                        return DB.equipmentRpc(viewClient,"verify_technical_document",{p_version:v.id,p_verified_sha:hex,p_verified_bytes:bytes.length,p_verification_note:vals.reason});
                      },function(){return shown()&&block.isConnected;},refresh);
                    });
                    actions.appendChild(review);
                  }
                  if(v.state==="current"||v.state==="superseded"){
                    var isImage=["image/png","image/jpeg"].includes(v.mime_type), isPdf=v.mime_type==="application/pdf";
                    if(!isImage&&!isPdf)mountOfficeRendition(v,line,actions,canVerify,function(){return shown()&&block.isConnected;});
                    else {
                      var preview=el("button","chip",t(isImage?"library.preview":"library.pdfPreview"));preview.type="button";
                      preview.setAttribute("aria-expanded","false");
                      var host=null;
                      preview.onclick=async function(){
                        if(host&&host.isConnected){closeThis();return;}
                        if(closePreview)closePreview();
                        function closeThis(){if(host)host.remove();host=null;preview.setAttribute("aria-expanded","false");if(closePreview===closeThis)closePreview=null;}
                        closePreview=closeThis;
                        var area=el("div","library-preview-area",t("summary.loading"));area.setAttribute("role","region");area.setAttribute("aria-label",v.original_name);
                        host=area;line.after(area);preview.setAttribute("aria-expanded","true");
                        function here(){return shown()&&area.isConnected&&host===area;}
                        try {
                          var res=await viewClient.storage.from(DOC_BUCKET).download(v.object_key);
                          if(res.error)throw res.error;
                          var file=new File([res.data],v.original_name,{type:v.mime_type}), checked=await fingerprintOriginal(file);
                          if(!here())return;
                          if(file.size!==Number(v.object_bytes)||checked.sha!==v.content_sha256||checked.mime!==v.mime_type)throw Error();
                          if(isPdf){await mountPdfPreview(area,new Uint8Array(await file.arrayBuffer()),v.original_name,here);return;}
                          var image=el("img","rig-library-preview"), print=el("button","chip",t("library.print"));
                          print.type="button";print.disabled=true;image.alt=v.original_name;
                          var url=URL.createObjectURL(file);
                          image.addEventListener("load",function(){URL.revokeObjectURL(url);print.disabled=false;},{once:true});
                          image.addEventListener("error",function(){URL.revokeObjectURL(url);if(here())area.textContent=t("library.previewFailed");},{once:true});
                          print.onclick=function(){
                            var copy=document.createElement("canvas");copy.width=image.naturalWidth;copy.height=image.naturalHeight;
                            if(!copy.width||!copy.height||copy.width*copy.height>20000000){print.textContent=t("library.previewFailed");return;}
                            copy.getContext("2d").drawImage(image,0,0);
                            if(!printLibraryImage(copy.toDataURL("image/png"),v.original_name))print.textContent=t("pm.printBlocked");
                          };
                          area.replaceChildren(print,image);image.src=url;
                        } catch(_) {if(here())area.textContent=t("library.previewFailed");}
                      };
                      actions.appendChild(preview);
                    }
                  }
                  vList.appendChild(line);
                }
                if(isEditor){
                  var editDoc=el("button","chip",t("library.editMetadata"));editDoc.type="button";editDoc.onclick=function(){openMetadata(doc);};
                  footer.appendChild(editDoc);
                  var newV=el("button","chip",t("library.newVersion"));newV.type="button";newV.addEventListener("click",function(){openUpload(cat,doc);});
                  var arc=el("button","chip danger",t("edit.archive"));arc.type="button";arc.addEventListener("click",function(){
                    featureForm("edit.archive",[{key:"reason",label:t("edit.archiveReasonLabel"),required:true,max:2000}],function(v){return DB.equipmentRpc(viewClient,"archive_technical_document",{p_document:doc.id,p_reason:v.reason});},function(){return shown()&&block.isConnected;},refresh);
                  });footer.append(newV,arc);
                }
                fetchVersions(null);
              }
              if(isEditor){var add=el("button","chip gold-action",t("library.add"));add.type="button";add.addEventListener("click",function(){openUpload(cat,null);});box.appendChild(add);}
              lists.appendChild(box);fetchDocs(null);
            });
          }
          filter.addEventListener("input",function(){searchValue=filter.value.trim();clearTimeout(searchTimer);searchGeneration++;if(closePreview)closePreview();searchTimer=setTimeout(function(){if(current()&&setup===generation)show();},180);});show();
        }).catch(function(){if(current())panel.textContent=t("library.unavailable");});
    }
    function mountOfficeRendition(office,line,actions,canVerify,here){
      var slot=el("div","office-rendition");actions.appendChild(slot);
      function control(label,fn){var b=el("button","chip",t(label));b.type="button";b.onclick=fn;slot.appendChild(b);}
      async function refresh(){
        if(!here())return;
        try{
          var rows=await DB.equipmentRpc(viewClient,"technical_office_preview_for",{p_office:office.id});
          if(!here())return;slot.replaceChildren();var p=rows[0];
          if(!p){
            slot.appendChild(el("p","meta",t("library.officeOpen")));
            if(isEditor)control("library.officeNominate",function(){featureForm("library.officeNominate",[{key:"pdf",label:t("library.officeVerifiedPdfId"),required:true,max:36},{key:"reason",label:t("library.officeProvenance"),type:"textarea",required:true,max:2000}],function(v){return DB.equipmentRpc(viewClient,"nominate_technical_office_preview",{p_profile:profile,p_office:office.id,p_pdf:v.pdf,p_evidence:v.reason});},here,refresh);});
            return;
          }
          if(!p.reviewed){
            slot.appendChild(el("p","meta",t("library.officePending")));
            if(p.review_evidence)slot.appendChild(el("bdi","meta",p.review_evidence));
            if(canVerify)control("library.officeApprove",function(){featureForm("library.officeApprove",[{key:"office",type:"display",label:t("library.officeOriginal"),value:office.original_name},{key:"pdf",type:"display",label:t("library.officeRendition"),value:p.original_name},{key:"reason",label:t("library.officeCompare"),type:"textarea",required:true,max:2000}],function(v){return DB.equipmentRpc(viewClient,"approve_technical_office_preview",{p_office:office.id,p_expected_pdf:p.pdf_version_id,p_note:v.reason});},here,refresh);});
            return;
          }
          control("library.officePreview",async function(){
            if(closePreview)closePreview();
            var area=el("div","library-preview-area",t("summary.loading"));line.after(area);
            function close(){area.remove();if(closePreview===close)closePreview=null;}closePreview=close;
            var header=el("div","edrow office-view-heading"), title=el("strong","",t("library.officeRendition")+": "), done=el("button","chip",t("library.closePreview"));
            title.appendChild(el("bdi","",office.original_name));done.type="button";done.onclick=close;header.append(title,done);
            function alive(){return here()&&area.isConnected;}
            try{
              var res=await viewClient.storage.from(DOC_BUCKET).download(p.object_key);if(res.error)throw res.error;
              var file=new File([res.data],p.original_name,{type:p.mime_type}), checked=await fingerprintOriginal(file);
              if(!alive())return;
              if(file.size!==Number(p.object_bytes)||checked.sha!==p.content_sha256||checked.mime!=="application/pdf")throw Error();
              await mountPdfPreview(area,new Uint8Array(await file.arrayBuffer()),t("library.officeRendition")+" · "+office.original_name,alive,header);
            }catch(_){if(alive())area.textContent=t("library.previewFailed");}
          });
        }catch(_){if(here())slot.textContent=t("library.officeOpen");}
      }
      refresh();
    }
    async function openLink(doc,block,button){
      if(block.querySelector(".library-link-panel")){block.querySelector(".library-link-panel").remove();return;}
      var box=el("section","library-link-panel",t("summary.loading"));box.setAttribute("aria-live","polite");button.after(box);
      function here(){return current()&&box.isConnected;}
      try{
        var rigs=await DB.optionalData(viewClient.from("rigs").select("id").order("id"));
        if(!here())return;if(!rigs)throw Error();
        var name=el("label","edlabel",t("f.rig")),select=el("select","edin"), list=el("div","library-link-results");
        var opt=el("option","",t("pm.choose"));opt.value="";select.appendChild(opt);
        rigs.forEach(function(r){var o=el("option","",r.id);o.value=r.id;select.appendChild(o);});
        name.appendChild(select);box.replaceChildren(name,list);
        var token=0;
        async function load(rig,after,request){
          var waiting=el("p","meta",t("summary.loading"));list.appendChild(waiting);
          try{
            var rows=await DB.equipmentRpc(viewClient,"technical_document_link_targets",{p_document:doc.id,p_source:profile,p_rig:rig,p_after:after});
            if(!here()||request!==token)return;
            waiting.remove();
            if(!rows.length&&!after)list.appendChild(el("p","meta",t("library.linkEmpty")));
            rows.slice(0,25).forEach(function(row){
              var choice=el("button","chip");choice.type="button";choice.appendChild(el("bdi","",[row.asset_name,row.category_name||t("tree.equipment"),row.serial,row.asset_no,row.source_id].filter(Boolean).join(" · ")));
              choice.onclick=function(){
                featureForm("library.linkAsset",[{key:"target",label:t("library.target"),type:"display",value:[rig,row.asset_name,row.category_name,row.serial,row.asset_no,row.source_id].filter(Boolean).join(" · ")},{key:"reason",label:t("library.sameReference"),type:"textarea",required:true,max:2000}],function(v){
                  return DB.equipmentRpc(viewClient,"link_technical_document_at_rig",{p_document:doc.id,p_existing_profile:profile,p_target_profile:row.profile_id,p_expected_rig:rig,p_reason:v.reason});
                },function(){return here()&&request===token;},function(){list.replaceChildren(el("p","meta",t("library.linkSaved")));load(rig,null,++token);});
              };list.appendChild(choice);
            });
            if(rows.length>25){var more=el("button","chip",t("library.moreTargets"));more.type="button";more.onclick=function(){more.remove();load(rig,rows[24].profile_id,request);};list.appendChild(more);}
          }catch(_){if(here()&&request===token)waiting.textContent=t("library.unavailable");}
        }
        select.onchange=function(){closeForm();list.replaceChildren();var request=++token;if(select.value)load(select.value,null,request);};select.focus();
      }catch(_){if(here())box.textContent=t("library.unavailable");}
    }
    function openMetadata(doc){
      var cells=[["title","f.title",250],["document_number","library.number",250],["manufacturer","f.manufacturer",250],["model","f.model",250],["language","library.language",100],["notes","profile.notes",2000]];
      var fields=cells.map(function(c){return {key:c[0],label:t(c[1]),value:doc[c[0]],max:c[2],required:c[0]==="title",type:c[0]==="notes"?"textarea":"text"};});
      fields.push({key:"category",label:t("library.category"),value:doc.category,type:["maintenance","parts","operation"].map(function(k){return [k,t("library."+k)];}),required:true});
      fields.push({key:"reason",label:t("library.reason"),max:2000,required:true});
      featureForm("library.editMetadataShared",fields,function(v){var reason=v.reason;delete v.reason;return DB.equipmentRpc(viewClient,"update_technical_document_metadata",{p_profile:profile,p_document:doc.id,p_expected:doc.updated_at,p_fields:v,p_reason:reason});},current,refresh);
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
        DB.optionalData(viewClient.from("pm_templates").select("*,pm_schedules(*),pm_work_orders(*,pm_approvals(*),rig_administrator_assessments(*))").eq("profile_id",profile)),
        DB.optionalData(viewClient.from("maintenance_records").select("*").order("closed_at",{ascending:false}).eq("profile_id",profile)),
        DB.loadMeterReadings(viewClient,profile),
        viewClient.auth.getSession()
      ]).then(async function(data){
        if(!current()||!data[0]||!data[1])return;
        var extras=await Promise.all([rpc("pm_action_capabilities",{}),data[0].length?DB.optionalData(viewClient.from("pm_order_attachments").select("*,pm_work_orders!inner(template_id),technical_document_versions(original_name)").in("pm_work_orders.template_id",data[0].map(function(x){return x.id;}))):Promise.resolve([]),
          rpc("can_assess_rig_maintenance",{})]);
        if(!current())return;
        var caps=extras[0], attachmentRows=extras[1];
        var uid=data[3].data.session.user.id;
        var now=new Date(), today=localValue(now).slice(0,10);
        var meter=(data[2].rows||[])[0];
        var hrs=meter&&!meter.meter_replaced?Number(meter.hours):null;
        var templatesOnly=subview==="pm-templates", schedulesOnly=subview==="pm-schedules";
        if(subview==="pm-history")panel.replaceChildren();else panel.replaceChildren(el("h3","",templatesOnly?t("tree.eqsheets"):schedulesOnly?t("tree.eqsched"):label("title")));
        if(isEditor&&(!subview||["pm","pm-templates"].includes(subview))){
          add(panel,"pm.addTemplate",function(){addTemplate(null);});
          add(panel,"pm.fromOriginal",function(){chooseOriginal(addTemplate);});
        }
        if(subview!=="pm-history"&&!data[0].length)panel.appendChild(el("p","meta",label("empty")));
        if(subview!=="pm-history") data[0].slice().sort(function(a,b){return String(b.created_at).localeCompare(String(a.created_at));}).forEach(function(template){
          var box=el("article","card pm-template");
          box.appendChild(el("h3","",template.title));
          box.appendChild(el("bdi","meta",template.template_code+" · "+template.revision+" · "+template.approved_reference));
          if(template.original_version_id){var source=el("p","meta",label("original")+": ");source.appendChild(el("bdi","",template.original_version_id));box.appendChild(source);}
          if(isEditor&&!templatesOnly){
            add(box,"pm.addDraft",function(){editOrder(template,null,null);});
            add(box,"pm.addSchedule",function(){addSchedule(template);});
          }
          if(templatesOnly)template.source_definition.forEach(function(item){
            var row=el("div","pm-template-item");row.append(el("bdi","",item.section),el("bdi","",item.label));if(item.unit)row.appendChild(el("bdi","",item.unit));box.appendChild(row);
          });
          if(!templatesOnly)(template.pm_schedules||[]).forEach(function(schedule){
            var row=el("div","row");
            var due=window.DashModel.pmDueStatus(schedule,today,hrs);
            row.append(el("span","",schedule.task),el("bdi","",[schedule.due_date,schedule.due_hours==null?null:schedule.due_hours+" "+t("f.hours"),label("due."+due)].filter(Boolean).join(" · ")));
            if(isEditor&&schedule.lifecycle==="scheduled")add(row,"pm.addDraft",function(){editOrder(template,null,schedule.id);});
            box.appendChild(row);
          });
          if(!templatesOnly)(template.pm_work_orders||[]).forEach(function(order){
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
            var assessments=(order.rig_administrator_assessments||[]).slice().sort(function(a,b){return b.observed_revision-a.observed_revision;});
            assessments.forEach(function(a){
              var card=el("section","pm-admin-assessment");card.append(el("h4","",label("adminAssessment")),el("p","meta",label("adminNotApproval")),el("bdi","meta",[label("admin."+a.outcome),"v"+a.observed_revision,String(a.evaluated_at||"").slice(0,19).replace("T"," ")+" UTC"].join(" · ")),el("p","",a.note));row.appendChild(card);
            });
            if(isEditor&&extras[2]===true&&uid===order.submitted_by&&["draft","returned","submitted"].includes(order.state)&&!assessments.some(function(a){return a.observed_revision===order.revision;})){
              add(row,"pm.adminAssessment",function(){
                featureForm("pm.adminAssessment",[{key:"scope",type:"display",label:label("adminScope"),value:label("adminNotApproval")},field("outcome",[["",label("choose")],["recorded",label("admin.recorded")],["needs_attention",label("admin.needs_attention")]],true),Object.assign(field("notes","textarea",true),{max:2000})],function(v){return rpc("record_rig_administrator_assessment",{p_order:order.id,p_revision:order.revision,p_outcome:v.outcome,p_note:v.notes});},current,refresh);
              });
            }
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

    function chooseOriginal(chosen){
      var box=panel.querySelector(".pm-source-picker");if(box){box.remove();return;}
      box=el("section","card pm-source-picker");panel.prepend(box);
      var query=el("input","edin");query.type="search";query.maxLength=250;query.setAttribute("aria-label",t("library.search"));query.placeholder=t("library.search");
      var list=el("div","library-link-results");box.append(el("h4","",label("chooseOriginal")),query,list);
      var sequence=0,timer;
      function live(n){return current()&&box.isConnected&&n===sequence;}
      async function find(after,n){
        var loading=el("p","meta",t("summary.loading"));list.appendChild(loading);
        try{
          var choices=await rpc("verified_asset_reference_page",{p_profile:profile,p_search:query.value,p_after:after,p_category:"maintenance"});
          if(!live(n))return;loading.remove();
          choices.slice(0,20).forEach(function(r){var pick=el("button","chip");pick.type="button";pick.appendChild(el("bdi","",[r.title,r.original_name,r.revision,r.version_id].filter(Boolean).join(" · ")));pick.onclick=function(){box.remove();chosen(r);};list.appendChild(pick);});
          if(!choices.length&&!after)list.appendChild(el("p","meta",t("library.empty")));
          if(choices.length>20){var more=el("button","chip",t("library.moreDocs"));more.type="button";more.onclick=function(){more.remove();find(choices[19].version_id,n);};list.appendChild(more);}
        }catch(_){if(live(n))loading.textContent=t("library.unavailable");}
      }
      query.oninput=function(){clearTimeout(timer);list.replaceChildren();var n=++sequence;timer=setTimeout(function(){if(live(n))find(null,n);},180);};
      find(null,++sequence);query.focus();
    }
    function addTemplate(original){
      var fields=[field("code","text",true),field("name","text",true),field("reference","text",true),field("definition","textarea",true)];
      if(original)fields.unshift({key:"source",type:"display",label:label("original"),value:[original.title,original.original_name,original.revision,original.version_id].filter(Boolean).join(" · ")});
      featureForm(original?"pm.fromOriginal":"pm.addTemplate",fields,function(v){
        var def=v.definition.split(/\r?\n/).filter(function(x){return x.trim();}).map(function(line,i){
          var p=line.split("|");if(p.length<2||p.length>3)throw Error();
          var a={id:"item-"+(i+1),section:p[0].trim(),label:p[1].trim()};if(p[2]&&p[2].trim())a.unit=p[2].trim();return a;
        });
        return rpc("create_pm_template",{p_profile:profile,p_code:v.code,p_title:v.name,p_reference:v.reference,p_original:original?original.version_id:null,p_definition:def});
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
          var row=el("div","spec-entry"), label=el("span","spec-field",lang()==="ar"?d.label_ar:d.label_en);
          if(d.unit){label.append(" ",el("bdi","spec-unit","("+d.unit+")"));}
          row.append(label,el("bdi","spec-value",v?String(v.spec_value)+" · "+v.source_note:t("p.unset")));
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
        var engine=window.RigApp.getData().equipGroups.find(function(g){return g.id===item.grp&&g.defaultEngines;});
        if(engine){
          var apply=el("button","chip gold-action",t("spec.engineCatalog"));apply.type="button";
          panel.appendChild(apply);
          apply.onclick=function(){featureForm("spec.engineCatalog",[{key:"reason",label:t("spec.engineEvidence"),required:true,max:2000}],function(v){return DB.equipmentRpc(viewClient,"apply_engine_field_catalog",{p_category:item.grp,p_reason:v.reason});},current,refresh);};
        }else{
          var group=window.RigApp.getData().equipGroups.find(function(g){return g.id===item.grp;});
          if(group){
            var catalog=el("button","chip gold-action",t("spec.typeCatalog"));catalog.type="button";panel.appendChild(catalog);
            catalog.onclick=function(){
              var types=["generator","pump","compressor","drilling","hydraulic"];
              featureForm("spec.typeCatalog",[{key:"group",label:t("spec.targetCategory"),type:"display",value:group.name},{key:"catalog",label:t("spec.catalogOption"),type:[["",t("pm.choose")]].concat(types.map(function(k){return [k,t("spec.catalog."+k)];})),required:true},{key:"reason",label:t("spec.engineEvidence"),type:"textarea",required:true,max:2000}],function(v){return DB.equipmentRpc(viewClient,"apply_equipment_field_catalog",{p_category:item.grp,p_catalog:v.catalog,p_reason:v.reason});},current,refresh);
            };
          }
        }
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

  var summaryFields=["legacy_assets","categorized_assets","profiles","status_unrecorded","identification_incomplete","current_documents","staged_documents","work_for_review","work_returned","approved_history"];
  function portfolioTable(doc, data) {
    function add(parent,tag,text){var x=doc.createElement(tag);if(text!=null)x.textContent=String(text);parent.appendChild(x);return x;}
    var tbl=doc.createElement("table");tbl.className="portfolio-table";
    add(tbl,"caption",t("portfolio.byRig"));
    var head=add(add(tbl,"thead"),"tr");
    [t("portfolio.rig")].concat(data.keys.map(function(k){return t("summary."+k);})).forEach(function(label){add(head,"th",label).scope="col";});
    var body=add(tbl,"tbody"), fmt=new Intl.NumberFormat(lang());
    data.rows.forEach(function(r){
      var next=add(body,"tr"), label=add(next,"th",r.rig);label.scope="row";label.dir="auto";
      data.keys.forEach(function(k){add(next,"td",r[k]==null?t("p.unset"):fmt.format(r[k]));});
    });
    var tail=add(add(tbl,"tfoot"),"tr");add(tail,"th",t("portfolio.total")).scope="row";
    data.keys.forEach(function(k){add(tail,"td",fmt.format(data.totals[k]));});
    return tbl;
  }
  function printPortfolio(data) {
    var view=window.open("about:blank","_blank");if(!view)return false;
    view.opener=null;
    var doc=view.document;doc.title=t("portfolio.title");doc.documentElement.lang=lang();doc.documentElement.dir=lang()==="ar"?"rtl":"ltr";
    var css=doc.createElement("style");
    css.textContent="body{font:13px/1.5 system-ui,sans-serif;margin:1rem;color:#111}table{border-collapse:collapse;width:100%;table-layout:fixed}caption{text-align:start;font-weight:bold}th,td{border:1px solid #777;padding:4px;overflow-wrap:anywhere;text-align:center}thead,tfoot{background:#eee}thead{display:table-header-group}tr{break-inside:avoid}@page{size:A4 landscape;margin:10mm}@media print{button{display:none}body{margin:0}}";
    doc.head.append(css);
    function add(tag,text){var x=doc.createElement(tag);x.textContent=text;doc.body.appendChild(x);return x;}
    add("h1",doc.title);add("p",t("portfolio.caveat"));add("p",data.timestamp);
    doc.body.appendChild(portfolioTable(doc,data));
    var print=add("button",t("portfolio.print"));print.type="button";print.onclick=function(){view.print();};return true;
  }
  function mountPortfolioSummary(parent) {
    if(!client)return;
    var readClient=client, epoch=mountVersion, box=el("details","card rig-summary fleet-portfolio"), body=el("div");
    box.append(el("summary","",t("portfolio.title")),body);parent.appendChild(box);
    var loading=false;
    function current(){return epoch===mountVersion&&box.isConnected;}
    function load(){
      if(loading)return;
      loading=true;body.textContent=t("summary.loading");
      DB.equipmentRpc(readClient,"portfolio_summary",{}).then(function(r){
        if(!current())return;
        var stamp=new Intl.DateTimeFormat(lang(),{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"}).format(new Date())+" UTC";
        var data={totals:r.totals,rows:r.rigs,keys:summaryFields.filter(function(k){return r.totals[k]!=null;}),timestamp:stamp};
        var toolbar=el("div","edrow"), print=el("button","chip",t("portfolio.print")), refresh=el("button","chip",t("portfolio.refresh"));
        var message=el("p","meta");message.setAttribute("role","status");
        print.type=refresh.type="button";refresh.onclick=load;
        print.onclick=function(){if(!printPortfolio(data))message.textContent=t("pm.printBlocked");};
        toolbar.append(print,refresh);
        var wrap=el("div","portfolio-scroll");wrap.tabIndex=0;wrap.setAttribute("role","region");wrap.setAttribute("aria-label",t("portfolio.byRig"));wrap.appendChild(portfolioTable(document,data));
        body.replaceChildren(toolbar,el("p","meta",t("portfolio.caveat")),el("p","meta",stamp),el("p","meta portfolio-hint",t("portfolio.scroll")),wrap,message);
      }).catch(function(e){
        if(current())body.textContent=t(e&&["PGRST202","42883"].includes(e.code)?"summary.notReady":"summary.unavailable");
      }).finally(function(){loading=false;});
    }
    box.addEventListener("toggle",function(){if(box.open)load();});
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
          if(r.original_version_id){
            card.append(el("p","meta",t("import.pinned")),el("bdi","meta",r.original_version_id));
          }else if(r.state==="reviewed"){
            var pin=el("button","chip gold-action",t("import.pinOriginal"));pin.type="button";card.appendChild(pin);
            pin.addEventListener("click",function(){
              featureForm("import.pinOriginal",[{key:"version",label:t("import.versionId"),required:true,max:36},
                {key:"reason",label:t("import.evidence"),required:true,max:2000}],function(v){
                return DB.equipmentRpc(currentClient,"link_reviewed_import_original",{p_member:r.id,p_version:v.version.trim(),p_reason:v.reason});
              },active,refresh);
            });
          }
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
    mountPortfolioSummary: mountPortfolioSummary,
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
