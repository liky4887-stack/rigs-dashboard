/* Rendering only: every string goes through textContent, never raw HTML insertion. */
(function () {
  var M = window.DashModel, I = window.DashI18n, DATA = window.DemoData;
  var lang = "ar";
  var current = "root";

  function t(k) { return I.t(lang, k); }
  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    return n;
  }

  function renderTree() {
    var host = document.getElementById("tree");
    host.textContent = "";
    function build(node, into) {
      var li = el("li", "tnode");
      var b = el("button", "tbtn" + (node.children ? " branch" : "") + (current === node.id ? " on" : ""));
      b.setAttribute("data-node", node.id);
      b.appendChild(el("span", "", t(node.label)));
      var c = M.countFor(DATA, node.id);
      b.appendChild(el("span", "tcount", String(c)));
      b.addEventListener("click", function () { current = node.id; render(); });
      li.appendChild(b);
      if (node.children) {
        var ul = el("ul");
        node.children.forEach(function (ch) { build(ch, ul); });
        li.appendChild(ul);
      }
      into.appendChild(li);
    }
    var root = el("ul");
    M.TREE[0].children.forEach(function (n) { build(n, root); });
    // root row itself is the "all rigs" panel
    var top = el("ul");
    var li = el("li", "tnode");
    var b = el("button", "tbtn" + (current === "root" ? " on" : ""));
    b.setAttribute("data-node", "root");
    b.appendChild(el("span", "", t("tree.root")));
    b.appendChild(el("span", "tcount", String(M.countFor(DATA, "root"))));
    b.addEventListener("click", function () { current = "root"; render(); });
    li.appendChild(b);
    top.appendChild(li);
    host.appendChild(top);
    host.appendChild(root);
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

  function panelRoot() {
    var w = el("div");
    w.appendChild(head(t("p.rigs"), DATA.rigs.length, t("p.count.rigs")));
    var grid = el("div", "cards");
    DATA.rigs.forEach(function (r) {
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

  function panelOnboardBody() {
    var w = el("div");
    M.groupBy(M.crewOn(DATA.crew), "rig").forEach(function (g) {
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

  function panelOnboard() {
    var w = el("div");
    var on = M.crewOn(DATA.crew);
    w.appendChild(head(t("p.crewOn"), on.length, t("p.count.people")));
    w.appendChild(panelOnboardBody());
    return w;
  }

  function panelTable(panel, title, unit) {
    var w = el("div");
    var rows = M.panelRows(DATA, panel, t);
    w.appendChild(head(title, rows.length, unit || t("p.count.rows")));
    w.appendChild(table(M.panelHead(panel, t), rows));
    return w;
  }

  function panelBranch(kids) {
    var w = el("div");
    kids.forEach(function (k) {
      var gd = el("div", "group");
      var h = el("h3");
      h.appendChild(el("span", "", t("tree." + k)));
      h.appendChild(el("span", "tcount", String(M.countFor(DATA, k))));
      gd.appendChild(h);
      if (k === "onboard") gd.appendChild(panelOnboardBody());
      else gd.appendChild(table(M.panelHead(k, t), M.panelRows(DATA, k, t)));
      w.appendChild(gd);
    });
    return w;
  }

  function renderMain() {
    var host = document.getElementById("main");
    host.textContent = "";
    var p;
    if (current === "root") p = panelRoot();
    else if (current === "equipment") p = panelBranch(["books", "parts", "pms"]);
    else if (current === "crew") p = panelBranch(["onboard", "offrig"]);
    else if (current === "onboard") p = panelOnboard();
    else if (current === "location") p = panelGroupList("location", t("tree.location"), null);
    else if (current === "status") p = panelGroupList("status", t("tree.status"), "status.");
    else if (current === "type") p = panelGroupList("type", t("tree.type"), "type.");
    else p = panelTable(current, t("tree." + current), current === "offrig" ? t("p.count.people") : t("p.count.rows"));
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
    renderTree();
    renderMain();
  }

  document.getElementById("langbtn").addEventListener("click", function () {
    lang = lang === "ar" ? "en" : "ar";
    render();
  });
  render();
})();
