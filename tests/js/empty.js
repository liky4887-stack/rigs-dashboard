/* Empty templates only (owner's 2026-12-10 15:56 voice: "خلي القوالب بس"). Twelve rig
   shells with every content field unset; a signed-in authorized person fills them and
   the records persist in Supabase (see supabase/schema.sql and public/js/db.js). The
   same shell shape is seeded by the SQL file, so the site looks identical before and
   after the connection is configured. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.EmptyData = factory();
})(typeof self !== "undefined" ? self : this, function () {
  var rigs = [];
  for (var i = 1; i <= 12; i++) {
    rigs.push({ id: "RD-" + i, type: null, status: null, location: null });
  }
  return { rigs: rigs, crew: [], equipment: [], manuals: [], parts: [], sheets: [], sched: [], mr: [], equipGroups: [], equipItems: [] };
});
