/* Rendering only: every string goes through textContent, never raw HTML insertion. */
(function () {
  var M = window.DashModel, I = window.DashI18n;
  var DATA = window.EmptyData; // filled from Supabase after sign-in (public/js/edit.js)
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
    nav.appendChild(el("p", "meta", (rig.status == null ? t("p.unset") : t("status." + rig.status)) + " \u00b7 " + (rig.type == null ? t("p.unset") : t("type." + rig.type)) + " \u00b7 " + show(rig.location)));
    var list = el("div", "fleet-branch-list");
    function branch(id, label) {
      var open = !!rigOpen[id];
      var b = el("button", "chip fleet-rig fleet-branch" + (open ? " on" : ""), label);
      b.type = "button";
      b.dataset.node = id;
      b.setAttribute("aria-expanded", String(open));
      b.addEventListener("click", function () {
        rigOpen[id] = !rigOpen[id]; current = id; render();
        host.querySelector('[data-node="' + id + '"]').focus({ preventScroll: true });
      });
      return b;
    }
    function leaf(id, label) {
      var b = el("button", "chip fleet-rig" + (current === id ? " on" : ""), label);
      b.type = "button";
      b.dataset.node = id;
      var count = M.countFor(DATA, id);
      if (count) b.appendChild(el("span", "tcount", String(count)));
      b.addEventListener("click", function () {
        current = id; render();
        host.querySelector('[data-node="' + id + '"]').focus({ preventScroll: true });
      });
      return b;
    }
    function sub() { return el("div", "fleet-branch-sub"); }
    var equipNode = M.treeFor(DATA)[0].children[i].children[0];
    function appendNode(target, node) {
      var label = node.label ? t(node.label) : node.raw;
      target.appendChild(node.children ? branch(node.id, label) : leaf(node.id, label));
      if (node.children && rigOpen[node.id]) {
        var children = sub();
        node.children.forEach(function (child) { appendNode(children, child); });
        target.appendChild(children);
      }
    }
    appendNode(list, equipNode);
    if (rigOpen[equipNode.id] && !M.countFor(DATA, equipNode.id)) {
      list.querySelector(".fleet-branch-sub").prepend(el("p", "meta", t("p.equipmentUnverified")));
    }
    list.appendChild(branch("rig-crew:" + i, t("tree.crew")));
    if (rigOpen["rig-crew:" + i]) {
      var cs = sub();
      cs.appendChild(leaf("rig-onboard:" + i, t("tree.onboard")));
      cs.appendChild(leaf("rig-offrig:" + i, t("tree.offrig")));
      list.appendChild(cs);
    }
    list.appendChild(leaf("rig-location:" + i, t("tree.location")));
    list.appendChild(leaf("rig-status:" + i, t("tree.status")));
    list.appendChild(leaf("rig-type:" + i, t("tree.type")));
    list.appendChild(leaf("rig-mr:" + i, t("tree.mr")));
    nav.appendChild(list);
    host.appendChild(nav);
    updateCue();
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
    var lay = M.layout(expanded, G, M.treeFor(DATA));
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
          if (n.id === "root" || n.id.split(":")[0] === "rig" || n.id.split(":")[0] === "rig-equipment" || n.id.split(":")[0] === "eqgrp") {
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
      grid.appendChild(c);
    });
    w.appendChild(grid);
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
    if (p.length > 1 && DATA.equipment[+p[1]]) {
      var name = DATA.equipment[+p[1]].name;
      if (p[0] === "eqbm") return name + " - " + t("tree.m" + p[2]);
      return name + " - " + t("tree." + p[0]);
    }
    return t("tree." + id);
  }

  function renderMain() {
    var host = document.getElementById("main");
    host.textContent = "";
    var p;
    var key = current.split(":");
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
    else if (key[0] === "eqgrp" || key[0] === "eqitem") {
      var gri = +key[2].split("-")[1];
      var catTitle = key[0] === "eqgrp"
        ? DATA.rigs[gri].id + " \u00b7 " + (DATA.equipGroups[+key[1]].defaultEngines && DATA.equipGroups[+key[1]].name === "محركات" ? t("tree.engines") : DATA.equipGroups[+key[1]].name)
        : DATA.equipItems[+key[1]].name;
      if (key[0] === "eqitem") {
        p = el("div");
        p.appendChild(el("h2", "", catTitle));
        var card = el("div", "card");
        var values = M.panelRows(DATA, current, t)[0];
        M.panelHead(current, t).slice(1).forEach(function (label, n) {
          var field = el("div", "row");
          field.appendChild(el("span", "", label));
          field.appendChild(el("b", "", show(values[n + 1])));
          card.appendChild(field);
        });
        p.appendChild(card);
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
    else if (RQ_LABEL[key[0]]) {
      p = el("div");
      p.appendChild(el("h2", "", leafTitle(current)));
      p.appendChild(el("p", "meta", t("p.equipmentUnverified")));
    }
    else if (current === "onboard") p = panelOnboard();
    else if (current === "location") p = panelGroupList("location", t("tree.location"), null);
    else if (current === "status") p = panelGroupList("status", t("tree.status"), "status.");
    else if (current === "type") p = panelGroupList("type", t("tree.type"), "type.");
    else p = panelTable(current, leafTitle(current), current === "offrig" ? t("p.count.people") : t("p.count.rows"));
    host.appendChild(p);
    if (window.RigEdit) window.RigEdit.decorate(host, current);
  }

  function renderChrome() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.getElementById("title").textContent = t("app.title");
    document.getElementById("sub").textContent = t("app.sub");
    document.getElementById("langbtn").textContent = t("app.lang");
    var tag = document.getElementById("demotag");
    if (!tag.textContent) tag.textContent = t("app.templates");
    document.title = t("app.title");
  }

  function render() {
    renderChrome();
    renderDiagram();
    renderMain();
  }

  // Node keys use display indexes. Before replacing rows, map those indexes by
  // record identity, so a save, rename, or reshuffle cannot move a selection.
  function remapNode(id, maps) {
    var p = id.split(":"), kind = p[0];
    if (p.length === 1) return id;
    var map = kind === "eqgrp" ? maps.groups : kind === "eqitem" ? maps.items :
      /^eq/.test(kind) ? maps.equipment : /^(rig|rig-|rq)/.test(kind) ? maps.rigs : null;
    if (map) {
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
      DATA = d;
      render();
    },
    getData: function () { return DATA; },
    render: render
  };
  document.getElementById("langbtn").addEventListener("click", function () {
    lang = lang === "ar" ? "en" : "ar";
    render();
  });
  var rsz;
  window.addEventListener("resize", function () {
    clearTimeout(rsz);
    rsz = setTimeout(renderDiagram, 150);
  });
  document.getElementById("dgwrap").addEventListener("scroll", updateCue);
  render();
})();
