// Runs supabase/schema.sql in real Postgres (pglite) and proves the access model:
// anon denied, no-role account reads nothing, rig_viewers read-only, editor saves
// atomically through save_record with a server-derived actor, audit failure rolls
// the record back, deletes impossible, and re-running the file changes nothing.
// The auth schema is stubbed to mirror Supabase's JWT functions.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";

const db = new PGlite();
const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " - " + detail : ""}`);
  if (!ok) process.exitCode = 1;
};

await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  insert into auth.users values
    ('11111111-1111-1111-1111-111111111111', 'editor@example.com'),
    ('22222222-2222-2222-2222-222222222222', 'viewer@example.com'),
    ('33333333-3333-3333-3333-333333333333', 'reader@example.com');
  create or replace function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true), '')::jsonb
  $$;
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
`);

const schema = readFileSync(process.cwd() + "/supabase/schema.sql", "utf8");
if (process.env.RIG_BASE_SCHEMA) {
  await db.exec(readFileSync(process.env.RIG_BASE_SCHEMA, "utf8"));
  await db.exec(readFileSync("supabase/migrations/20261210-equipment-categories.sql", "utf8"));
  check("add-on upgrades the previous production schema", true);
}
try {
  await db.exec(schema);
  check("schema.sql runs clean end to end", true);
} catch (e) {
  check("schema.sql runs clean end to end", false, e.message);
  console.log(results.join("\n"));
  process.exit(1);
}
try {
  await db.exec(schema);
  check("schema.sql is idempotent (second run clean)", true);
} catch (e) {
  check("schema.sql is idempotent (second run clean)", false, e.message);
}

const asRole = async (role, claims) => {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims ? JSON.stringify(claims) : ""]);
  await db.query(`set role ${role}`);
};
const reset = () => db.query(`reset role`);
const EDITOR = { sub: "11111111-1111-1111-1111-111111111111", email: "editor@example.com", role: "authenticated" };
const VIEWER = { sub: "22222222-2222-2222-2222-222222222222", email: "viewer@example.com", role: "authenticated" };
const READER = { sub: "33333333-3333-3333-3333-333333333333", email: "reader@example.com", role: "authenticated" };

let r = await db.query(`select count(*)::int n from public.rigs`);
check("12 empty rig shells seeded", r.rows[0].n === 12, "got " + r.rows[0].n);
r = await db.query(`select count(*)::int n from public.rigs where type is null and status is null and location is null`);
check("shells are empty (nullable, fill in stages)", r.rows[0].n === 12);

// Owner adds the first editor and one read-only viewer (the step-B SQL).
await db.query(`insert into public.rig_editors (user_id, email)
                select id, email from auth.users where email = 'editor@example.com' on conflict (user_id) do nothing`);
await db.query(`insert into public.rig_viewers (user_id, email)
                select id, email from auth.users where email = 'reader@example.com' on conflict (user_id) do nothing`);

// 1. Anonymous visitor: no read, no write, no RPC.
await asRole("anon", null);
r = await db.query(`select count(*)::int n from public.rigs`);
check("anon reads nothing (RLS, no policy)", r.rows[0].n === 0, "saw " + r.rows[0].n);
try {
  await db.query(`select public.save_record('crew', '{"rig":"RD-1","name":"x"}')`);
  check("anon save_record denied", false, "call went through");
} catch (e) {
  check("anon save_record denied", /permission denied|not a rig editor/i.test(e.message), e.message.split("\n")[0]);
}
await reset();

// 2. Signed-in account with NO approved role: reads nothing even where populated.
await db.query(`insert into public.crew (rig, name, position, status) values ('RD-3', 'Populated Person', 'Driller', 'On board')`);
await db.query(`update public.rigs set location = 'North Field' where id = 'RD-3'`);
await asRole("authenticated", VIEWER);
r = await db.query(`select count(*)::int n from public.rigs`);
check("no-role account reads 0 rigs (RLS)", r.rows[0].n === 0, "saw " + r.rows[0].n);
r = await db.query(`select count(*)::int n from public.crew`);
check("no-role account reads 0 crew rows (RLS)", r.rows[0].n === 0, "saw " + r.rows[0].n);
try {
  await db.query(`select public.save_record('crew', '{"rig":"RD-1","name":"x"}')`);
  check("no-role save_record denied", false, "call went through");
} catch (e) {
  check("no-role save_record denied", /not a rig editor/i.test(e.message), e.message.split("\n")[0]);
}
try {
  await db.query(`insert into public.crew (rig, name) values ('RD-1', 'x')`);
  check("no-role direct insert denied", false, "insert went through");
} catch (e) {
  check("no-role direct insert denied", /row-level security|permission denied/i.test(e.message), e.message.split("\n")[0]);
}
r = await db.query(`update public.rigs set location = 'X' where id = 'RD-1'`);
check("no-role update affects 0 rows (RLS)", r.affectedRows === 0, "affected " + r.affectedRows);
await reset();

// 3. Editor: atomic save with typed reason, server-derived actor, exactly one
//    audit row per save.
await asRole("authenticated", EDITOR);
const before = (await db.query(`select count(*)::int n from public.change_log`)).rows[0].n;
r = await db.query(`select public.save_record('crew', '{"rig":"RD-1","name":"سالم بوزيد","position":"رئيس طاقم","status":"On board"}', null, 'first real crew entry') as rec`);
const savedId = (typeof r.rows[0].rec === 'string' ? JSON.parse(r.rows[0].rec) : r.rows[0].rec).id;
r = await db.query(`select count(*)::int n from public.crew where rig = 'RD-1'`);
check("editor save_record insert persisted", r.rows[0].n === 1);
r = await db.query(`select count(*)::int n from public.change_log`);
check("exactly one audit row per save (trigger skips RPC writes)", r.rows[0].n === before + 1, "delta " + (r.rows[0].n - before));
r = await db.query(`select actor, action, reason, record_id from public.change_log order by id desc limit 1`);
check("audit actor comes from the login token, not the client", r.rows[0].actor === "editor@example.com");
check("typed reason stored, record linked", r.rows[0].reason === "first real crew entry" && r.rows[0].record_id === savedId);
// Edit path through the same function.
await db.query(`select public.save_record('rigs', '{"type":"Land","status":"Operating","location":"North Field"}', 'RD-1', 'filled the basics')`);
r = await db.query(`select type, status, location from public.rigs where id = 'RD-1'`);
check("editor save_record update persisted", r.rows[0].type === "Land" && r.rows[0].status === "Operating");
// Staged fill: one field at a time, the rest stay null.
await db.query(`select public.save_record('rigs', '{"type":"Jack-up"}', 'RD-2', null)`);
r = await db.query(`select type, status from public.rigs where id = 'RD-2'`);
check("staged fill: one field set, others stay null", r.rows[0].type === "Jack-up" && r.rows[0].status === null);
// The client cannot author audit rows directly.
try {
  await db.query(`insert into public.change_log (actor, table_name, action) values ('forged@x.com', 'crew', 'insert')`);
  check("client-authored audit insert denied", false, "insert went through");
} catch (e) {
  check("client-authored audit insert denied", /row-level security|permission denied/i.test(e.message), e.message.split("\n")[0]);
}
// Unknown table is refused.
try {
  await db.query(`select public.save_record('auth.users', '{}')`);
  check("save_record refuses unknown tables", false, "call went through");
} catch (e) {
  check("save_record refuses unknown tables", /unknown table|permission denied|not a rig editor/i.test(e.message), e.message.split("\n")[0]);
}

// 4. Atomicity: if the audit row fails, the record save rolls back.
//    Test-only trigger simulates an audit failure for a marker reason.
await reset();
await db.exec(`
  create or replace function public.test_fail_audit() returns trigger language plpgsql as $$
  begin
    if NEW.reason = 'FAIL_AUDIT' then raise exception 'simulated audit failure'; end if;
    return NEW;
  end $$;
  create trigger test_fail_audit before insert on public.change_log for each row execute function public.test_fail_audit();
`);
await asRole("authenticated", EDITOR);
const crewBefore = (await db.query(`select count(*)::int n from public.crew where rig = 'RD-4'`)).rows[0].n;
try {
  await db.query(`select public.save_record('crew', '{"rig":"RD-4","name":"Should Not Exist"}', null, 'FAIL_AUDIT')`);
  check("audit failure raises", false, "call went through");
} catch (e) {
  check("audit failure raises", /simulated audit failure/i.test(e.message), e.message.split("\n")[0]);
}
r = await db.query(`select count(*)::int n from public.crew where rig = 'RD-4'`);
check("audit failure rolled the record save back", r.rows[0].n === crewBefore, "crew rows on RD-4: " + r.rows[0].n);
await reset();
await db.exec(`drop trigger test_fail_audit on public.change_log; drop function public.test_fail_audit();`);

// 5. Delete denied for every app role: grant level, then policy level.
await asRole("authenticated", EDITOR);
try {
  await db.query(`delete from public.crew`);
  check("editor delete denied (grant level)", false, "delete went through");
} catch (e) {
  check("editor delete denied (grant level)", /row-level security|permission denied/i.test(e.message), e.message.split("\n")[0]);
}
await reset();
await db.query(`grant delete on public.crew to authenticated`);
await asRole("authenticated", EDITOR);
try {
  const d = await db.query(`delete from public.crew`);
  check("editor delete affects 0 rows (policy level)", d.affectedRows === 0, "affected " + d.affectedRows);
} catch (e) {
  check("editor delete affects 0 rows (policy level)", /row-level security/i.test(e.message), e.message.split("\n")[0]);
}
await reset();

// 6. The separately granted read-only role.
await asRole("authenticated", READER);
r = await db.query(`select count(*)::int n from public.crew`);
check("rig_viewers role reads populated records", r.rows[0].n >= 2, "saw " + r.rows[0].n);
try {
  await db.query(`select public.save_record('crew', '{"rig":"RD-3","name":"y"}')`);
  check("rig_viewers role cannot save", false, "call went through");
} catch (e) {
  check("rig_viewers role cannot save", /not a rig editor/i.test(e.message), e.message.split("\n")[0]);
}
r = await db.query(`select count(*)::int n from public.change_log`);
check("rig_viewers role cannot read the change log", r.rows[0].n === 0, "saw " + r.rows[0].n);
await reset();

// Exercise the audited RPC in each section of each of the twelve rigs. All
// fixtures are isolated here; ordinary direct DELETE stays blocked.
const deleteMigration = readFileSync("supabase/migrations/20261211_delete_section_entries.sql", "utf8");
await db.exec(deleteMigration);
await db.exec(deleteMigration);
const add = async (section, payload, id=null) => (await db.query(
  `select public.save_record($1,$2,$3,'isolated-check') as row`, [section, JSON.stringify(payload), id])).rows[0].row;
const remove = (section, id, reason="isolated-check") => db.query(`select public.delete_record($1,$2,$3)`, [section, id, reason]);
const assertCode = async (label, fn, code) => {
  try { await fn(); check(label, false); } catch (e) { check(label, e.code === code, e.code); }
};
const unused = "99999999-9999-4999-9999-999999999999";
await asRole("anon", null);
await assertCode("anon cannot use delete RPC", () => remove("parts", unused), "42501");
await reset();
await asRole("authenticated", READER);
await assertCode("viewer cannot use delete RPC", () => remove("parts", unused), "42501");
await reset();
await asRole("authenticated", VIEWER);
await assertCode("authenticated account with no role cannot use delete RPC", () => remove("parts", unused), "42501");
await reset();
await asRole("authenticated", EDITOR);
for (const protectedTable of ["rigs", "rig_editors", "rig_viewers", "change_log", "auth.users"]) {
  await assertCode("editor cannot delete " + protectedTable, () => remove(protectedTable, unused), "22023");
}
const testRigs = (await db.query(`select id from public.rigs`)).rows;
for (const {id: rig} of testRigs) {
  const equipment = await add("equipment", {rig, name:"test equipment"});
  const categories = [
    ["manuals", {eq:equipment.id, kind:"Service", title:"service"}, "title"],
    ["manuals", {eq:equipment.id, kind:"Parts", title:"parts book"}, "title"],
    ["manuals", {eq:equipment.id, kind:"Operation", title:"operation"}, "title"],
    ["parts", {eq:equipment.id, part:"spare", qty:1}, "part"],
    ["sheets", {eq:equipment.id, title:"sheet"}, "title"],
    ["sched", {eq:equipment.id, task:"schedule", interval_hours:48}, "task"],
    ["crew", {rig, name:"crew", status:"On board"}, "name"],
    ["crew", {rig, name:"crew off", status:"Off rig"}, "name"],
    ["mr", {rig, item:"repair"}, "item"]
  ];
  for (const [table, payload, field] of categories) {
    const created = await add(table, payload);
    if (table === "manuals" && payload.kind === "Service") {
      await assertCode(rig + " no cascade", () => remove("equipment", equipment.id), "23503");
    }
    const updated = await add(table, {...payload, [field]:"updated fixture"}, created.id);
    const stored = (await db.query(`select * from public.${table} where id=$1`, [created.id])).rows[0];
    const correctParent = payload.eq ? stored.eq === equipment.id : stored.rig === rig;
    await remove(table, created.id);
    const audit = (await db.query(`select action, actor from public.change_log where record_id=$1`, [created.id])).rows;
    const remaining = (await db.query(`select count(*)::int n from public.${table} where id=$1`, [created.id])).rows[0].n;
    check(rig + " add/edit/delete " + table + (payload.kind ? " " + payload.kind : ""),
      updated.id === created.id && stored[field] === "updated fixture" && correctParent && !remaining &&
      ["insert","update","delete"].every(a => audit.some(x => x.action === a && x.actor === EDITOR.email)));
  }
  const renamed = await add("equipment", {rig, name:"updated equipment"}, equipment.id);
  await remove("equipment", equipment.id);
  check(rig + " add/edit/delete equipment", renamed.id === equipment.id && renamed.name === "updated equipment" &&
    (await db.query(`select count(*)::int n from public.equipment where id=$1`, [equipment.id])).rows[0].n === 0);
}
await reset();

// 7. Re-running the file over a populated, dedicated database changes nothing:
//    existing records keep their values and unrelated objects are untouched.
await db.exec(`create table public.unrelated_owner_table (id int primary key, note text);
               insert into public.unrelated_owner_table values (1, 'keep me');`);
const snapshot = async () => (await db.query(`
  select (select string_agg(id || '|' || coalesce(type,'-') || '|' || coalesce(status,'-') || '|' || coalesce(location,'-'), ',' order by id) from public.rigs) as rigs,
         (select string_agg(id::text || '|' || name, ',' order by id::text) from public.crew) as crew,
         (select count(*)::int from public.change_log) as logs`)).rows[0];
const snap1 = await snapshot();
try {
  await db.exec(schema);
  check("schema.sql third run clean over populated data", true);
} catch (e) {
  check("schema.sql third run clean over populated data", false, e.message);
}
const snap2 = await snapshot();
check("re-run did not modify existing records or the audit history", JSON.stringify(snap1) === JSON.stringify(snap2));
r = await db.query(`select note from public.unrelated_owner_table where id = 1`);
check("re-run did not touch unrelated objects", r.rows[0] && r.rows[0].note === "keep me");

// 8. Categories on both fresh and upgraded installs.
const migration = readFileSync("supabase/migrations/20261210-equipment-categories.sql", "utf8");
const equipCounts = async () => (await db.query(`select
  (select count(*)::int from public.equip_groups) groups,
  (select count(*)::int from public.equip_items) items`)).rows[0];
check("one empty Engines category per rig", JSON.stringify(await equipCounts()) === '{"groups":12,"items":0}');
await asRole("authenticated", EDITOR);
const g = (await db.query(`select public.save_record('equip_groups','{"rig":"RD-1","name":"Example category"}',null,'create category') saved`)).rows[0].saved;
const x = (await db.query(`select public.save_record('equip_items',jsonb_build_object('grp',$1::text,'name','Example item'),null,'stage item') saved`, [g.id])).rows[0].saved;
check("item starts with nullable details", x.grp === g.id && x.model === null && x.hours === null);
await db.query(`select public.save_record('equip_items','{"name":"Example item","hours":5.5}',$1,'set hours')`, [x.id]);
r = await db.query(`select actor, reason from public.change_log where table_name='equip_items' and record_id=$1 order by id`,[x.id]);
check("each category item save logs the actor and reason exactly once", r.rows.length === 2 && r.rows[1].actor === EDITOR.email && r.rows[1].reason === "set hours");
for (const privilege of ["INSERT", "UPDATE", "DELETE", "TRUNCATE"]) {
  r = await db.query(`select has_table_privilege('public.equip_items',$1) allowed`,[privilege]);
  check("editor cannot use direct item " + privilege, r.rows[0].allowed === false);
}
await reset();
await asRole("anon", null);
check("anon sees no populated categories or items", JSON.stringify(await equipCounts()) === '{"groups":0,"items":0}');
await reset();
await asRole("authenticated", VIEWER);
check("no-role login sees no populated categories or items", JSON.stringify(await equipCounts()) === '{"groups":0,"items":0}');
await reset();
await asRole("authenticated", READER);
check("approved viewer sees populated categories and items", JSON.stringify(await equipCounts()) === '{"groups":13,"items":1}');
try {
  await db.query(`select public.save_record('equip_groups','{"rig":"RD-2","name":"Denied"}')`);
  check("approved viewer cannot write categories", false);
} catch (e) { check("approved viewer cannot write categories", /not a rig editor/.test(e.message)); }
await reset();
await asRole("authenticated", EDITOR);
await db.query(`select public.save_record('equip_groups','{"name":"Renamed example"}',$1)`, [(await db.query(`select id from public.equip_groups where rig='RD-1' and default_engines`)).rows[0].id]);
await reset();
const beforeEquip = await db.query(`select id, name, hours from public.equip_items order by id`);
const beforeBase = await snapshot();
await db.exec(migration);
await db.exec(migration);
const afterEquip = await db.query(`select id, name, hours from public.equip_items order by id`);
check("migration re-run preserves existing rows and audit history, even after renaming default category", JSON.stringify(beforeEquip.rows) === JSON.stringify(afterEquip.rows) && JSON.stringify(beforeBase) === JSON.stringify(await snapshot()) && JSON.stringify(await equipCounts()) === '{"groups":13,"items":1}');

// Production data is never used. Check the additive archive migration on a populated fixture.
const archiveMigration = readFileSync("supabase/migrations/20261212160001_asset_archive.sql", "utf8");
await db.exec(archiveMigration);
await db.exec(archiveMigration);
check("existing equipment and existing references survive archive migration", JSON.stringify(beforeBase) === JSON.stringify(await snapshot()) && JSON.stringify(beforeEquip.rows) === JSON.stringify((await db.query(`select id,name,hours from public.equip_items order by id`)).rows));
const fixtureId = beforeEquip.rows[0].id;
async function refuseArchive(role, claims, reason, code) {
  await asRole(role, claims);
  let actual;
  try { await db.query(`select public.archive_equipment_item($1,$2)`, [fixtureId, reason]); } catch(e) { actual = e.code; }
  await reset();
  check(`archive denied for ${claims?.email ?? role} (${code})`, actual === code, actual);
}
await refuseArchive("anon", null, "fixture", "42501");
await refuseArchive("authenticated", READER, "fixture", "42501");
await refuseArchive("authenticated", EDITOR, " ", "22023");
await asRole("authenticated", EDITOR);
await db.query(`select public.archive_equipment_item($1,'fixture archive')`, [fixtureId]);
await db.query(`select public.archive_equipment_item($1,'fixture duplicate retry')`, [fixtureId]);
check("archived item is hidden from subsequent app reads", (await db.query(`select id from public.equip_items where id=$1`,[fixtureId])).rows.length === 0);
try { await db.query(`select public.save_record('equip_items','{"name":"After archive"}',$1)`,[fixtureId]); check("archived item is edit-locked", false); } catch(e) { check("archived item is edit-locked", e.code === "55000", e.code); }
await reset();
check("archive retains the original item", (await db.query(`select id from public.equip_items where id=$1 and archived_at is not null`,[fixtureId])).rows.length === 1);
const archiveLog = (await db.query(`select actor, reason from public.change_log where record_id=$1 and action='archive'`, [fixtureId])).rows;
check("archive records exactly one server-derived actor and reason", JSON.stringify(archiveLog) === JSON.stringify([{actor:EDITOR.email, reason:"fixture archive"}]));
await db.exec(archiveMigration);
check("archive migration rerun preserves archive and audit", (await db.query(`select id from public.equip_items where id=$1 and archived_at is not null`,[fixtureId])).rows.length === 1 && (await db.query(`select actor from public.change_log where record_id=$1 and action='archive'`,[fixtureId])).rows.length === 1);

const profilesMigration = readFileSync("supabase/migrations/20261212160002_equipment_profiles.sql", "utf8");
await db.exec(profilesMigration);
const groupForProfile = (await db.query(`select id from public.equip_groups where rig='RD-1' limit 1`)).rows[0].id;
await asRole("authenticated", EDITOR);
const profileItem = (await db.query(`select public.save_record('equip_items',$1) result`,[JSON.stringify({grp:groupForProfile,name:"Isolated profile test"})])).rows[0].result.id;
const profileEditorSave = (source,id,v,fields)=> db.query(`select * from public.save_asset_profile($1,$2,$3,$4,'profile fixture')`,[source,id,v,JSON.stringify(fields)]);
const profileFirst=(await profileEditorSave('equip_items',profileItem,0,{department:'Fixture Dept',notes:'Retain on partial edit'})).rows[0];
const profileSecond=(await profileEditorSave('equip_items',profileItem,1,{location:'Fixture Location',commissioned_on:'2026-01-02'})).rows[0];
check("profile persists by original item ID, carries optional fields and preserves partial update", profileFirst.id===profileSecond.id && profileSecond.item_id===profileItem && profileSecond.version===2 && profileSecond.department==='Fixture Dept' && profileSecond.notes==='Retain on partial edit' && profileSecond.location==='Fixture Location' && profileSecond.model===null);
async function rejectProfile(label,code,fn) {
  let actual;try { await fn(); } catch(e) { actual=e.code; }
  check(label,actual===code,actual);
}
await rejectProfile('stale profile edit denied', '40001', ()=>profileEditorSave('equip_items',profileItem,1,{notes:'Stale change'}));
await rejectProfile('duplicate item identity fields not writable in separate profile','22023',()=>profileEditorSave('equip_items',profileItem,2,{manufacturer:'Wrong surface'}));
await rejectProfile('unknown asset cannot own a profile','P0002',()=>profileEditorSave('equip_items','10000000-0000-0000-0000-000000000001',0,{notes:'Unknown'}));
await rejectProfile('archived asset cannot gain any profile','P0002',()=>profileEditorSave('equip_items',fixtureId,0,{notes:'Archived'}));
await rejectProfile('profile scope cannot be overwritten','22023',()=>profileEditorSave('equip_items',profileItem,2,{item_id:profileItem}));
await reset();
await asRole("authenticated", READER);
await rejectProfile('non-editor profile save denied','42501',()=>profileEditorSave('equip_items',profileItem,2,{notes:'Denied'}));
await reset();
const profileAudit = (await db.query(`select action from public.change_log where table_name='asset_profiles' and record_id=$1 order by id`,[profileFirst.id])).rows.map(({action})=>action);
check("profile records one audit row for each real change",JSON.stringify(profileAudit)===JSON.stringify(["insert","update"]));
await db.exec(profilesMigration);
check("reapplying profile migration preserves exact persisted profile",(await db.query(`select version from public.asset_profiles where id=$1`,[profileFirst.id])).rows[0].version===2);

const meterMigration = readFileSync("supabase/migrations/20261212160003_meter_readings.sql", "utf8");
await db.exec(meterMigration);
const profileMeter=(when,hours,source,replaced,notes)=>db.query(`select * from public.record_operating_meter($1,$2,$3,$4,$5,$6)`,[profileFirst.id,when,hours,source,replaced,notes]);
await asRole("authenticated", READER);
await rejectProfile('viewer cannot append meter readings','42501',()=>profileMeter('2026-01-01',6,'Fixture',false,''));
await reset();
await asRole("authenticated", EDITOR);
await profileMeter('2026-01-01',16,'Local fixture paper reading',false,null);
await rejectProfile('decreasing hours require a documented replacement','22023',()=>profileMeter('2026-01-02',5,'Fixture',false,''));
await rejectProfile('replacement requires note','23514',()=>profileMeter('2026-01-02',5,'Fixture',true,''));
await profileMeter('2026-01-02',5,'Local fixture replacement',true,'Fixture meter changed');
await rejectProfile('non-chronological insert denied','22023',()=>profileMeter('2025-12-31',200,'Fixture',false,''));
await rejectProfile('direct meter update denied','42501',()=>db.query(`update public.operating_meter_readings set hours=0`));
const readback=(await db.query(`select hours::text, recorded_by, reading_source, meter_replaced from public.operating_meter_readings where profile_id=$1 order by read_at`,[profileFirst.id])).rows;
check('meter history retained through replacement, with source and authenticated user',readback.length===2 && readback[0].hours==='16' && readback[1].hours==='5' && readback[1].meter_replaced && readback[1].recorded_by===EDITOR.sub && readback[1].reading_source==='Local fixture replacement');
await reset();
await db.exec(meterMigration);
check('meter migration rerun retains both readings',Number((await db.query(`select count(*) as n from public.operating_meter_readings`)).rows[0].n)===2);

const relationMigration = readFileSync("supabase/migrations/20261212160004_asset_relationships.sql", "utf8");
await db.exec(relationMigration);
const newFixtureProfile=async(rig)=>{
  const group=(await db.query(`select id from public.equip_groups where rig=$1 limit 1`,[rig])).rows[0].id;
  const asset=(await db.query(`select public.save_record('equip_items',$1) result`,[JSON.stringify({grp:group,name:"Component fixture"})])).rows[0].result.id;
  return (await profileEditorSave('equip_items',asset,0,{notes:'same fixture'}) ).rows[0].id;
};
await asRole("authenticated", EDITOR);
const fixtureComponent=await newFixtureProfile('RD-1');
const fixtureNestedComponent=await newFixtureProfile('RD-1');
const fixtureOtherRig=await newFixtureProfile('RD-2');
const link=(parent,child)=>db.query(`select public.link_equipment_component($1,$2,'fixture linkage')`,[parent,child]);
await link(profileFirst.id,fixtureComponent);
await link(profileFirst.id,fixtureComponent);
await link(fixtureComponent,fixtureNestedComponent);
await rejectProfile('component nesting rejects cycles','22023',()=>link(fixtureNestedComponent,profileFirst.id));
await rejectProfile('component nesting rejects cross-rig attachment','22023',()=>link(profileFirst.id,fixtureOtherRig));
await rejectProfile('component link cannot silently move a child','55000',()=>link(profileFirst.id,fixtureNestedComponent));
const links=(await db.query(`select parent_id,component_id from public.equipment_components`)).rows;
check('component nesting is multi-level, retains stable IDs, retry creates no duplicate',links.length===2 && links.some(x=>x.parent_id===profileFirst.id&&x.component_id===fixtureComponent) && links.some(x=>x.parent_id===fixtureComponent&&x.component_id===fixtureNestedComponent));
await reset();
await asRole("authenticated", READER);
await rejectProfile('viewer cannot link components','42501',()=>link(profileFirst.id,fixtureNestedComponent));
await reset();
await db.exec(relationMigration);
check('component migration rerun retains links',Number((await db.query(`select count(*) as n from public.equipment_components`)).rows[0].n)===2);

const specMigration = readFileSync("supabase/migrations/20261212160005_specialized_specifications.sql", "utf8");
await db.exec(specMigration);
await asRole("authenticated", EDITOR);
const definition=(await db.query(`select * from public.add_equipment_spec_definition($1,'rated_speed','السرعة الاسمية','Rated speed','number','RPM')`,[groupForProfile])).rows[0];
const saveSpec=(item,v,value,source)=>db.query(`select * from public.save_equipment_spec_value($1,$2,$3,$4,$5)`,[item,definition.id,v,JSON.stringify(value),source]);
await saveSpec(profileItem,0,123,'Synthetic approved source');
await rejectProfile('specialized value must follow data type','22023',()=>saveSpec(profileItem,1,'123 RPM','Fixture'));
await rejectProfile('specialized changes need the current revision','40001',()=>saveSpec(profileItem,0,141,'Fixture'));
await rejectProfile('specialized values cannot attach to an archived item','22023',()=>saveSpec(fixtureId,0,123,'Fixture'));
const fixtureWrongGroup=(await db.query(`select item_id from public.asset_profiles where id=$1`,[fixtureOtherRig])).rows[0].item_id;
await rejectProfile('specialized values cannot attach to another category','22023',()=>saveSpec(fixtureWrongGroup,0,123,'Fixture'));
await saveSpec(profileItem,1,124,'Corrected synthetic source');
await reset();
await asRole("authenticated", READER);
await rejectProfile('viewer cannot save technical data','42501',()=>saveSpec(profileItem,2,125,'Fixture'));
const specs=(await db.query(`select d.unit,v.spec_value,v.revision from public.equipment_spec_values v join public.equipment_spec_definitions d on v.definition_id=d.id`)).rows;
check('specialized template retains unit and numeric value separately',JSON.stringify(specs)===JSON.stringify([{unit:'RPM',spec_value:124,revision:2}]));
await reset();
await db.exec(specMigration);
check('specialized migration rerun retains value without seeding technical values',(await db.query(`select count(*)::int n from public.equipment_spec_values`)).rows[0].n===1);
const backupQueries=[
 `select id from public.rigs order by id`,
 `select * from public.equip_items order by id`,
 `select * from public.asset_profiles order by id`,
 `select * from public.operating_meter_readings order by id`,
 `select * from public.equipment_components order by component_id`,
 `select * from public.equipment_spec_values order by item_id,definition_id`,
 `select * from public.change_log order by id`
];
const backup=await db.dumpDataDir('gzip');
const restored=new PGlite({loadDataDir:backup});
for (const q of backupQueries) {
 check('isolated backup restore compares '+q.split('from ')[1].split(' ')[0], JSON.stringify((await db.query(q)).rows)===JSON.stringify((await restored.query(q)).rows));
}
await restored.close();

// Fixture: substitute only Supabase Storage catalog, not object transport/scanner.
await db.exec(`create schema storage;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text,metadata jsonb,primary key(bucket_id,name));
 alter table storage.objects enable row level security;
 grant usage on schema storage to anon,authenticated;
 grant select,insert,update,delete on storage.objects to anon,authenticated;
 create policy broad_fixture_access on storage.objects for all to anon,authenticated using(true) with check(true);`);
const docsMigration=readFileSync('supabase/migrations/20261212160006_document_library.sql','utf8');
await db.exec(docsMigration);
await db.exec(`insert into public.rig_viewers(user_id,email) values ('${'22222222-2222-2222-2222-222222222222'}','viewer@example.com') on conflict do nothing; insert into public.rig_document_verifiers values ('${READER.sub}'),('${EDITOR.sub}')`);
const goodDigest='a'.repeat(64);
const stageDoc=(asset,doc,cat,name,type,revision='V1')=>db.query(`select * from public.stage_technical_document($1,$2,$3,'Fixture technical reference','T-01',null,null,'en',null,$4,null,'Isolated filing',$5,$6,5,$7)`,[asset,doc,cat,revision,name,type,goodDigest]);
await asRole('authenticated',EDITOR);
await rejectProfile('file extension cannot contradict its approved MIME','22023',()=>stageDoc(profileFirst.id,null,'maintenance','fixture.exe','application/pdf'));
const original=(await stageDoc(profileFirst.id,null,'maintenance','fixture.pdf','application/pdf')).rows[0];
await rejectProfile('a document cannot be revised from an unlinked asset','22023',()=>stageDoc(fixtureOtherRig,original.document_id,'maintenance','fixture.pdf','application/pdf'));
await db.query(`insert into storage.objects values ('rigs-technical-originals',$1,'{"mimetype":"application/pdf","size":5}')`,[original.object_key]);
await rejectProfile('uploader cannot self-verify a staged technical original','42501',()=>db.query(`select public.verify_technical_document($1,$2,5,'Fixture checked')`,[original.id,goodDigest]));
check('original object cannot be updated or deleted through API even with broad other policy', (await db.query(`with upd as (update storage.objects set metadata='{}' returning 1), del as(delete from storage.objects returning 1) select (select count(*)::int from upd)+(select count(*)::int from del) as n`)).rows[0].n===0);
await reset();
await asRole('authenticated',{sub:'22222222-2222-2222-2222-222222222222',email:'viewer@example.com'});
check('viewer does not see staged object or title', (await db.query(`select count(*)::int n from storage.objects`)).rows[0].n===0 && (await db.query(`select count(*)::int n from public.technical_documents`)).rows[0].n===0);
await reset();
await asRole('authenticated',READER);
check('independent verifier can read staged original for scan',(await db.query(`select count(*)::int n from storage.objects`)).rows[0].n===1);
await rejectProfile('verification fails on wrong object digest','22023',()=>db.query(`select public.verify_technical_document($1,$2,5,'Fixture checked')`,[original.id,'b'.repeat(64)]));
await db.query(`select public.verify_technical_document($1,$2,5,'Fixture checked independently')`,[original.id,goodDigest]);
check('viewer can read current original after independent check', (await db.query(`select count(*)::int n from storage.objects`)).rows[0].n===1);
await reset();
await asRole('anon',null);
check('anonymous reads no original even with broad policy', (await db.query(`select count(*)::int n from storage.objects`)).rows[0].n===0);
await reset();
await asRole('authenticated',EDITOR);
await db.query(`select public.link_technical_document($1,$2,$3,'Fixture inspected same model')`,[original.document_id,profileFirst.id,fixtureComponent]);
const revision=(await stageDoc(fixtureComponent,original.document_id,'maintenance','fixture.pdf','application/pdf','V2')).rows[0];
await db.query(`insert into storage.objects values ('rigs-technical-originals',$1,'{"mimetype":"application/pdf","size":5}')`,[revision.object_key]);
await reset();
await asRole('authenticated',READER);
await db.query(`select public.verify_technical_document($1,$2,5,'Fixture revised original checked')`,[revision.id,goodDigest]);
const vers=(await db.query(`select revision,state from public.technical_document_versions order by revision`)).rows;
check('revisions retain old object and promote exactly one version',JSON.stringify(vers)===JSON.stringify([{revision:'V1',state:'superseded'},{revision:'V2',state:'current'}]) && (await db.query(`select count(*)::int n from storage.objects`)).rows[0].n===2);
await reset();
await asRole('authenticated',EDITOR);
await db.query(`select public.archive_technical_document($1,'Fixture archive')`,[original.document_id]);
await reset();
await asRole('authenticated',READER);
check('archived documents and both originals hidden from regular viewers',(await db.query(`select count(*)::int n from storage.objects`)).rows[0].n===0);
await reset();
await db.exec(docsMigration);
check('library migration re-run retains both original object rows',(await db.query(`select count(*)::int n from storage.objects`)).rows[0].n===2);

const pmMigration=readFileSync('supabase/migrations/20261212160007_preventive_maintenance.sql','utf8');
await db.exec(pmMigration);
const pmApprover={sub:'22222222-2222-2222-2222-222222222222',email:'approver@example.com'};
await db.exec(`insert into public.pm_actor_capabilities values ('${READER.sub}','review'),('${pmApprover.sub}','approve'),('${READER.sub}','approve')`);
const pmDef=[{id:'t1',section:'Fixture section',label:'Fixture check',unit:'rpm'}];
await asRole('authenticated',EDITOR);
const pmTemplate=(await db.query(`select * from public.create_pm_template($1,'DEMO-QA','Synthetic test template','Synthetic approved source',null,$2)`,[profileFirst.id,JSON.stringify(pmDef)])).rows[0];
const scheduled=(await db.query(`select * from public.create_pm_schedule($1,'Synthetic task','Synthetic approved period','2026-02-05',10,5,null,20,'any',1,2,null,null)`,[pmTemplate.id])).rows[0];
check('pm schedule uses documented period plus baseline',scheduled.due_date.toISOString().startsWith('2026-02-10')&&String(scheduled.due_hours)==='30');
const saveOrder=(a,v,answers)=>db.query(`select * from public.save_pm_work_order($1,$2,$3,$4,'QA-ORDER','2026-02-05',27,$5,'Fixture findings',null,null,0)`,[a,pmTemplate.id,scheduled.id,v,JSON.stringify(answers)]);
const order=(await saveOrder(null,0,{})).rows[0];
const transition=(v,a,note)=>db.query(`select * from public.transition_pm_order($1,$2,$3,$4)`,[order.id,v,a,note]);
await rejectProfile('incomplete maintenance order cannot be submitted','22023',()=>transition(1,'submit','Fixture'));
await saveOrder(order.id,1,{t1:{status:'done',reading:1,unit:'rpm'}});
await transition(2,'submit','Fixture technician acknowledgement');
await rejectProfile('technician cannot review own maintenance order','42501',()=>transition(3,'review','Fixture'));
await reset();await asRole('authenticated',READER);
await rejectProfile('return needs a recorded reason','22023',()=>transition(3,'return',''));
await transition(3,'return','Fixture correction needed');
await reset();await asRole('authenticated',EDITOR);
await saveOrder(order.id,4,{t1:{status:'done',reading:2,unit:'rpm'}});
await transition(5,'submit','Fixture correction submitted');
await reset();await asRole('authenticated',READER);
await transition(6,'review','Fixture field review');
await rejectProfile('reviewer cannot final-approve the same work','42501',()=>transition(7,'approve','Fixture'));
await reset();await asRole('authenticated',pmApprover);
await transition(7,'approve','Fixture approval');
await rejectProfile('approved order cannot be approved twice','40001',()=>transition(7,'approve','Fixture'));
await reset();await asRole('authenticated',EDITOR);
await rejectProfile('approved order cannot change without a new recorded revision','40001',()=>saveOrder(order.id,8,{t1:{status:'done',reading:9,unit:'rpm'}}));
const frozen=(await db.query(`select * from public.maintenance_records where work_order_id=$1`,[order.id])).rows;
check('final approval writes exactly one frozen history record linked to the original profile and template',frozen.length===1&&frozen[0].profile_id===profileFirst.id&&frozen[0].frozen_template.id===pmTemplate.id&&frozen[0].frozen_order.answers.t1.reading===2);
check('linked schedule marks completed only after approval',(await db.query(`select lifecycle from public.pm_schedules where id=$1`,[scheduled.id])).rows[0].lifecycle==='completed');
await reset();
await db.exec(pmMigration);
check('maintenance rerun retains signed action trail',(await db.query(`select count(*)::int n from public.pm_approvals where work_order_id=$1`,[order.id])).rows[0].n===5);

const importMigration=readFileSync('supabase/migrations/20261212160008_import_review.sql','utf8');
await db.exec(importMigration);
await asRole('authenticated',EDITOR);
const inventoryRow=(seq,name,quarantine)=>db.query(`select * from public.stage_rig_import_member($1,'fixture.zip',$2,$3,'fixture.pdf',null,5,$4,$5,$6)`,['d'.repeat(64),seq,name,quarantine?null:'e'.repeat(64),quarantine?'unsafe_path':null,quarantine]);
const a=(await inventoryRow(1,'folder/a.pdf',false)).rows[0];
const again=(await inventoryRow(1,'folder/a.pdf',false)).rows[0];
const duplicate=(await inventoryRow(2,'folder/b.pdf',false)).rows[0];
const quarantine=(await inventoryRow(3,'../c.pdf',true)).rows[0];
check('import retry is idempotent and matching bytes preserve separate originals',a.id===again.id&&a.id!==duplicate.id&&a.content_sha256===duplicate.content_sha256);
const review=(id,asset,kind,reason)=>db.query(`select * from public.review_rig_import_member($1,$2,$3,$4)`,[id,asset,kind,reason]);
await rejectProfile('quarantined original cannot be published or classified','55000',()=>review(quarantine.id,profileFirst.id,'reference','Fixture proof'));
await rejectProfile('missing asset-match evidence stops classification','22023',()=>review(a.id,profileFirst.id,'historical_record',''));
const reviewed=(await review(a.id,profileFirst.id,'historical_record','Fixture serial compared')).rows[0];
check('review distinguishes historical records and does not create a fresh signature or publish anything',reviewed.state==='reviewed'&&reviewed.classification==='historical_record'&&reviewed.approved_profile_id===profileFirst.id&&(await db.query(`select count(*)::int n from public.maintenance_records`)).rows[0].n===1);
await reset();await asRole('authenticated',READER);
check('non-editor cannot read private import names',(await db.query(`select count(*)::int n from public.rig_import_review`)).rows[0].n===0);
await reset();
await db.exec(importMigration);
check('import rerun retains quarantined and duplicate rows',(await db.query(`select count(*)::int n from public.rig_import_review`)).rows[0].n===3);

const partsMigration=readFileSync('supabase/migrations/20261212160009_spare_parts_catalog.sql','utf8');
await db.exec(partsMigration);
await asRole('authenticated',EDITOR);
const part=(asset,id,evidence,doc=null)=>db.query(`select * from public.save_rig_spare_part($1,$2,'Fixture seal','QA-PART','QA-OEM','Fixture maker','Fixture model',null,null,$3,$4)`,[asset,id,evidence,doc]);
await rejectProfile('spare part needs evidence of compatibility','22023',()=>part(profileFirst.id,null,''));
await rejectProfile('unrelated or archived maintenance original cannot support a part','22023',()=>part(profileFirst.id,null,'Fixture evidence',original.document_id));
const partFirst=(await part(profileFirst.id,null,'Fixture reference')).rows[0];
await part(fixtureComponent,partFirst.id,'Fixture compatibility confirmed');
await part(fixtureComponent,partFirst.id,'Fixture compatibility confirmed');
check('one spare part supports multiple verified asset links without duplicate inventory', (await db.query(`select count(*)::int n from public.spare_parts_catalog`)).rows[0].n===1 && (await db.query(`select count(*)::int n from public.spare_part_compatibility`)).rows[0].n===2);
await reset();await asRole('authenticated',READER);
await rejectProfile('regular viewer cannot alter spare parts catalog','42501',()=>part(profileFirst.id,null,'Fixture catalog evidence'));
await reset();
await db.exec(partsMigration);
check('parts rerun preserves exactly one catalog item',(await db.query(`select count(*)::int n from public.spare_parts_catalog`)).rows[0].n===1);

const correctionMigration=readFileSync('supabase/migrations/20261212160010_pm_history_correction.sql','utf8');
await db.exec(correctionMigration);
await asRole('authenticated',EDITOR);
await rejectProfile('correction requires recorded reason','22023',()=>db.query(`select public.start_pm_history_correction($1,'')`,[frozen[0].id]));
const correction=(await db.query(`select * from public.start_pm_history_correction($1,'Fixture corrected measurement')`,[frozen[0].id])).rows[0];
await rejectProfile('cannot branch two corrections from the same older version','55000',()=>db.query(`select public.start_pm_history_correction($1,'Fixture duplicate')`,[frozen[0].id]));
check('correction starts in draft and does not reopen original schedule', correction.state==='draft'&&correction.corrects_record_id===frozen[0].id&&correction.schedule_id===null);
await db.query(`select public.save_pm_work_order($1,$2,null,1,'QA-ORDER','2026-02-05',27,$3,'Fixture findings correction',null,null,0)`,[correction.id,pmTemplate.id,JSON.stringify({t1:{status:'done',reading:3,unit:'rpm'}})]);
await db.query(`select public.transition_pm_order($1,2,'submit','Fixture')`,[correction.id]);
await reset();await asRole('authenticated',READER);
await db.query(`select public.transition_pm_order($1,3,'review','Fixture')`,[correction.id]);
await reset();await asRole('authenticated',pmApprover);
await db.query(`select public.transition_pm_order($1,4,'approve','Fixture')`,[correction.id]);
const restoredOld=(await db.query(`select frozen_order from public.maintenance_records where id=$1`,[frozen[0].id])).rows[0];
const second=(await db.query(`select frozen_order,supersedes_record_id from public.maintenance_records where work_order_id=$1`,[correction.id])).rows[0];
check('approved correction retains the unchanged original and adds a separately approved version', JSON.stringify(restoredOld.frozen_order)===JSON.stringify(frozen[0].frozen_order)&&second.supersedes_record_id===frozen[0].id&&second.frozen_order.answers.t1.reading===3);
await reset();
await db.exec(correctionMigration);
check('correction migration rerun keeps both maintenance records',Number((await db.query(`select count(*) as n from public.maintenance_records where profile_id=$1`,[profileFirst.id])).rows[0].n)===2);

const attachmentsMigration=readFileSync('supabase/migrations/20261212160011_pm_attachments.sql','utf8');
await db.exec(attachmentsMigration);
await asRole('authenticated',EDITOR);
const photo=(await stageDoc(profileFirst.id,null,'maintenance','fixture.png','image/png')).rows[0];
const wrongAsset=(await stageDoc(fixtureOtherRig,null,'maintenance','different.png','image/png')).rows[0];
for(const photoVersion of [photo,wrongAsset])await db.query(`insert into storage.objects values ('rigs-technical-originals',$1,'{"mimetype":"image/png","size":5}')`,[photoVersion.object_key]);
await reset();await asRole('authenticated',READER);
for(const photoVersion of [photo,wrongAsset])await db.query(`select public.verify_technical_document($1,$2,5,'Fixture attached photo checked')`,[photoVersion.id,goodDigest]);
await reset();await asRole('authenticated',EDITOR);
const attOrder=(await db.query(`select * from public.save_pm_work_order(null,$1,null,0,'QA-ATTACH','2026-02-05',27,$2,'Fixture findings',null,null,0)`,[pmTemplate.id,JSON.stringify({t1:{status:'done',reading:3,unit:'rpm'}})])).rows[0];
const attach=(v,rev=1)=>db.query(`select public.link_pm_attachment($1,$2,$3,'photo','Fixture evidence')`,[attOrder.id,rev,v]);
await rejectProfile('cannot attach verified photo from another asset','22023',()=>attach(wrongAsset.id));
await attach(photo.id);
await rejectProfile('cannot attach with stale draft revision','40001',()=>attach(photo.id));
await attach(photo.id,2);
await db.query(`select public.transition_pm_order($1,2,'submit','Fixture')`,[attOrder.id]);
await rejectProfile('cannot change attachment list outside a draft','40001',()=>attach(photo.id,3));
await reset();await asRole('authenticated',READER);
await db.query(`select public.transition_pm_order($1,3,'review','Fixture')`,[attOrder.id]);
await reset();await asRole('authenticated',pmApprover);
await db.query(`select public.transition_pm_order($1,4,'approve','Fixture')`,[attOrder.id]);
const frozenPhoto=(await db.query(`select id,frozen_attachments from public.maintenance_records where work_order_id=$1`,[attOrder.id])).rows[0];
check('approval freezes one original version digest and link',frozenPhoto.frozen_attachments.length===1&&frozenPhoto.frozen_attachments[0].version_id===photo.id&&frozenPhoto.frozen_attachments[0].sha256===goodDigest);
await reset();await asRole('authenticated',EDITOR);
const photoCorrection=(await db.query(`select * from public.start_pm_history_correction($1,'Fixture correction with original intact')`,[frozenPhoto.id])).rows[0];
check('new correction preserves original attachment references',(await db.query(`select document_version_id from public.pm_order_attachments where work_order_id=$1`,[photoCorrection.id])).rows[0].document_version_id===photo.id);
await reset();await db.exec(attachmentsMigration);
check('attachment migration re-run preserves frozen originals',(await db.query(`select frozen_attachments from public.maintenance_records where id=$1`,[frozenPhoto.id])).rows[0].frozen_attachments.length===1);

const summaryMigration=readFileSync('supabase/migrations/20261212160012_rig_summary.sql','utf8');
await db.exec(summaryMigration);
const rollup=(rig)=>db.query(`select public.rig_work_summary($1) as x`,[rig]);
await asRole('anon',null);await rejectProfile('anonymous cannot read rig summary','42501',()=>rollup('RD-1'));await reset();
await asRole('authenticated',EDITOR);
const summary1=(await rollup('RD-1')).rows[0].x, summary2=(await rollup('RD-2')).rows[0].x;
check('summary uses separate asset sources and limits maintenance/document data to the selected rig',summary1.categorized_assets>summary2.categorized_assets&&summary1.approved_history===3&&summary2.approved_history===0&&summary1.current_documents===1);
await rejectProfile('summary does not create missing rigs','P0002',()=>rollup('fixture missing'));
await reset();await asRole('authenticated',pmApprover);
check('summary does not disclose staged document counts to a normal viewer',(await rollup('RD-1')).rows[0].x.staged_documents===null);
await reset();await db.exec(summaryMigration);

// A new work order may not approve an already completed scheduled occurrence.
await asRole('authenticated',EDITOR);
const another=(await saveOrder(null,0,{t1:{status:'done',reading:4,unit:'rpm'}})).rows[0];
await db.query(`select public.transition_pm_order($1,1,'submit','Fixture')`,[another.id]);
await reset();await asRole('authenticated',READER);
await db.query(`select public.transition_pm_order($1,2,'review','Fixture')`,[another.id]);
await reset();await asRole('authenticated',pmApprover);
await rejectProfile('a completed scheduled occurrence cannot approve twice','55000',()=>db.query(`select public.transition_pm_order($1,3,'approve','Fixture')`,[another.id]));
await reset();

console.log(results.join("\n"));
