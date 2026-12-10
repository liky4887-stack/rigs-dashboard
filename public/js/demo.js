/* Demo dataset, 12 rigs. Stands in for the backend (the sketch's "easy backend"):
   one plain object the app reads; a real API can replace it without touching the UI. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DemoData = factory();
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

  var BOOKS = ["دليل تشغيل الحفار", "دليل صيانة الدافعة", "إجراءات السلامة"];
  var books = [];
  rigs.forEach(function (r, i) {
    books.push({ rig: r.id, title: BOOKS[i % 3], rev: "R" + ((i % 5) + 1), updated: "2026-" + (10 + (i % 3)) + "-" + String((i % 27) + 1).padStart(2, "0") });
  });

  var PARTS = [["فلتر هيدروليكي", 6], ["حلقة إحكام", 24], ["سير ناقل", 2], ["مستشعر ضغط", 3]];
  var parts = [];
  rigs.forEach(function (r, i) {
    var p = PARTS[i % 4];
    parts.push({ rig: r.id, part: p[0], qty: p[1] + (i % 3) });
  });

  var RULES = ["مضخة الطين 1", "الونش الرئيسي", "الدافعة", "مولد الكهرباء"];
  var pms = [];
  rigs.forEach(function (r, i) {
    pms.push({
      rig: r.id,
      rule: RULES[i % 4],
      interval: ((i % 3) + 2) * 250,
      last: "2026-11-1" + (i % 9),
      next: "2026-12-2" + (i % 9)
    });
  });

  // The sticky-note sketch: equipment > Manuals > Service, Parts, Operation. One of each per rig.
  var MANUALS = {
    Service: ["دليل صيانة الحفار", "دليل صيانة الدافعة", "دليل صيانة الونش"],
    Parts: ["كتالوج قطع الغيار", "قائمة القطع الاستهلاكية"],
    Operation: ["دليل تشغيل الحفار", "إجراءات التشغيل القياسية"]
  };
  var manuals = [];
  rigs.forEach(function (r, i) {
    Object.keys(MANUALS).forEach(function (kind, k) {
      var titles = MANUALS[kind];
      manuals.push({
        rig: r.id,
        kind: kind,
        title: titles[i % titles.length],
        rev: "R" + ((i + k) % 5 + 1),
        updated: "2026-" + (10 + ((i + k) % 3)) + "-" + String(((i + k * 7) % 27) + 1).padStart(2, "0")
      });
    });
  });

  var MR_TEXT = ["إصلاح مضخة الطين 2", "استبدال سير الونش", "فحص الدافعة بعد تسرب", "تغيير محرك المولد الاحتياطي"];
  var mr = [];
  rigs.forEach(function (r, i) {
    mr.push({ date: "2026-12-0" + ((i % 9) + 1), rig: r.id, item: RULES[(i + 1) % 4], text: MR_TEXT[i % 4] });
  });

  return { rigs: rigs, crew: crew, books: books, parts: parts, pms: pms, manuals: manuals, mr: mr };
});
