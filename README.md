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
- Data: the site publishes EMPTY TEMPLATES only (owner's 2026-12-10 15:56 voice):
  `public/js/empty.js` builds 12 rig shells with every field unset. With a Supabase
  connection (below), a signed-in authorized person fills and edits the records and
  they persist; every save also writes a change-log row with an optional reason.

## Supabase connection (manual data entry)

1. Pick or create the Supabase project for the Rig Platform in the owner's own
   Supabase dashboard (NOT the H&E project; separate systems).
2. Run `supabase/schema.sql` once in that project's SQL Editor (safe to re-run).
   It creates the tables (all content columns nullable, so records fill in stages),
   seeds the 12 empty rig shells, sets row-level security (reads need an approved
   role; writes need the editor role; deletes are impossible for app roles), and
   adds a change log with an audit trigger. Follow its header to create the
   responsible person's login and add them to `rig_editors`.
3. Paste the project's URL and anon key into `public/js/config.js`. Empty values
   keep the site in read-only template mode. supabase-js is vendored in
   `public/js/vendor/` and only downloaded by the browser when a config exists.

Access model: anonymous visitors and signed-in accounts with no approved role read
nothing; `rig_viewers` is a separately granted read-only role; `rig_editors` add and
edit. There is no delete for app roles (grant-level revoke + no delete policy);
project administrators bypass RLS by Postgres design, which is the owner's own
admin access, not an app path.

Editing-team sign-in: `worker.html` is a password-only sign-in page for the shared
editing account (no email field, no signup; the account address lives in
`config.js` as `workerEmail` and is never rendered). A successful sign-in continues
to `index.html`, where the `rig_editors` membership check turns on edit controls.
Owner sign-in on `index.html` is unchanged.

## Run

```
python3 -m http.server 8000
# open http://127.0.0.1:8000/index.html
```

## Test

```
node --test tests/js/model.test.js tests/js/db.test.js
python -m unittest discover -s tests -t .
npm install --no-save @electric-sql/pglite && node tests/sql/verify-schema.mjs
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
