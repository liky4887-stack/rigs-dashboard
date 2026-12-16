# Rig showcase

An Arabic-first, bilingual preview for Faiad Bergin Oil Services. The landing page opens on the generated portrait assembly film, with a direct link to the password-only demo login. The picker lists RD-1 through RD-12. Each rig opens the same film and its own demo records view.

## Run and verify

```sh
npm ci
npm run dev
npm run build
node --test tests/showcase-data.test.mjs
```

The demo password is `2468`. This is not production authentication. No data is read from Supabase or ERPNext and the landing has no records controls. All maintenance and inventory rows are samples, not operating instructions. Do not connect live records until authentication, row permissions and rig/part mapping are in place.

## Private media setup

The public branch does not include the clip, audio, stills, or walkthrough. Without the local files the app shows a static unavailable message and still allows entry to demo records. For an approved local preview, run `bash scripts/prepare-film.sh /path/to/source.mp4` (FFmpeg required), then rebuild or restart the dev server. The produced `public/media/` files are ignored by Git. Do not deploy or upload a local build containing this media unless publication is authorized.

## Film, scroll and sound

- Both landing and rig pages use the browser's natural scroll. The shared stage dampens the playhead, seeks to frame centers, and stops scheduling animation frames when idle. The portrait picture is contained, not stretched. Reduced motion shows a still and skips the long scroll stage.
- The supplied 720 × 1280, 30 fps clip runs for 7.70 seconds. `public/media/rig-assembly.mp4` is an encode with more frequent keyframes for quicker seeks. The soundtrack is the supplied stereo AAC stream, copied into `rig-assembly-audio.m4a`; there is no extra background track.
- Visitors enable sound explicitly. When moving through the film, short audio windows are read at the corresponding displayed time (in reverse during reverse scrubs). The windows fade and are quiet at rest. Large scroll jumps will skip some audio; the soundtrack is not intended to play like a normal continuous video while scrubbing.
- `src/data/film.ts` maps settled beats to the corresponding visual area. The clip changes framing during assembly, so intermediate accents have separate time-specific points. Landing accents never open records. On a rig page, a button for an identifiable part opens its demo record. The final frame has nine mapped markers; the equipment directory retains all 16 entries, including parts that cannot be reliably distinguished in the generated footage. This film is illustrative and is not a site survey.

Preview only: this app is built separately with Vite. Nothing here replaces the live dashboard or changes deployment configuration.
