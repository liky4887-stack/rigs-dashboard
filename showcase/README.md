# Rig showcase (showcase/)

The high-end rig website: brand login, a screen with all twelve rigs, then a
per-rig page where the rig assembles bottom to top as you scroll and every
part opens its record when touched. Arabic-first (proper Arabic, full Arabic
or full English), in the Faiad Bergin Oil Services brand and the H&E dark
glass look.

## Run

```
npm install
npm run dev        # local dev
npm run build      # type check + production build to dist/
npm run preview    # serve the build
node --test tests/showcase-data.test.mjs   # choreography data guards
```

## State: skeleton with demo data

This is the skeleton the owner's 2026-12-16 voice direction asked for. Three
things are deliberately placeholder, each marked where it lives:

1. **Login** — the password-only gate accepts the demo code `2468`
   (`src/screens/Login.tsx`), standing in until sign-in is wired to the
   system's real accounts. Nothing behind the gate touches live data.
2. **Records** — every part of every rig shows demo manuals/spares/PM
   content (`src/data/records.ts`), badged "بيانات تجريبية" in the UI. The
   seam is `getPartRecord(rigId, partId)`: wire it to the system's Supabase
   records and the badges come off; nothing else changes.
3. **The assembly film** — the 8-second locked-camera A-to-Z build video is
   generated separately. Until it lands, a procedural SVG rig assembles with
   the same choreography (`src/components/RigSilhouette.tsx`). To drop the
   film in: put it at `public/media/rig-assembly.mp4` and set
   `ASSEMBLY_VIDEO_URL` in `src/data/media.ts` — the stage scrubs it with
   scroll (monotone-cubic time map over TRAVEL, frame-quantised seeks, the
   iOS decoder wake), and the hotspots re-measure against its final frame
   (`src/data/parts.ts`).

## Where the patterns come from

Built from the owner's two reference components, not generic substitutes:

- The scroll stage (`src/components/ScrollStage.tsx`) follows the scroll
  hero's machinery: scroll position is the playhead, progress smoothed in a
  rAF loop (an eighth of the gap per sixtieth of a second, whatever the
  refresh rate), progress mapped to film time through a Fritsch-Carlson
  monotone cubic so the build slows into each hold, seeks asked only for a
  changed frame, styles written only when they change, and the video decoder
  woken with a muted play/pause so phones actually load it.
- The particle field (`src/components/ParticleField.tsx`) follows the
  particle component's split: the CPU holds the form (every grain on a
  spring to its home), the pointer pushes grains aside, and the field
  assembles on arrival — the same arrival the rig makes on the rig page.

## Structure

- `src/screens/Login.tsx` — brand login (password only, H&E pattern).
- `src/screens/RigPicker.tsx` — all 12 rigs as glass cards.
- `src/screens/RigPage.tsx` — scroll stage + every part's record cards.
- `src/components/ScrollStage.tsx` — pinned scroll stage: assembly,
  caption beats, hotspots, film drop-in.
- `src/components/HotspotPanel.tsx` — the record sheet (manuals, spares, PM).
- `src/data/parts.ts` — the 16 land-rig parts, assembly windows, hotspot
  points, film time map. Land rig only: no riser/heave-compensation
  equipment, per the owner's correction of the offshore diagram.
- `src/i18n.ts` — Arabic/English strings and direction.
- `src/assets/` — the official brand mark (light knock-out for the dark
  theme; original kept in the conversation, re-derive if needed).

Routing is hash-based (`#/`, `#/rigs`, `#/rig/RD-n`) so the static build
works from any path with no server rewrites.
