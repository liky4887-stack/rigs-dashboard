/* Pure UI logic, no DOM. Tested with node (tests/js/model.test.js). Own code, nothing copied from any other project. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DashModel = factory();
})(typeof self !== "undefined" ? self : this, function () {
  // The owner's sketch (2026-12-03 photo), fixed order: equipment, crew (on board,
  // off rig), then Location, Status, Type, MR History. The Equipment subtree follows
  // the revised hierarchy: each individual equipment appears directly, and each
  // shows its books/manuals (Service, Parts, Operation per the sticky note), its spare
  // parts in stock, and its preventative maintenance system, split into preventative
  // maintenance sheets and the preventative maintenance schedule. Full phrases, never
  // "PMS". Equipment nodes carry raw data names (stored values stay as entered).
  // No verified rig equipment: keep the original branching shape (his 2026-12-10
  // "same picture exactly" voice) as empty rq* categories, never copied samples.
  function rqShape(i) {
    return [
      { id: "rqbm:" + i, label: "tree.eqbm", children: [
        { id: "rqbm:" + i + ":service", label: "tree.mservice" },
        { id: "rqbm:" + i + ":parts", label: "tree.mparts" },
        { id: "rqbm:" + i + ":operation", label: "tree.moperation" }
      ] },
      { id: "rqparts:" + i, label: "tree.eqparts" },
      { id: "rqpms:" + i, label: "tree.eqpms", children: [
        { id: "rqsheets:" + i, label: "tree.eqsheets" },
        { id: "rqsched:" + i, label: "tree.eqsched" }
      ] }
    ];
  }

  function treeFor(data) {
    function equipmentNode(e, scope) {
      var i = e.id;
      var suffix = scope ? ":" + scope : "";
      return { id: "eq:" + i + suffix, raw: e.name, children: [
        { id: "eqbm:" + i + suffix, label: "tree.eqbm", children: [
          { id: "eqbm:" + i + ":service" + suffix, label: "tree.mservice" },
          { id: "eqbm:" + i + ":parts" + suffix, label: "tree.mparts" },
          { id: "eqbm:" + i + ":operation" + suffix, label: "tree.moperation" }
        ] },
        { id: "eqparts:" + i + suffix, label: "tree.eqparts" },
        { id: "eqpms:" + i + suffix, label: "tree.eqpms", children: [
          { id: "eqsheets:" + i + suffix, label: "tree.eqsheets" },
          { id: "eqsched:" + i + suffix, label: "tree.eqsched" },
          { id: "eqhistory:" + i + suffix, label: "pm.history" }
        ] }
      ] };
    }
    var rigKids = data.rigs.map(function (rig, i) {
      var mine = [];
      data.equipment.forEach(function (e) {
        if (e.rig === rig.id) mine.push(equipmentNode(e, "rig-" + i));
      });
      // Named equipment categories (owner 2026-12-10: "خلّيها مرنة نقدر نضيف"): the
      // editor adds any category (محركات is seeded first), each holding its own
      // items; an item node opens that item's detail record. Category names are
      // stored values, shown as entered.
      var groups = [];
      (data.equipGroups || []).forEach(function (g, gi) {
        if (g.rig !== rig.id) return;
        var items = [];
        (data.equipItems || []).forEach(function (x, xi) {
          if (x.grp !== g.id) return;
          var id = "eqitem:" + xi + ":rig-" + i;
          var item = {id:id,raw:x.name};
          if(x.archiveSupported) {
            var end = ":" + xi + ":rig-" + i;
            item.children = [
              {id:"item-profile"+end,label:"profile.title"},
              {id:"item-library"+end,label:"library.title",children:[
                {id:"item-lib-maintenance"+end,label:"library.maintenance"},
                {id:"item-lib-parts"+end,label:"library.parts"},
                {id:"item-lib-operation"+end,label:"library.operation"}
              ]},
              {id:"item-spares"+end,label:"tree.eqparts"},
              {id:"item-pm"+end,label:"pm.title",children:[
                {id:"item-pm-templates"+end,label:"tree.eqsheets"},
                {id:"item-pm-schedules"+end,label:"tree.eqsched"},
                {id:"item-pm-history"+end,label:"pm.history"}
              ]}
            ];
          }
          items.push(item);
        });
        var gn = { id: "eqgrp:" + gi + ":rig-" + i, raw: g.name };
        if (g.defaultEngines && g.name === "محركات") { gn.label = "tree.engines"; delete gn.raw; }
        if (items.length) gn.children = items;
        groups.push(gn);
      });
      var equipment = { id: "rig-equipment:" + i, label: "tree.equipment" };
      equipment.children = groups.concat(mine.length ? mine : rqShape(i));
      return { id: "rig:" + i, raw: rig.id, children: [
        equipment,
        { id: "rig-crew:" + i, label: "tree.crew", children: [
          { id: "rig-onboard:" + i, label: "tree.onboard" },
          { id: "rig-offrig:" + i, label: "tree.offrig" }
        ] },
        { id: "rig-location:" + i, label: "tree.location" },
        { id: "rig-status:" + i, label: "tree.status" },
        { id: "rig-type:" + i, label: "tree.type" },
        { id: "rig-mr:" + i, label: "tree.mr" }
      ] };
    });
    // His 2026-12-10 15:30 voice: no fleet-level split. The root holds the 12 rigs
    // and each rig contains its own complete record (equipment, system, crew,
    // location, status, type, repair history).
    return [
      { id: "root", label: "tree.root", children: rigKids }
    ];
  }

  function leaves(tree) {
    var out = [];
    (function walk(n) {
      if (n.children) n.children.forEach(walk);
      else out.push(n.id);
    })(tree[0]);
    return out;
  }

  // Interactive diagram layout (his 2026-12-10 voice: a map, touch a node and the next
  // thing appears, not a sidebar). Pure geometry so node tests can lock it.
  // DW overrides the node width per depth so the long full phrases ("Preventative
  // maintenance system/schedule") fit on two lines with space around the glyphs.
  var DG = { W: 170, H: 46, LEVEL: 60, ROW: 16, PAD: 24, DW: [170, 170, 170, 250, 220, 250, 220] };
  // phones: same widths tuned down to the 11.5px compact font; everything else scrolls
  var DG_COMPACT = { W: 170, H: 46, LEVEL: 40, ROW: 12, PAD: 14, DW: [170, 170, 170, 240, 220, 240, 220] };

  function layout(expanded, opts, tree) {
    var G = opts || DG;
    var nodes = [], edges = [], slot = 0, maxDepth = 0;
    function colW(d) { return (G.DW && G.DW[d]) || G.W; }
    var center = [G.PAD + colW(0) / 2];
    (function place(node, depth, parent) {
      maxDepth = Math.max(maxDepth, depth);
      while (center.length <= depth) {
        var d = center.length;
        center.push(center[d - 1] + colW(d - 1) / 2 + G.LEVEL + colW(d) / 2);
      }
      var open = !!expanded[node.id];
      var entry = { id: node.id, label: node.label, raw: node.raw, depth: depth, branch: !!node.children, open: open, x: center[depth], y: 0, w: colW(depth) };
      nodes.push(entry);
      if (node.children && node.children.length && open) {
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
    })(tree[0], 0, null);
    var byId = {};
    nodes.forEach(function (n) { byId[n.id] = n; });
    var paths = edges.map(function (e) {
      var p = byId[e.from], c = byId[e.to];
      var x1 = p.x + p.w / 2, x2 = c.x - c.w / 2, mid = (x1 + x2) / 2;
      return { from: e.from, to: e.to, d: "M " + x1 + " " + p.y + " H " + mid + " V " + c.y + " H " + x2 };
    });
    var width = G.PAD * 2;
    for (var d2 = 0; d2 <= maxDepth; d2++) width += colW(d2) + (d2 < maxDepth ? G.LEVEL : 0);
    return {
      nodes: nodes,
      paths: paths,
      width: width,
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

  // Equipment node IDs use database IDs so a refresh or row reorder cannot
  // move a selected category to a different piece of equipment.
  var MANUAL_KIND = { service: "Service", parts: "Parts", operation: "Operation" };

  function grpId(data, i) { return data.equipGroups[+i].id; }

  function equipmentFor(data, panel) {
    var segments = panel.split(":");
    if (!/^(eq|eqbm|eqparts|eqpms|eqsheets|eqsched|eqhistory)$/.test(segments[0])) return null;
    var id = segments[1];
    // Numeric positions are accepted for legacy pure-model callers only; UI IDs
    // always use actual equipment IDs (UUIDs in the database).
    return data.equipment.find(function (e) { return e.id === id; }) || (/^\d+$/.test(id) ? data.equipment[+id] : null);
  }

  // The raw records behind a panel (ids included), so the edit surface can open
  // the exact row being viewed. panelRows renders the same records.
  function panelRecords(data, panel) {
    var p = panel.split(":");
    var eq = equipmentFor(data, panel);
    if (eq && p[0] === "eqbm") {
      var kind = MANUAL_KIND[p[2]];
      return data.manuals.filter(function (m) { return m.eq === eq.id && (!kind || m.kind === kind); });
    }
    if (eq && p[0] === "eqparts") return data.parts.filter(function (x) { return x.eq === eq.id; });
    if (eq && p[0] === "eqsheets") return data.sheets.filter(function (x) { return x.eq === eq.id; });
    if (eq && p[0] === "eqsched") return data.sched.filter(function (x) { return x.eq === eq.id; });
    if (p[0] === "rig-onboard" || p[0] === "rig-offrig") {
      var want = p[0] === "rig-onboard" ? "On board" : "Off rig";
      return data.crew.filter(function (c) { return c.rig === data.rigs[+p[1]].id && c.status === want; });
    }
    if (p[0] === "rig-mr") return data.mr.filter(function (m) { return m.rig === data.rigs[+p[1]].id; });
    if (p[0] === "rig-equipment") return data.equipment.filter(function (e) { return e.rig === data.rigs[+p[1]].id; });
    if (p[0] === "eqgrp") return (data.equipItems || []).filter(function (x) { return x.grp === grpId(data, p[1]); });
    if (p[0] === "eqitem") return [data.equipItems[+p[1]]];
    if (panel === "offrig") return crewOff(data.crew);
    if (panel === "mr") return data.mr;
    return [];
  }

  function panelRows(data, panel, t) {
    var p = panel.split(":");
    if (p[0] === "eqbm") {
      return panelRecords(data, panel).map(function (m) { return MANUAL_KIND[p[2]] ? [m.title, m.rev, m.updated] : [t("kind." + m.kind), m.title, m.rev, m.updated]; });
    }
    if (p[0] === "eqparts") return panelRecords(data, panel)
      .map(function (x) { return [x.part, x.qty == null ? "" : String(x.qty)]; });
    if (p[0] === "eqsheets") return panelRecords(data, panel)
      .map(function (x) { return [x.title, x.rev, x.updated]; });
    if (p[0] === "eqsched") return panelRecords(data, panel)
      .map(function (x) { return [x.task, x.interval == null ? "" : x.interval + " " + t("f.hours"), x.last, x.next]; });
    if (p[0] === "rig-onboard" || p[0] === "rig-offrig") {
      var want = p[0] === "rig-onboard" ? "On board" : "Off rig";
      return data.crew.filter(function (c) { return c.rig === data.rigs[+p[1]].id && c.status === want; })
        .map(function (c) { return [c.name, c.position]; });
    }
    if (p[0] === "rig-mr") return data.mr.filter(function (m) { return m.rig === data.rigs[+p[1]].id; })
      .map(function (m) { return [m.date, m.item, m.text]; });
    if (p[0] === "eqgrp" || p[0] === "eqitem") return panelRecords(data, panel).map(function (x) {
      return [x.name, x.manufacturer, x.model, x.serial, x.asset_no,
              x.hours == null ? null : String(x.hours),
              x.status == null ? null : t("status." + x.status)];
    });
    if (panel === "offrig") return crewOff(data.crew).map(function (c) { return [c.name, c.position, c.rig]; });
    if (panel === "mr") return data.mr.map(function (m) { return [m.date, m.rig, m.item, m.text]; });
    return [];
  }

  function panelHead(panel, t) {
    var p = panel.split(":");
    if (p[0] === "eqbm" || p[0] === "eqsheets") {
      var headings = [t("f.title"), t("f.rev"), t("f.updated")];
      return p[0] === "eqbm" && !MANUAL_KIND[p[2]] ? [t("tree.eqbm")].concat(headings) : headings;
    }
    if (p[0] === "eqparts") return [t("f.part"), t("f.qty")];
    if (p[0] === "eqsched") return [t("f.task"), t("f.interval"), t("f.last"), t("f.next")];
    if (p[0] === "rig-onboard" || p[0] === "rig-offrig") return [t("f.name"), t("f.position")];
    if (p[0] === "rig-mr") return [t("f.date"), t("f.item"), t("f.text")];
    if (p[0] === "eqgrp" || p[0] === "eqitem")
      return [t("f.name"), t("f.manufacturer"), t("f.model"), t("f.serial"), t("f.asset"), t("f.rhours"), t("tree.status")];
    if (panel === "offrig") return [t("f.name"), t("f.position"), t("f.home")];
    if (panel === "mr") return [t("f.date"), t("f.rig"), t("f.item"), t("f.text")];
    return [];
  }

  function countFor(data, panel) {
    if (panel === "root" || panel === "fleet") return data.rigs.length;
    if (panel === "equipment") return data.equipment.length;
    if (panel === "crew") return data.crew.length;
    if (panel === "onboard") return crewOn(data.crew).length;
    if (panel === "offrig") return crewOff(data.crew).length;
    if (panel === "mr") return data.mr.length;
    if (panel === "location") return groupBy(data.rigs, "location").length;
    if (panel === "status") return groupBy(data.rigs, "status").length;
    if (panel === "type") return groupBy(data.rigs, "type").length;
    var p = panel.split(":");
    if ((p[0] === "rig" || p[0] === "rig-equipment") && data.rigs[+p[1]]) {
      var rigId = data.rigs[+p[1]].id;
      var scoped = new Set((data.equipGroups || []).filter(function (g) { return g.rig === rigId; }).map(function (g) { return g.id; }));
      return data.equipment.filter(function (e) { return e.rig === rigId; }).length +
        (data.equipItems || []).filter(function (x) { return scoped.has(x.grp); }).length;
    }
    if (p[0] === "eqgrp" && data.equipGroups && data.equipGroups[+p[1]]) {
      var gid = data.equipGroups[+p[1]].id;
      return (data.equipItems || []).filter(function (x) { return x.grp === gid; }).length;
    }
    if (p[0] === "rig-crew" && data.rigs[+p[1]]) {
      return data.crew.filter(function (c) { return c.rig === data.rigs[+p[1]].id; }).length;
    }
    if ((p[0] === "rig-onboard" || p[0] === "rig-offrig") && data.rigs[+p[1]]) {
      var want = p[0] === "rig-onboard" ? "On board" : "Off rig";
      return data.crew.filter(function (c) { return c.rig === data.rigs[+p[1]].id && c.status === want; }).length;
    }
    if (p[0] === "rig-mr" && data.rigs[+p[1]]) {
      return data.mr.filter(function (m) { return m.rig === data.rigs[+p[1]].id; }).length;
    }
    if ((p[0] === "rig-location" || p[0] === "rig-status" || p[0] === "rig-type") && data.rigs[+p[1]]) {
      // No badge while the field is still unfilled (empty templates rule).
      var rv = p[0] === "rig-location" ? data.rigs[+p[1]].location : p[0] === "rig-status" ? data.rigs[+p[1]].status : data.rigs[+p[1]].type;
      return rv == null ? 0 : 1;
    }
    var eq = equipmentFor(data, panel);
    if (eq) {
      var id = eq.id;
      var man = data.manuals.filter(function (m) { return m.eq === id; });
      var sheets = data.sheets.filter(function (s) { return s.eq === id; });
      var sched = data.sched.filter(function (s) { return s.eq === id; });
      var parts = data.parts.filter(function (x) { return x.eq === id; });
      if (p[0] === "eq") return man.length + parts.length + sheets.length + sched.length;
      if (p[0] === "eqbm") {
        if (MANUAL_KIND[p[2]]) return man.filter(function (m) { return m.kind === MANUAL_KIND[p[2]]; }).length;
        return man.length;
      }
      if (p[0] === "eqparts") return parts.length;
      if (p[0] === "eqpms") return sheets.length + sched.length;
      if (p[0] === "eqsheets") return sheets.length;
      if (p[0] === "eqsched") return sched.length;
    }
    return 0;
  }

  function pmDueStatus(schedule, today, hours) {
    if (schedule.lifecycle === "completed" || schedule.lifecycle === "deferred") return schedule.lifecycle;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return "unverified";
    var states=[];
    if(schedule.due_date){
      var days=(Date.parse(schedule.due_date)-Date.parse(today))/86400000;
      states.push(days<0?3:days===0?2:schedule.due_soon_days!=null&&days<=schedule.due_soon_days?1:0);
    }
    if(schedule.due_hours!=null){
      var diff=hours==null?null:Number(schedule.due_hours)-hours;
      states.push(diff===null||!Number.isFinite(diff)?null:diff<0?3:diff===0?2:schedule.due_soon_hours!=null&&diff<=schedule.due_soon_hours?1:0);
    }
    var known=states.filter(function(x){return x!==null;});
    if(!known.length)return "unverified";
    if(schedule.trigger_mode==="all"&&known.length!==states.length)return "unverified";
    var idx=schedule.trigger_mode==="all"?Math.min.apply(null,known):Math.max.apply(null,known);
    if(idx<2&&known.length!==states.length)return "unverified";
    return ["scheduled","soon","due","overdue"][idx];
  }

  return { pmDueStatus: pmDueStatus, treeFor: treeFor, equipmentFor: equipmentFor, leaves: leaves, groupBy: groupBy, panelRecords: panelRecords, crewOn: crewOn, crewOff: crewOff, panelRows: panelRows, panelHead: panelHead, countFor: countFor, MANUAL_KIND: MANUAL_KIND, layout: layout, DG: DG, DG_COMPACT: DG_COMPACT };
});
