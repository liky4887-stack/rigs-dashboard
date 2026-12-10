/* Sign-in and edit surface. Inert unless public/js/config.js is configured; then a
   sign-in chip appears in the top bar. A signed-in user listed in rig_editors gets
   add/edit controls on the open panel; every save goes through RigDb.saveRow, which
   also writes the change-log row with the editor's optional reason. No delete
   control exists anywhere, matching the schema. */
(function () {
  var M = window.DashModel, I = window.DashI18n, DB = window.RigDb;
  if (!DB || !DB.configured()) return;

  var client = null, session = null, isEditor = false, isViewer = false, openForm = null;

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

  // Which table + fixed parent values a panel id maps to, or null if not editable.
  function panelSpec(panel) {
    var p = panel.split(":");
    var rig = function () { return { rig: window.RigApp.getData().rigs[+p[1]].id }; };
    var eq = function () { return { eq: window.RigApp.getData().equipment[+p[1]].id }; };
    if (p[0] === "rig-location" || p[0] === "rig-status" || p[0] === "rig-type")
      return { table: "rigs", base: { id: window.RigApp.getData().rigs[+p[1]].id }, single: true };
    if (p[0] === "rig" && p.length === 2) return { table: "rigs", base: { id: window.RigApp.getData().rigs[+p[1]].id }, single: true };
    if (p[0] === "rig-onboard" || p[0] === "rig-offrig") return { table: "crew", base: rig(), rows: M.panelRecords(window.RigApp.getData(), panel) };
    if (p[0] === "rig-mr") return { table: "mr", base: rig(), rows: M.panelRecords(window.RigApp.getData(), panel) };
    if (p[0] === "rig-equipment") return { table: "equipment", base: rig(), rows: M.panelRecords(window.RigApp.getData(), panel), extra: { table: "equip_groups", base: rig() } };
    if (p[0] === "eqgrp") {
      var g = window.RigApp.getData().equipGroups[+p[1]];
      return { table: "equip_items", base: { grp: g.id }, rows: M.panelRecords(window.RigApp.getData(), panel),
               extra: { table: "equip_groups", base: { rig: g.rig }, row: g } };
    }
    if (p[0] === "eqitem") {
      var item = window.RigApp.getData().equipItems[+p[1]];
      return { table: "equip_items", base: { grp: item.grp }, rows: [item], editOnly: true };
    }
    if (p[0] === "eqbm") return { table: "manuals", base: Object.assign(eq(), { kind: M.MANUAL_KIND[p[2]] }), rows: M.panelRecords(window.RigApp.getData(), panel) };
    if (p[0] === "eqparts") return { table: "parts", base: eq(), rows: M.panelRecords(window.RigApp.getData(), panel) };
    if (p[0] === "eqsheets") return { table: "sheets", base: eq(), rows: M.panelRecords(window.RigApp.getData(), panel) };
    if (p[0] === "eqsched") return { table: "sched", base: eq(), rows: M.panelRecords(window.RigApp.getData(), panel) };
    return null;
  }

  // ---- auth ---------------------------------------------------------------

  function authChip() {
    var side = document.querySelector(".top-side");
    if (!side || document.getElementById("authbtn")) return;
    var b = el("button", "chip", session ? t("auth.signout") : t("auth.signin"));
    b.id = "authbtn";
    b.type = "button";
    b.addEventListener("click", function () {
      if (session) signOut(); else openAuth();
    });
    side.insertBefore(b, side.firstChild);
    refreshTag();
  }

  function refreshTag() {
    var tag = document.getElementById("demotag");
    if (!tag) return;
    tag.textContent = session
      ? (isEditor ? t("auth.editor") + " · " + (session.user.email || "") : (isViewer ? t("auth.viewer") : t("auth.norole")))
      : t("app.templates");
  }

  function openAuth() {
    closeForm();
    var card = el("div", "edform authcard");
    card.appendChild(el("h3", "", t("auth.signin")));
    var em = el("input", "edin"); em.type = "email"; em.placeholder = t("auth.email");
    var pw = el("input", "edin"); pw.type = "password"; pw.placeholder = t("auth.password");
    var msg = el("div", "edmsg", "");
    var go = el("button", "chip on", t("auth.signin")); go.type = "button";
    go.addEventListener("click", function () {
      msg.textContent = "";
      go.disabled = true;
      client.auth.signInWithPassword({ email: em.value.trim(), password: pw.value }).then(function (res) {
        go.disabled = false;
        if (res.error) { msg.textContent = t("auth.failed"); return; }
        session = res.data.session;
        afterAuth();
      });
    });
    card.appendChild(em); card.appendChild(pw); card.appendChild(go); card.appendChild(msg);
    document.querySelector(".page").appendChild(card);
    em.focus();
  }

  function signOut() {
    client.auth.signOut().then(function () {
      session = null; isEditor = false; isViewer = false;
      var b = document.getElementById("authbtn");
      if (b) b.textContent = t("auth.signin");
      refreshTag();
      window.RigApp.setData(window.EmptyData);
    });
  }

  // Membership first: a signed-in account with no approved role (neither
  // rig_editors nor rig_viewers) keeps the empty templates and reads nothing.
  function afterAuth() {
    closeForm();
    authChipRefresh();
    client.from("rig_editors").select("email").eq("user_id", session.user.id).then(function (r1) {
      isEditor = !!(r1 && r1.data && r1.data.length);
      return client.from("rig_viewers").select("email").eq("user_id", session.user.id);
    }).then(function (r2) {
      isViewer = !!(r2 && r2.data && r2.data.length);
      if (!isEditor && !isViewer) { refreshTag(); window.RigApp.render(); return; }
      DB.fetchAll(client).then(function (data) {
        window.RigApp.setData(data);
        refreshTag();
      });
    });
  }

  function authChipRefresh() {
    var b = document.getElementById("authbtn");
    if (b) b.textContent = session ? t("auth.signout") : t("auth.signin");
  }

  // ---- edit forms -----------------------------------------------------------

  function closeForm() {
    if (openForm) { openForm.remove(); openForm = null; }
  }

  function openEdit(spec, row) {
    if (!isEditor) { openAuth(); return; }
    closeForm();
    var card = el("div", "edform");
    card.appendChild(el("h3", "", (row ? t("edit.edit") : t("edit.add")) + " · " + t("tbl." + spec.table)));
    var inputs = {};
    SPECS[spec.table].forEach(function (f) {
      if (spec.base && Object.prototype.hasOwnProperty.call(spec.base, f.k) && f.k !== "id" && spec.table !== "rigs") return; // fixed parent link
      card.appendChild(el("label", "edlabel", t(f.label)));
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
      inputs[f.k] = inp;
      card.appendChild(inp);
    });
    card.appendChild(el("label", "edlabel", t("edit.reason")));
    var reason = el("input", "edin"); reason.type = "text";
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
      DB.saveRow(client, spec.table, payload, { reason: reason.value.trim() || null })
        .then(function () { return DB.fetchAll(client); })
        .then(function (data) {
          closeForm();
          window.RigApp.setData(data);
        })
        .catch(function () {
          save.disabled = false;
          msg.textContent = t("edit.error");
        });
    });
    row2.appendChild(save); row2.appendChild(cancel);
    card.appendChild(row2);
    card.appendChild(msg);
    document.querySelector(".page").appendChild(card);
    openForm = card;
  }

  // Called by app.js after every main-panel render.
  function decorate(host, panel) {
    authChip();
    if (!session || !isEditor) return;
    var spec = panelSpec(panel);
    if (!spec) return;
    var bar = el("div", "edbar");
    if (spec.single) {
      var current = window.RigApp.getData().rigs.filter(function (r) { return r.id === spec.base.id; })[0];
      var b = el("button", "chip", t("edit.edit")); b.type = "button";
      b.addEventListener("click", function () { openEdit(spec, current); });
      bar.appendChild(b);
    } else {
      var add = el("button", "chip", t("edit.add")); add.type = "button";
      add.addEventListener("click", function () { openEdit(spec, null); });
      if (!spec.editOnly) bar.appendChild(add);
      (spec.rows || []).forEach(function (r) {
        var eb = el("button", "chip", t("edit.edit") + " · " + (r.name || r.title || r.part || r.task || r.date || r.id));
        eb.type = "button";
        eb.addEventListener("click", function () { openEdit(spec, r); });
        bar.appendChild(eb);
      });
    }
    if (spec.extra) {
      // Second record kind on the same panel: on Equipment it adds a category,
      // on a category panel it renames that category.
      var ex = spec.extra;
      var xb = el("button", "chip", ex.row ? t("edit.editcat") : t("edit.addcat")); xb.type = "button";
      xb.addEventListener("click", function () { openEdit({ table: ex.table, base: ex.base || {}, rows: [] }, ex.row || null); });
      bar.appendChild(xb);
    }
    host.insertBefore(bar, host.firstChild);
  }

  window.RigEdit = { decorate: decorate };

  // ---- boot ------------------------------------------------------------------
  // Deferred to window load: a promise microtask can run between script tags,
  // before app.js has defined window.RigApp.
  window.addEventListener("load", function () {
    DB.ensureVendor().then(function () {
    client = DB.createClient();
    return client.auth.getSession();
  }).then(function (res) {
    session = res && res.data ? res.data.session : null;
    authChip();
    if (session) afterAuth();
    }).catch(function () {
      authChip();
    });
  });
})();
