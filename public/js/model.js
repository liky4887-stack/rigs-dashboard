/* Pure UI logic, no DOM. Tested with node (tests/js/model.test.js). Own code, nothing copied from any other project. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DashModel = factory();
})(typeof self !== "undefined" ? self : this, function () {
  // The owner's sketch (2026-12-03 photo), fixed order: equipment (Books, Parts, PMS),
  // crew (on board, off rig), then Location, Status, Type, MR History.
  var TREE = [
    { id: "root", label: "tree.root", children: [
      { id: "equipment", label: "tree.equipment", children: [
        { id: "books", label: "tree.books" },
        { id: "parts", label: "tree.parts" },
        { id: "pms", label: "tree.pms" },
        { id: "manuals", label: "tree.manuals", children: [
          { id: "mservice", label: "tree.mservice" },
          { id: "mparts", label: "tree.mparts" },
          { id: "moperation", label: "tree.moperation" }
        ] }
      ] },
      { id: "crew", label: "tree.crew", children: [
        { id: "onboard", label: "tree.onboard" },
        { id: "offrig", label: "tree.offrig" }
      ] },
      { id: "location", label: "tree.location" },
      { id: "status", label: "tree.status" },
      { id: "type", label: "tree.type" },
      { id: "mr", label: "tree.mr" }
    ] }
  ];

  function leaves() {
    var out = [];
    (function walk(n) {
      if (n.children) n.children.forEach(walk);
      else out.push(n.id);
    })(TREE[0]);
    return out;
  }

  // Interactive diagram layout (his 2026-12-10 voice: a map, touch a node and the next
  // thing appears, not a sidebar). Pure geometry so node tests can lock it.
  var DG = { W: 170, H: 46, LEVEL: 110, ROW: 16, PAD: 24 };
  // phones: wide+tall enough that the longest Arabic label (سجل الصيانة والإصلاح)
  // fits on two lines with clear space around the glyphs; everything else scrolls
  var DG_COMPACT = { W: 170, H: 46, LEVEL: 48, ROW: 12, PAD: 14 }; // phones

  function layout(expanded, opts) {
    var G = opts || DG;
    var nodes = [], edges = [], slot = 0, maxDepth = 0;
    (function place(node, depth, parent) {
      maxDepth = Math.max(maxDepth, depth);
      var open = !!expanded[node.id];
      var entry = { id: node.id, label: node.label, depth: depth, branch: !!node.children, open: open, x: 0, y: 0 };
      nodes.push(entry);
      if (node.children && open) {
        node.children.forEach(function (ch) { place(ch, depth + 1, entry); });
        // midpoint of the direct children's centers
        var kids = nodes.slice(nodes.indexOf(entry) + 1).filter(function (n) { return n.depth === depth + 1; });
        entry.y = (kids[0].y + kids[kids.length - 1].y) / 2;
        kids.forEach(function (k) { edges.push({ from: node.id, to: k.id }); });
      } else {
        entry.slot = slot;
        entry.y = G.PAD + slot * (G.H + G.ROW) + G.H / 2;
        slot++;
      }
      entry.x = G.PAD + depth * (G.W + G.LEVEL) + G.W / 2;
    })(TREE[0], 0, null);
    var byId = {};
    nodes.forEach(function (n) { byId[n.id] = n; });
    var paths = edges.map(function (e) {
      var p = byId[e.from], c = byId[e.to];
      var x1 = p.x + G.W / 2, x2 = c.x - G.W / 2, mid = (x1 + x2) / 2;
      return { from: e.from, to: e.to, d: "M " + x1 + " " + p.y + " H " + mid + " V " + c.y + " H " + x2 };
    });
    return {
      nodes: nodes,
      paths: paths,
      width: G.PAD * 2 + (maxDepth + 1) * G.W + maxDepth * G.LEVEL,
      height: G.PAD * 2 + Math.max(1, slot) * (G.H + G.ROW) - G.ROW
    };
  }

  function groupBy(list, key) {
    var out = [];
    var seen = {};
    list.forEach(function (x) {
      var v = x[key];
      if (!seen[v]) { seen[v] = { key: v, items: [] }; out.push(seen[v]); }
      seen[v].items.push(x);
    });
    return out;
  }

  function crewOn(crew) { return crew.filter(function (c) { return c.status === "On board"; }); }
  function crewOff(crew) { return crew.filter(function (c) { return c.status === "Off rig"; }); }

  // Row models per panel. Every row is an array of plain strings the renderer prints as-is.
  var MANUAL_KIND = { mservice: "Service", mparts: "Parts", moperation: "Operation" };

  function panelRows(data, panel, t) {
    if (MANUAL_KIND[panel]) return data.manuals.filter(function (m) { return m.kind === MANUAL_KIND[panel]; }).map(function (m) { return [m.rig, m.title, m.rev, m.updated]; });
    if (panel === "books") return data.books.map(function (b) { return [b.rig, b.title, b.rev, b.updated]; });
    if (panel === "parts") return data.parts.map(function (p) { return [p.rig, p.part, String(p.qty)]; });
    if (panel === "pms") return data.pms.map(function (p) { return [p.rig, p.rule, p.interval + " " + t("f.hours"), p.last, p.next]; });
    if (panel === "offrig") return crewOff(data.crew).map(function (c) { return [c.name, c.position, c.rig]; });
    if (panel === "mr") return data.mr.map(function (m) { return [m.date, m.rig, m.item, m.text]; });
    return [];
  }

  function panelHead(panel, t) {
    if (MANUAL_KIND[panel]) return [t("f.rig"), t("f.title"), t("f.rev"), t("f.updated")];
    if (panel === "books") return [t("f.rig"), t("f.title"), t("f.rev"), t("f.updated")];
    if (panel === "parts") return [t("f.rig"), t("f.part"), t("f.qty")];
    if (panel === "pms") return [t("f.rig"), t("f.rule"), t("f.interval"), t("f.last"), t("f.next")];
    if (panel === "offrig") return [t("f.name"), t("f.position"), t("f.home")];
    if (panel === "mr") return [t("f.date"), t("f.rig"), t("f.item"), t("f.text")];
    return [];
  }

  function countFor(data, panel) {
    if (panel === "root") return data.rigs.length;
    if (panel === "equipment") return data.books.length + data.parts.length + data.pms.length + data.manuals.length;
    if (panel === "crew") return data.crew.length;
    if (panel === "onboard") return crewOn(data.crew).length;
    if (panel === "offrig") return crewOff(data.crew).length;
    if (panel === "manuals") return data.manuals.length;
    if (MANUAL_KIND[panel]) return data.manuals.filter(function (m) { return m.kind === MANUAL_KIND[panel]; }).length;
    if (panel === "books") return data.books.length;
    if (panel === "parts") return data.parts.length;
    if (panel === "pms") return data.pms.length;
    if (panel === "mr") return data.mr.length;
    if (panel === "location") return groupBy(data.rigs, "location").length;
    if (panel === "status") return groupBy(data.rigs, "status").length;
    if (panel === "type") return groupBy(data.rigs, "type").length;
    return 0;
  }

  return { TREE: TREE, leaves: leaves, groupBy: groupBy, crewOn: crewOn, crewOff: crewOff, panelRows: panelRows, panelHead: panelHead, countFor: countFor, MANUAL_KIND: MANUAL_KIND, layout: layout, DG: DG, DG_COMPACT: DG_COMPACT };
});
