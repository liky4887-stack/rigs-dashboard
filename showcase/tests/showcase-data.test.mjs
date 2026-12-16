/*
 * Guards on the showcase's choreography data: every part has a valid,
 * ordered assembly window, a hotspot inside the content frame, a record
 * with the system's three sections, and the film's TRAVEL map is monotone
 * (the cubic can never run the build backwards). Run with Node's type
 * stripping: node --test tests/showcase-data.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PARTS, TRAVEL, FILM_SECONDS } from "../src/data/parts.ts";
import { getPartRecord } from "../src/data/records.ts";
import { RIGS } from "../src/data/rigs.ts";

test("parts assemble in a strict bottom-to-top order", () => {
  assert.equal(PARTS.length, 16);
  let last = -1;
  for (const part of PARTS) {
    const [start, lock] = part.window;
    assert.ok(start >= 0 && start < lock && lock <= 1, `${part.id}: window inside [0,1]`);
    assert.ok(lock > last, `${part.id}: locks after the previous part`);
    last = lock;
  }
});

test("hotspots sit inside the 1200x900 drawing frame", () => {
  for (const part of PARTS) {
    assert.ok(part.hotspot.x >= 0 && part.hotspot.x <= 1200, `${part.id}: x in frame`);
    assert.ok(part.hotspot.y >= 0 && part.hotspot.y <= 900, `${part.id}: y in frame`);
  }
});

test("every part has a record with manuals, spares and PM", () => {
  for (const rig of RIGS) {
    for (const part of PARTS) {
      const rec = getPartRecord(rig.id, part.id);
      assert.ok(rec, `${rig.id}/${part.id}: record exists`);
      assert.ok(rec.summaryAr.length > 0 && rec.summaryEn.length > 0);
      assert.equal(rec.manuals.length, 3);
      assert.ok(rec.spares.length > 0);
      assert.ok(rec.pm.length > 0);
    }
  }
});

test("the film time map is monotone and spans the 8-second film", () => {
  assert.deepEqual(TRAVEL[0], [0, 0]);
  assert.deepEqual(TRAVEL[TRAVEL.length - 1], [1, FILM_SECONDS]);
  for (let i = 1; i < TRAVEL.length; i += 1) {
    assert.ok(TRAVEL[i][0] > TRAVEL[i - 1][0], "progress increases");
    assert.ok(TRAVEL[i][1] >= TRAVEL[i - 1][1], "film time never runs backwards");
  }
});

test("the fleet is the 12 rigs", () => {
  assert.equal(RIGS.length, 12);
  assert.equal(RIGS[0].id, "RD-1");
  assert.equal(RIGS[11].id, "RD-12");
});
