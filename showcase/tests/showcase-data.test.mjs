import { test } from "node:test";
import assert from "node:assert/strict";
import { PARTS } from "../src/data/parts.ts";
import { getPartRecord } from "../src/data/records.ts";
import { anchorAt, beatAt, BEATS, FILM_END, FILM_HEIGHT, FILM_MARKERS, FILM_WIDTH, FINAL_HOLD, secondsAt } from "../src/data/film.ts";
import { RIGS } from "../src/data/rigs.ts";

test("film markers identify unique directory entries within the portrait frame", () => {
  assert.equal(PARTS.length, 16);
  assert.equal(new Set(FILM_MARKERS.map(m => m.id)).size, FILM_MARKERS.length);
  for (const marker of FILM_MARKERS) {
    assert.ok(PARTS.some(part => part.id === marker.id));
    assert.ok(marker.x >= 0 && marker.x <= FILM_WIDTH);
    assert.ok(marker.y >= 0 && marker.y <= FILM_HEIGHT);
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

test("the film maps smoothly into a final hold and beat selection works in reverse", () => {
  assert.equal(secondsAt(0), 0);
  assert.equal(secondsAt(FINAL_HOLD), FILM_END);
  assert.equal(secondsAt(1), FILM_END);
  for (let i = 1; i <= 1000; i++) assert.ok(secondsAt(i / 1000) >= secondsAt((i - 1) / 1000));
  let nextStart = FILM_END;
  for (let i = BEATS.length - 1; i >= 0; i--) {
    const t = (BEATS[i].at + nextStart) / 2;
    assert.equal(beatAt(t), i);
    const [x, y] = anchorAt(i, t);
    assert.ok(x >= 0 && x <= FILM_WIDTH && y >= 0 && y <= FILM_HEIGHT);
    nextStart = BEATS[i].at;
  }
  assert.equal(beatAt(0), -1);
});

test("the fleet is the 12 rigs", () => {
  assert.equal(RIGS.length, 12);
  assert.equal(RIGS[0].id, "RD-1");
  assert.equal(RIGS[11].id, "RD-12");
});
