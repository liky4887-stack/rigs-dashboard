# Rigs dashboard

Standalone rigs dashboard, built from the owner's hand sketch (photo dated 2026-12-03)
and the revised equipment hierarchy: Rigs, then Equipment listing each individual
equipment; each equipment shows its books and manuals (Service, Parts, Operation),
its spare parts in stock, and its preventative maintenance system, which splits into
preventative maintenance sheets and the preventative maintenance schedule. Then crew
(on board, off rig), Location, Status, Type, and MR History. A separate system from
the rig-platform repo by the owner's decision (voice note 2026-12-09): same idea,
its own repo, nothing shared between the two.

- Static build: `index.html` + `public/` (no bundler, no framework, free tools only).
- Arabic-first RTL, English switch in the top bar.
- Look: the H&E dark glass theme (values re-created from the live H&E stylesheet),
  Readex Pro (OFL) self-hosted in `public/fonts/`. H&E's own font is commercial, so it is not used.
- Data: `public/js/demo.js` is the "easy backend" stand-in, one plain object. A real API
  can replace it without touching the UI.

## Run

```
python3 -m http.server 8000
# open http://127.0.0.1:8000/index.html
```

## Test

```
node --test tests/js/model.test.js
python -m unittest discover -s tests -t .
```

CI (`ci.yml`) runs both suites, then serves the build and screenshots every tree panel in
Arabic and English (artifact `screenshots`). A claim is UNVERIFIED until the Actions run
page of the same SHA shows it.

The root of the diagram holds the 12 rigs directly (his 2026-12-10 15:30 voice:
no fleet-level split). Each rig opens its own complete record: equipment,
crew on board / off rig, location, status, type and maintenance history from
that rig's own demo records. The rig's equipment keeps the original branching
shape (books/manuals, spare parts, preventative maintenance) as clearly marked
empty categories until verified rig-specific records exist; the shared sample
equipment is never copied into a rig, and empty categories show no count badges.

Script and stylesheet URLs in `index.html` include the first 12 hex characters of each file's
SHA-256 (`sha256sum public/js/*.js`). Refresh the affected URL when a script or the stylesheet
changes so cached assets from different releases cannot mix. The Python suite
checks every script URL against its contents.
