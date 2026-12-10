/* Test fixture dataset (12 rigs + sample rows). NOT shipped: the site publishes empty
   templates only (owner's 2026-12-10 15:56 voice); this file feeds the model tests.
   Equipment subtree: the Equipment
   branch lists each individual equipment; each equipment shows its books/manuals,
   its spare parts in stock, and its preventative maintenance system, which splits
   into preventative maintenance sheets and the preventative maintenance schedule. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FixtureData = factory();
})(typeof self !== "undefined" ? self : this, function () {
  var TYPES = ["Land", "Jack-up", "Drillship", "Other"];
  var STATUSES = ["Operating", "Standby", "Maintenance", "Moving"];
  var LOCS = ["North Field", "South Field", "Offshore Block 3", "West Desert"];

  var rigs = [];
  for (var i = 1; i <= 12; i++) {
    rigs.push({
      id: "RD-" + i,
      type: TYPES[i % 4],
      status: STATUSES[i % 4],
      location: LOCS[i % 4]
    });
  }

  var NAMES = [
    ["أحمد المبروك", "مشغل حفار"], ["محمد الفيتوري", "مساعد مشغل"], ["علي القمودي", "مهندس حفر"],
    ["سالم بوزيد", "رئيس طاقم"], ["يوسف العريبي", "فني معدات"], ["خالد الشريف", "مشغل حفار"],
    ["طارق الزنتاني", "مساعد مشغل"], ["نوري الدرسي", "فني كهرباء"], ["حسن الغرياني", "مهندس حفر"],
    ["عمر السنوسي", "فني معدات"], ["إبراهيم الكيلاني", "مشغل حفار"], ["مصطفى الوافي", "مساعد مشغل"]
  ];
  // The rig link is the home rig, always set; the on board / off rig split comes from status.
  var crew = [];
  NAMES.forEach(function (n, i) {
    crew.push({
      name: n[0],
      position: n[1],
      rig: "RD-" + ((i % 12) + 1),
      status: i % 3 === 2 ? "Off rig" : "On board"
    });
  });

  // The individual equipment items (names re-used from the earlier PMS/MR demo records).
  var EQUIP = ["مضخة الطين 1", "الونش الرئيسي", "الدافعة", "مولد الكهرباء"];
  var equipment = EQUIP.map(function (name, i) { return { id: "EQ-" + (i + 1), name: name }; });

  // Books/manuals per equipment, one of each sticky-note kind (Service, Parts, Operation)
  // plus a repair guide, so "books/manuals" is real per item.
  var KIND_DOC = {
    Service: ["دليل صيانة ", "دليل إصلاح "],
    Parts: ["كتالوج قطع "],
    Operation: ["دليل تشغيل "]
  };
  var manuals = [];
  equipment.forEach(function (e, i) {
    Object.keys(KIND_DOC).forEach(function (kind, k) {
      KIND_DOC[kind].forEach(function (prefix, d) {
        manuals.push({
          eq: e.id,
          kind: kind,
          title: prefix + e.name,
          rev: "R" + ((i + k + d) % 5 + 1),
          updated: "2026-" + (10 + ((i + k) % 3)) + "-" + String(((i + k * 7 + d * 3) % 27) + 1).padStart(2, "0")
        });
      });
    });
  });

  // Spare parts in stock per equipment.
  var PARTS = [["فلتر هيدروليكي", 6], ["حلقة إحكام", 24], ["سير ناقل", 2], ["مستشعر ضغط", 3]];
  var parts = [];
  equipment.forEach(function (e, i) {
    for (var k = 0; k < 2 + (i % 2); k++) {
      var p = PARTS[(i + k) % 4];
      parts.push({ eq: e.id, part: p[0], qty: p[1] + ((i + k) % 3) });
    }
  });

  // Preventative maintenance sheets per equipment (the filled forms).
  var sheets = [];
  equipment.forEach(function (e, i) {
    ["نموذج فحص ", "نموذج صيانة "].forEach(function (prefix, d) {
      sheets.push({
        eq: e.id,
        title: prefix + e.name,
        rev: "R" + ((i + d) % 5 + 1),
        updated: "2026-1" + ((i + d) % 3) + "-" + String(((i * 5 + d * 11) % 27) + 1).padStart(2, "0")
      });
    });
  });

  // Preventative maintenance schedule per equipment (what is due and when).
  var TASKS = ["فحص عام", "تشحيم وتزييت"];
  var sched = [];
  equipment.forEach(function (e, i) {
    TASKS.forEach(function (task, d) {
      sched.push({
        eq: e.id,
        task: task,
        interval: ((i + d) % 3 + 2) * 250,
        last: "2026-11-1" + ((i + d) % 9),
        next: "2026-12-2" + ((i + d) % 9)
      });
    });
  });

  var MR_TEXT = ["إصلاح مضخة الطين 2", "استبدال سير الونش", "فحص الدافعة بعد تسرب", "تغيير محرك المولد الاحتياطي"];
  var mr = [];
  rigs.forEach(function (r, i) {
    mr.push({ date: "2026-12-0" + ((i % 9) + 1), rig: r.id, item: EQUIP[(i + 1) % 4], text: MR_TEXT[i % 4] });
  });

  // Flexible equipment categories: RD-1 carries a محركات category with two items
  // (one fully filled, one staged) plus an empty مضخات category. Other rigs have
  // none, so their empty-shape tests stay valid.
  var equipGroups = [
    { id: "g1", rig: "RD-1", name: "محركات" },
    { id: "g2", rig: "RD-1", name: "مضخات" }
  ];
  var equipItems = [
    { id: "x1", grp: "g1", name: "Rig Generator 1", manufacturer: "Example Works", model: "M-100",
      serial: "SN-1001", asset_no: "A-01", hours: 1200, status: "Operating" },
    { id: "x2", grp: "g1", name: "Rig Generator 2", manufacturer: null, model: null,
      serial: null, asset_no: null, hours: null, status: null }
  ];

  return { rigs: rigs, crew: crew, equipment: equipment, manuals: manuals, parts: parts, sheets: sheets, sched: sched, mr: mr, equipGroups: equipGroups, equipItems: equipItems };
});
