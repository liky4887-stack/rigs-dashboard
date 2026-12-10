/* Rendering only: every string goes through textContent, never raw HTML insertion. */
(function () {
  var M = window.DashModel, I = window.DashI18n, DATA = window.DemoData;
  var lang = "ar";
  var current = "root";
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

  function renderDiagram() {
    var host = document.getElementById("diagram");
    host.textContent = "";
    var G = dgOpts();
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
      b.appendChild(el("span", "tcount", String(M.countFor(DATA, n.id))));
      b.addEventListener("click", function (ev) {
        if (n.branch) {
          // the +/− badge toggles; the node body only reveals (his "touch and they appear")
          if (ev.target.classList.contains("dg-plus")) { expanded[n.id] = !expanded[n.id]; renderDiagram(); return; }
          if (!expanded[n.id]) expanded[n.id] = true;
          if (n.id === "root" || n.id === "fleet" || n.id.split(":")[0] === "rig" || n.id.split(":")[0] === "rig-equipment") {
            current = n.id;
            render();
            if (n.id === "fleet" && window.matchMedia("(max-width: 700px)").matches) {
              var firstRig = document.querySelector('.dg-node[data-node^="rig:"]');
              if (firstRig) firstRig.scrollIntoView({ block: "nearest", inline: "nearest" });
            }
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

  function statusPill(s) { return el("span", "pill st-" + s, t("status." + s)); }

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
      rt.appendChild(el("b", "", t("type." + r.type)));
      c.appendChild(rt);
      var rl = el("div", "row");
      rl.appendChild(el("span", "", t("tree.location")));
      rl.appendChild(el("b", "", r.location));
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

  function leafTitle(id) {
    var p = id.split(":");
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
    if (current === "root" || current === "fleet") p = panelRoot();
    else if (key[0] === "rig") p = panelRoot(DATA.rigs[+key[1]]);
    else if (key[0] === "rig-equipment") {
      var rig = DATA.rigs[+key[1]];
      var count = M.countFor(DATA, current);
      p = el("div");
      p.appendChild(head(rig.id + " · " + t("tree.equipment"), count, t("p.count.rows")));
      p.appendChild(el("p", "meta", t(count ? "p.equipmentSelect" : "p.equipmentUnverified")));
    }
    else if (current === "onboard") p = panelOnboard();
    else if (current === "location") p = panelGroupList("location", t("tree.location"), null);
    else if (current === "status") p = panelGroupList("status", t("tree.status"), "status.");
    else if (current === "type") p = panelGroupList("type", t("tree.type"), "type.");
    else p = panelTable(current, leafTitle(current), current === "offrig" ? t("p.count.people") : t("p.count.rows"));
    host.appendChild(p);
  }

  function renderChrome() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.getElementById("title").textContent = t("app.title");
    document.getElementById("sub").textContent = t("app.sub");
    document.getElementById("langbtn").textContent = t("app.lang");
    document.getElementById("demotag").textContent = t("app.demo");
    document.title = t("app.title");
  }

  function render() {
    renderChrome();
    renderDiagram();
    renderMain();
  }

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
