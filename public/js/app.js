/* Rendering only: every string goes through textContent, never raw HTML insertion. */
(function () {
  var M = window.DashModel, I = window.DashI18n;
  var tree, mobileCounts;
  var DATA = null; // provided by the authenticated dashboard bootstrap
  var lang = "ar";
  var current = "root";
  var focusRig = -1;
  var rigOpen = {};
  // His 2026-12-10 voice: a map diagram, touch a node and its children appear.
  // Only the root shows at first.
  var expanded = {};
  var SVGNS = "http://www.w3.org/2000/svg";

  function t(k) { return I.t(lang, k); }
  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    return n;
  }

  function dgOpts() {
    return window.matchMedia && window.matchMedia("(max-width: 700px)").matches ? M.DG_COMPACT : M.DG;
  }

  function updateCue() {
    var wrap = document.getElementById("dgwrap");
    // 24px slack: the layout's own right padding (14px) should not keep the cue alive
    var more = wrap.scrollWidth - wrap.scrollLeft > wrap.clientWidth + 24;
    document.getElementById("dgcue").hidden = !more;
    wrap.classList.toggle("more", more);
  }

  // Phone: one rig as a vertical list mirroring the original branching structure,
  // so nothing needs sideways panning. Empty equipment categories stay marked.
  function rigFocus(host, wrap, i) {
    host.className = "dg fleet-focus";
    host.style.width = "";
    host.style.minWidth = "";
    host.style.minHeight = "";
    wrap.scrollLeft = 0;
    var rig = DATA.rigs[i];
    var nav = el("div", "fleet-focus-inner");
    nav.dir = lang === "ar" ? "rtl" : "ltr";
    var back = el("button", "chip fleet-back", t("tree.fleet"));
    back.type = "button";
    back.addEventListener("click", function () {
      focusRig = -1; expanded.root = true; current = "root"; render();
      var chip = host.querySelector('[data-node="rig:' + i + '"]');
      if (chip) chip.focus({ preventScroll: true });
    });
    nav.appendChild(back);
    nav.appendChild(el("h2", "fleet-focus-title", rig.id));
    nav.appendChild(el("p", "meta", (rig.status == null ? t("p.unset") : t("status." + rig.status)) + " · " + (rig.type == null ? t("p.unset") : t("type." + rig.type)) + " · " + show(rig.location)));
    var list = el("div", "fleet-branch-list");
    var rigTree = getTree()[0].children[i];
    var buttons = new Map();
    var selected;
    function selectNode(chip, node) {
      if (selected) {
        selected.classList.remove("on");
        selected.removeAttribute("aria-current");
      }
      selected = chip;
      if (selected) {
        selected.classList.add("on");
        selected.setAttribute("aria-current", "true");
      }
      if (current !== node.id) {
        current = node.id;
        renderMain();
      }
    }
    function appendBranches(nodes, parent) {
      var fragment = document.createDocumentFragment();
      nodes.forEach(function (node) {
        var chip = el("button", "chip fleet-rig" + (node.children ? " fleet-branch" : ""), node.raw || t(node.label));
        chip.type = "button";
        chip.dataset.node = node.id;
        buttons.set(node.id, chip);
        if (/^(rig-equipment|eq|eqbm|eqparts|eqpms|eqsheets|eqsched|eqhistory|eqgrp|eqitem|item-[a-z-]+|rqbm|rqparts|rqpms|rqsheets|rqsched):/.test(node.id)) {
          chip.classList.add("equipment-nav");
        }
        if (current === node.id) {
          selected = chip;
          chip.classList.add("on");
          chip.setAttribute("aria-current", "true");
        }
        var count = mobileCount(node.id);
        if (count) chip.appendChild(el("span", "tcount", String(count)));
        fragment.appendChild(chip);
        if (!node.children) {
          chip.addEventListener("click", function () { selectNode(chip, node); });
          return;
        }
        var sub;
        function expand() {
          if (!sub) {
            sub = el("div", "fleet-branch-sub");
            if (node.id === "rig-equipment:" + i && !count) sub.appendChild(el("p", "meta", t("p.equipmentUnverified")));
            appendBranches(node.children, sub);
          }
          if (!sub.parentNode) chip.after(sub);
          sub.hidden = false;
          chip.setAttribute("aria-expanded", "true");
        }
        chip.setAttribute("aria-expanded", "false");
        if (rigOpen[node.id]) expand();
        chip.addEventListener("click", function () {
          if (rigOpen[node.id]) {
            // Closing navigation is not a request to open its parent list.
            // Keep an unrelated panel; if it belonged to the collapsed branch,
            // return to the small rig overview instead of drawing every edit row.
            var hidCurrent = current === node.id || (selected && sub && sub.contains(selected));
            rigOpen[node.id] = false;
            if (sub) sub.hidden = true;
            chip.setAttribute("aria-expanded", "false");
            if (hidCurrent) selectNode(null, rigTree);
            return;
          }
          rigOpen[node.id] = true;
          expand();
          selectNode(chip, node);
        });
      });
      parent.appendChild(fragment);
    }
    appendBranches(rigTree.children, list);
    // Panels outside the tree can select a node without rebuilding the tree.
    list.addEventListener("equipment-open", function (event) {
      var chip = buttons.get(event.detail);
      if (!chip) return;
      if (chip.getAttribute("aria-expanded") === "false") chip.click();
      else selectNode(chip, { id: event.detail });
    });
    nav.appendChild(list);
    host.appendChild(nav);
    updateCue();
  }

  function getTree() { return tree || (tree = M.treeFor(DATA)); }

  function mobileCount(id) {
    if (!mobileCounts) {
      mobileCounts = new Map();
      function add(key) { mobileCounts.set(key, (mobileCounts.get(key) || 0) + 1); }
      DATA.manuals.forEach(function (row) {
        add("eq:" + row.eq);
        add("eqbm:" + row.eq);
        if (row.kind) add("eqbm:" + row.eq + ":" + row.kind.toLowerCase());
      });
      [[DATA.parts, "eqparts"], [DATA.sheets, "eqsheets"], [DATA.sched, "eqsched"]].forEach(function (entry) {
        entry[0].forEach(function (row) {
          add("eq:" + row.eq);
          add(entry[1] + ":" + row.eq);
          if (entry[1] !== "eqparts") add("eqpms:" + row.eq);
        });
      });
    }
    if (id.startsWith("eq") && !id.startsWith("eqgrp") && !id.startsWith("eqitem")) return mobileCounts.get(id.replace(/:rig-\d+$/, "")) || 0;
    return M.countFor(DATA, id);
  }

  function renderDiagram() {
    var host = document.getElementById("diagram");
    host.textContent = "";
    if (focusRig >= 0 && dgOpts() === M.DG_COMPACT) {
      rigFocus(host, document.getElementById("dgwrap"), focusRig); return;
    }
    host.className = "dg";
    var G = dgOpts();
    var wrap = document.getElementById("dgwrap");
    var onlyTop = Object.keys(expanded).every(function (id) { return id === "root" || !expanded[id]; });
    if (G === M.DG_COMPACT && onlyTop) {
      var compactWidth = Math.min(170, Math.floor((wrap.clientWidth - 52) / 2));
      G = Object.assign({}, G, { PAD: 8, LEVEL: 16, DW: [compactWidth, compactWidth] });
    }
    var lay = M.layout(expanded, G, getTree());
    // explicit size so the pane scrolls sideways to every node on a phone
    host.style.width = lay.width + "px";
    host.style.minWidth = "100%";
    host.style.minHeight = lay.height + "px";
    var svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("width", lay.width);
    svg.setAttribute("height", lay.height);
    svg.setAttribute("viewBox", "0 0 " + lay.width + " " + lay.height);
    svg.setAttribute("class", "dg-edges");
    lay.paths.forEach(function (p) {
      var path = document.createElementNS(SVGNS, "path");
      path.setAttribute("d", p.d);
      path.setAttribute("class", "dg-edge");
      svg.appendChild(path);
    });
    host.appendChild(svg);
    lay.nodes.forEach(function (n) {
      var b = el("button", "dg-node" + (n.branch ? " branch" : "") + (current === n.id ? " on" : ""));
      b.setAttribute("data-node", n.id);
      b.style.left = (n.x - n.w / 2) + "px";
      b.style.top = (n.y - G.H / 2) + "px";
      b.style.width = n.w + "px";
      b.style.height = G.H + "px";
      if (n.branch) b.appendChild(el("span", "dg-plus", n.open ? "−" : "+"));
      // equipment nodes carry raw data names (stored values stay as entered)
      b.appendChild(el("span", "dg-label", n.raw ? n.raw : t(n.label)));
      var count = M.countFor(DATA, n.id);
      // no zero badges: an empty category means missing records, not verified empty inventory
      if (count) b.appendChild(el("span", "tcount", String(count)));
      b.addEventListener("click", function (ev) {
        if (n.id.split(":")[0] === "rig" && dgOpts() === M.DG_COMPACT) {
          focusRig = +n.id.split(":")[1]; rigOpen = {}; current = n.id; render();
          host.querySelector(".fleet-back").focus({ preventScroll: true });
          return;
        }
        if (n.branch) {
          // the +/− badge toggles; the node body only reveals (his "touch and they appear")
          if (ev.target.classList.contains("dg-plus")) { expanded[n.id] = !expanded[n.id]; renderDiagram(); return; }
          if (!expanded[n.id]) expanded[n.id] = true;
          if (n.id === "root" || /^(rig|rig-equipment|eq|eqbm|eqpms|eqgrp|eqitem|item-[a-z-]+):/.test(n.id)) {
            current = n.id;
            render();
            return;
          }
          renderDiagram();
          return;
        }
        current = n.id;
        render();
      });
      host.appendChild(b);
    });
    updateCue();
  }

  function head(title, count, unit) {
    var h = el("div", "phead");
    h.appendChild(el("h2", "", title));
    h.appendChild(el("span", "meta", count + " " + unit));
    return h;
  }

  function table(headCells, rows) {
    var tb = el("table", "tbl");
    var th = el("thead");
    var trh = el("tr");
    headCells.forEach(function (c) { trh.appendChild(el("th", "", c)); });
    th.appendChild(trh);
    tb.appendChild(th);
    var body = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr");
      r.forEach(function (c) { tr.appendChild(el("td", "", c)); });
      body.appendChild(tr);
    });
    tb.appendChild(body);
    return tb;
  }

  function statusPill(s) {
    if (s == null) return el("span", "pill", t("p.unset"));
    return el("span", "pill st-" + s, t("status." + s));
  }
  function show(v) { return v == null || v === "" ? t("p.unset") : v; }

  function panelRoot(rig) {
    var w = el("div");
    var list = rig ? [rig] : DATA.rigs;
    w.appendChild(head(rig ? rig.id : t("p.rigs"), list.length, t("p.count.rigs")));
    var grid = el("div", "cards");
    list.forEach(function (r) {
      var c = el("div", "card");
      var h = el("h3");
      h.appendChild(el("span", "", r.id));
      h.appendChild(statusPill(r.status));
      c.appendChild(h);
      var rt = el("div", "row");
      rt.appendChild(el("span", "", t("tree.type")));
      rt.appendChild(el("b", "", r.type == null ? t("p.unset") : t("type." + r.type)));
      c.appendChild(rt);
      var rl = el("div", "row");
      rl.appendChild(el("span", "", t("tree.location")));
      rl.appendChild(el("b", "", show(r.location)));
      c.appendChild(rl);
      var rc = el("div", "row");
      rc.appendChild(el("span", "", t("tree.onboard")));
      var n = DATA.crew.filter(function (x) { return x.rig === r.id && x.status === "On board"; }).length;
      rc.appendChild(el("b", "", String(n)));
      c.appendChild(rc);
      if (!rig && window.RigEdit) window.RigEdit.decorateRigCard(c, r);
      grid.appendChild(c);
    });
    if(!rig&&window.RigEdit)window.RigEdit.mountPortfolioSummary(w);
    w.appendChild(grid);
    if(rig&&window.RigEdit)window.RigEdit.mountRigSummary(w,rig);
    return w;
  }

  function panelGroupList(key, title, translate) {
    var w = el("div");
    var groups = M.groupBy(DATA.rigs, key);
    w.appendChild(head(title, groups.length, t("p.count.rows")));
    groups.forEach(function (g) {
      var gd = el("div", "group");
      var h = el("h3");
      h.appendChild(el("span", "", translate ? t(translate + g.key) : g.key));
      h.appendChild(el("span", "tcount", g.items.length + " " + t("p.count.rigs")));
      gd.appendChild(h);
      var row = el("div", "people");
      g.items.forEach(function (r) {
        var p = el("span", "person");
        p.appendChild(el("b", "", r.id));
        p.appendChild(el("span", "", key === "status" ? r.location : t("status." + r.status)));
        row.appendChild(p);
      });
      gd.appendChild(row);
      w.appendChild(gd);
    });
    return w;
  }

  function panelOnboard() {
    var w = el("div");
    var on = M.crewOn(DATA.crew);
    w.appendChild(head(t("p.crewOn"), on.length, t("p.count.people")));
    M.groupBy(on, "rig").forEach(function (g) {
      var gd = el("div", "group");
      var h = el("h3");
      h.appendChild(el("span", "", g.key));
      h.appendChild(el("span", "tcount", g.items.length + " " + t("p.count.people")));
      gd.appendChild(h);
      var row = el("div", "people");
      g.items.forEach(function (c) {
        var p = el("span", "person");
        p.appendChild(el("b", "", c.name));
        p.appendChild(el("span", "", c.position));
        row.appendChild(p);
      });
      gd.appendChild(row);
      w.appendChild(gd);
    });
    return w;
  }

  function panelTable(panel, title, unit) {
    var w = el("div");
    var rows = M.panelRows(DATA, panel, t);
    w.appendChild(head(title, rows.length, unit || t("p.count.rows")));
    w.appendChild(table(M.panelHead(panel, t), rows));
    return w;
  }

  var RQ_LABEL = { rqbm: "eqbm", rqparts: "eqparts", rqpms: "eqpms", rqsheets: "eqsheets", rqsched: "eqsched" };
  function leafTitle(id) {
    var p = id.split(":");
    if (RQ_LABEL[p[0]] && DATA.rigs[+p[1]]) {
      var base = DATA.rigs[+p[1]].id + " - ";
      if (p[0] === "rqbm" && p[2]) return base + t("tree.m" + p[2]);
      return base + t("tree." + RQ_LABEL[p[0]]);
    }
    var eq = M.equipmentFor(DATA, id);
    if (eq) {
      if (p[0] === "eq") return eq.name;
      if (p[0] === "eqhistory") return eq.name + " · " + t("pm.history");
      if (p[0] === "eqbm" && M.MANUAL_KIND[p[2]]) return eq.name + " · " + t("tree.m" + p[2]);
      return eq.name + " · " + t("tree." + p[0]);
    }
    return t("tree." + id);
  }

  function renderMain() {
    var host = document.getElementById("main");
    host.textContent = "";
    var p;
    var key = current.split(":");
    var subview = key[0].startsWith("item-") ? key[0].slice(5) : null;
    if (subview) key[0] = "eqitem";
    if (current === "root") p = panelRoot();
    else if (key[0] === "rig") p = panelRoot(DATA.rigs[+key[1]]);
    else if (key[0] === "rig-equipment") {
      var rig = DATA.rigs[+key[1]];
      var count = M.countFor(DATA, current);
      p = el("div");
      if (count) p.appendChild(head(rig.id + " · " + t("tree.equipment"), count, t("p.count.rows")));
      else p.appendChild(el("h2", "", rig.id + " · " + t("tree.equipment")));
      p.appendChild(el("p", "meta", t(count ? "p.equipmentSelect" : "p.equipmentUnverified")));
    }
    else if (key[0] === "eq" || key[0] === "eqpms" || key[0] === "eqhistory") {
      p = el("div");
      if(key[0]==="eqhistory"){
        var h=el("h2"), a=M.equipmentFor(DATA,current);
        h.append(el("bdi","",a?a.name:"")," · ",t("pm.history"));p.appendChild(h);
      }else{
        p.appendChild(el("h2", "", leafTitle(current)));
        p.appendChild(el("p", "meta", t("p.equipmentCategory")));
      }
    }
    else if (key[0] === "eqgrp" || key[0] === "eqitem") {
      var grp = DATA.equipGroups && DATA.equipGroups[+key[1]];
      var catTitle = key[0] === "eqgrp" && grp
        ? DATA.rigs[+key[2].split("-")[1]].id + " · " + (grp.defaultEngines && grp.name === "محركات" ? t("tree.engines") : grp.name)
        : (DATA.equipItems[+key[1]] || {}).name || "";
      if (key[0] === "eqitem") {
        p = el("div");
        p.appendChild(el("h2", "", catTitle));
        var xcard = el("div", "card");
        var values = M.panelRows(DATA, current, t)[0] || [];
        M.panelHead(current, t).slice(1).forEach(function (label, n) {
          var field = el("div", "row");
          field.appendChild(el("span", "", label));
          field.appendChild(el("b", "", show(values[n + 1])));
          xcard.appendChild(field);
        });
        if(!subview||subview === "profile")p.appendChild(xcard);
      }
      else if (M.panelRecords(DATA, current).length) {
        p = el("div");
        p.appendChild(head(catTitle, M.panelRecords(DATA, current).length, t("p.count.rows")));
        p.appendChild(el("p", "meta", t("p.catSelect")));
      }
      else {
        p = el("div");
        p.appendChild(el("h2", "", catTitle));
        p.appendChild(el("p", "meta", t("p.catEmpty")));
      }
    }
    else if (key[0] === "rig-onboard" || key[0] === "rig-offrig") {
      p = panelTable(current, DATA.rigs[+key[1]].id + " \u00b7 " + t("tree." + key[0].slice(4)), t("p.count.people"));
    }
    else if (key[0] === "rig-mr") p = panelTable(current, DATA.rigs[+key[1]].id + " \u00b7 " + t("tree.mr"));
    else if (key[0] === "rig-location" || key[0] === "rig-status" || key[0] === "rig-type") {
      var kind = key[0].slice(4);
      var rr = DATA.rigs[+key[1]];
      p = el("div");
      p.appendChild(el("h2", "", rr.id + " \u00b7 " + t("tree." + kind)));
      var fc = el("div", "card");
      var fr = el("div", "row");
      fr.appendChild(el("span", "", t("tree." + kind)));
      fr.appendChild(el("b", "", kind === "location" ? show(rr.location) : (rr[kind] == null ? t("p.unset") : t(kind + "." + rr[kind]))));
      fc.appendChild(fr);
      p.appendChild(fc);
    }
    else if (RQ_LABEL[key[0]]) {
      p = el("div");
      p.appendChild(el("h2", "", leafTitle(current)));
      p.appendChild(el("p", "meta", t("p.equipmentUnverified")));
      var openEquipment = el("button", "chip gold-action equipment-cta", t("p.openEquipment"));
      openEquipment.type = "button";
      openEquipment.addEventListener("click", function () {
        var mobile = document.querySelector(".fleet-branch-list");
        var id = "rig-equipment:" + key[1];
        if (mobile) mobile.dispatchEvent(new CustomEvent("equipment-open", { detail: id }));
        else { current = id; render(); }
      });
      p.appendChild(openEquipment);
    }
    else if (current === "onboard") p = panelOnboard();
    else if (current === "location") p = panelGroupList("location", t("tree.location"), null);
    else if (current === "status") p = panelGroupList("status", t("tree.status"), "status.");
    else if (current === "type") p = panelGroupList("type", t("tree.type"), "type.");
    else p = panelTable(current, leafTitle(current), current === "offrig" ? t("p.count.people") : t("p.count.rows"));
    host.appendChild(p);
    if (window.RigEdit) {
      window.RigEdit.decorate(host, current);
      var legacyAsset = M.equipmentFor(DATA, current);
      if (legacyAsset) {
        var legacyView={eq:null,eqbm:"library",eqparts:"spares",eqpms:"pm",eqsheets:"pm-templates",eqsched:"pm-schedules",eqhistory:"pm-history"}[key[0]];
        if(key[0]==="eqbm"&&M.MANUAL_KIND[key[2]])legacyView="lib-"+(key[2]==="service"?"maintenance":key[2]);
        if(legacyView!==undefined)window.RigEdit.mountAssetProfile(p,"equipment",legacyAsset,legacyAsset.rig,legacyView);
      } else if (key[0] === "eqitem") {
        var asset = DATA.equipItems[+key[1]];
        var group = asset && DATA.equipGroups.find(function (g) { return g.id === asset.grp; });
        if (group) window.RigEdit.mountAssetProfile(p, "equip_items", asset, group.rig, subview);
      }
    }
  }

  function renderChrome() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.getElementById("title").textContent = t("app.title");
    document.getElementById("sub").textContent = t("app.sub");
    document.getElementById("langbtn").textContent = t("app.lang");
    var tag = document.getElementById("demotag");
    if (window.RigEdit) window.RigEdit.refreshTag(tag);
    document.getElementById("signout").textContent = t("auth.signout");
    document.title = t("app.title");
  }

  function render() {
    renderChrome();
    renderDiagram();
    renderMain();
  }

  // Node keys for rigs and categories use display indexes. Before replacing
  // rows, map those indexes by record identity, so a save, rename, or reshuffle
  // cannot move a selection. UUID-keyed equipment nodes need no map.
  function remapNode(id, maps) {
    var p = id.split(":"), kind = p[0];
    if (p.length === 1) return id;
    var map = kind === "eqgrp" ? maps.groups : (kind === "eqitem" || kind.startsWith("item-")) ? maps.items :
      /^eq/.test(kind) ? maps.equipment : /^(rig|rig-|rq)/.test(kind) ? maps.rigs : null;
    if (map && /^\d+$/.test(p[1])) {
      if (map[+p[1]] == null) return null;
      p[1] = map[+p[1]];
    }
    var last = /^rig-(\d+)$/.exec(p[p.length - 1]);
    if (last) {
      var rigIndex = maps.rigs[+last[1]];
      if (rigIndex == null) return null;
      p[p.length - 1] = "rig-" + rigIndex;
    }
    return p.join(":");
  }

  function indexMap(before, after) {
    var indexes = new Map();
    (after || []).forEach(function (row, i) { indexes.set(row.id, i); });
    return (before || []).map(function (row) { return indexes.get(row.id); });
  }

  window.RigApp = {
    setData: function (d) {
      if (DATA) {
        var maps = { rigs: indexMap(DATA.rigs, d.rigs), equipment: indexMap(DATA.equipment, d.equipment),
          groups: indexMap(DATA.equipGroups, d.equipGroups), items: indexMap(DATA.equipItems, d.equipItems) };
        function remapOpen(open) {
          var next = {};
          Object.keys(open).forEach(function (k) {
            var key = remapNode(k, maps);
            if (key) next[key] = open[k];
          });
          return next;
        }
        current = remapNode(current, maps) || "root";
        expanded = remapOpen(expanded);
        rigOpen = remapOpen(rigOpen);
        focusRig = maps.rigs[focusRig] == null ? -1 : maps.rigs[focusRig];
        if (M.equipmentFor(DATA, current) && !M.equipmentFor(d, current)) {
          current = focusRig >= 0 ? "rig-equipment:" + focusRig : "root";
        }
      }
      DATA = d;
      tree = mobileCounts = null;
      render();
    },
    clear: function () { DATA = tree = mobileCounts = null; current = "root"; focusRig = -1; rigOpen = {}; expanded = {}; },
    getData: function () { return DATA; },
    render: render
  };
  window.RigApp.mount = function (data, initialLang) {
    lang = initialLang;
    document.getElementById("langbtn").addEventListener("click", function () {
      lang = lang === "ar" ? "en" : "ar";
      render();
    });
    document.getElementById("dgwrap").addEventListener("scroll", updateCue);
    window.RigApp.setData(data);
  };
  var rsz;
  window.addEventListener("resize", function () {
    clearTimeout(rsz);
    if (DATA) rsz = setTimeout(function () { if (DATA) renderDiagram(); }, 150);
  });
})();
