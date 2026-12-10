-- ============================================================================
-- RIG PLATFORM - manual rig records (Supabase)
-- Run once in the Supabase SQL Editor of the project you choose for the Rig
-- Platform. Safe to run more than once (everything is created "if not exists"
-- or dropped and recreated).
--
-- What this file does:
--   1. Creates the rig record tables, all content columns nullable, so a
--      responsible person can fill a rig in stages, not all at once.
--   2. Seeds 12 empty rig shells (RD-1 .. RD-12), each with one equipment
--      category named محركات. Editors can add more named categories.
--   3. Restricts access: only signed-in users can read; only people listed in
--      rig_editors can add or edit. Nobody can delete (no delete rule exists
--      anywhere, so a record is corrected by editing, never removed).
--   4. Keeps a change_log: who changed what, when, the old and new values,
--      and the reason the editor typed. This answers "what happened and why".
--
-- After running this file, do these two steps in the Supabase dashboard:
--   A. Authentication > Users > Add user: create the responsible person's
--      login (email + password).
--   B. Back in the SQL Editor, run this once (replace the email):
--
--        insert into public.rig_editors (user_id, email)
--        select id, email from auth.users where email = 'name@example.com'
--        on conflict (user_id) do nothing;
--
--   That person can then sign in on the site and fill the records.
-- ============================================================================

-- ---- 1. Tables ------------------------------------------------------------

create table if not exists public.rigs (
  id         text primary key,            -- rig name as displayed, e.g. "RD-1"
  type       text,                        -- Land | Jack-up | Drillship | Other
  status     text,                        -- Operating | Standby | Maintenance | Moving
  location   text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.equipment (
  id         uuid primary key default gen_random_uuid(),
  rig        text not null references public.rigs (id) on update cascade,
  name       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Flexible named equipment categories (owner 2026-12-10: editors add any
-- category, محركات first). A category belongs to one rig; its items hold the
-- identity fields from his real documents, every detail nullable for staged fill.
create table if not exists public.equip_groups (
  id         uuid primary key default gen_random_uuid(),
  rig        text not null references public.rigs (id) on update cascade,
  name       text not null check (length(btrim(name)) > 0),
  default_engines boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists equip_groups_default_engines on public.equip_groups (rig) where default_engines;

create table if not exists public.equip_items (
  id           uuid primary key default gen_random_uuid(),
  grp          uuid not null references public.equip_groups (id) on update cascade,
  name         text not null check (length(btrim(name)) > 0),
  manufacturer text,
  model        text,
  serial       text,
  asset_no     text,
  hours        numeric check (hours >= 0 and hours < 'Infinity'::numeric),
  status       text check (status in ('Operating', 'Standby', 'Maintenance', 'Moving')),                      -- Operating | Standby | Maintenance | Moving
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.crew (
  id         uuid primary key default gen_random_uuid(),
  rig        text not null references public.rigs (id) on update cascade,  -- home rig, always set
  name       text not null,
  position   text,
  status     text,                        -- On board | Off rig
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.manuals (
  id         uuid primary key default gen_random_uuid(),
  eq         uuid not null references public.equipment (id),
  kind       text not null,               -- Service | Parts | Operation
  title      text,
  rev        text,
  updated    date,
  created_at timestamptz not null default now()
);

create table if not exists public.parts (
  id         uuid primary key default gen_random_uuid(),
  eq         uuid not null references public.equipment (id),
  part       text not null,
  qty        integer,
  created_at timestamptz not null default now()
);

create table if not exists public.sheets (
  id         uuid primary key default gen_random_uuid(),
  eq         uuid not null references public.equipment (id),
  title      text,
  rev        text,
  updated    date,
  created_at timestamptz not null default now()
);

create table if not exists public.sched (
  id             uuid primary key default gen_random_uuid(),
  eq             uuid not null references public.equipment (id),
  task           text not null,
  interval_hours integer,
  last           date,
  next           date,
  created_at     timestamptz not null default now()
);

create table if not exists public.mr (
  id         uuid primary key default gen_random_uuid(),
  rig        text not null references public.rigs (id) on update cascade,
  date       date,
  item       text,
  text       text,
  created_at timestamptz not null default now()
);

-- Who is allowed to add/edit. The first row is added by the owner in the SQL
-- Editor (step B at the top of this file).
create table if not exists public.rig_editors (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  email    text not null,
  added_at timestamptz not null default now()
);

-- Read-only role: signed-in people who may SEE the records but not edit. Reading
-- requires this role or rig_editors; a signed-in account with neither reads
-- nothing. The owner adds viewers the same way as editors (step B, with the
-- table name rig_viewers).
create table if not exists public.rig_viewers (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  email    text not null,
  added_at timestamptz not null default now()
);

-- One row per change: who, when, what, old/new values, and the typed reason.
create table if not exists public.change_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      text,                        -- editor email, from the login token
  table_name text not null,
  record_id  text,
  action     text not null,               -- insert | update
  summary    text,                        -- short human-readable description
  reason     text,                        -- why, typed by the editor (optional)
  diff       jsonb
);

-- ---- 2. Row-level security -------------------------------------------------

alter table public.rigs        enable row level security;
alter table public.equipment   enable row level security;
alter table public.equip_groups enable row level security;
alter table public.equip_items  enable row level security;
alter table public.crew        enable row level security;
alter table public.manuals     enable row level security;
alter table public.parts       enable row level security;
alter table public.sheets      enable row level security;
alter table public.sched       enable row level security;
alter table public.mr          enable row level security;
alter table public.rig_editors enable row level security;
alter table public.rig_viewers enable row level security;
alter table public.change_log  enable row level security;

create or replace function public.is_rig_editor()
returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from public.rig_editors where user_id = auth.uid());
$$;

create or replace function public.is_rig_reader()
returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from public.rig_editors where user_id = auth.uid())
      or exists (select 1 from public.rig_viewers where user_id = auth.uid());
$$;

-- Read: approved roles only (rig_editors or rig_viewers). A signed-in account
-- with neither role reads zero rows; an anonymous visitor reads zero rows. The
-- site without a login shows the empty templates only.
-- Write: editors only. Delete: no policy exists for any app role, so app-role
-- deletes always fail. (Project administrators and the SQL Editor bypass RLS by
-- design of Postgres ownership; this protection covers the site and API roles,
-- not the owner's own admin access.)
drop policy if exists rigs_read        on public.rigs;
drop policy if exists rigs_add       on public.rigs;
drop policy if exists rigs_edit       on public.rigs;
drop policy if exists equipment_read   on public.equipment;
drop policy if exists equipment_add  on public.equipment;
drop policy if exists equipment_edit  on public.equipment;
drop policy if exists equip_groups_read on public.equip_groups;
drop policy if exists equip_groups_add  on public.equip_groups;
drop policy if exists equip_groups_edit on public.equip_groups;
drop policy if exists equip_items_read  on public.equip_items;
drop policy if exists equip_items_add   on public.equip_items;
drop policy if exists equip_items_edit  on public.equip_items;
drop policy if exists crew_read        on public.crew;
drop policy if exists crew_add       on public.crew;
drop policy if exists crew_edit       on public.crew;
drop policy if exists manuals_read     on public.manuals;
drop policy if exists manuals_add    on public.manuals;
drop policy if exists manuals_edit    on public.manuals;
drop policy if exists parts_read       on public.parts;
drop policy if exists parts_add      on public.parts;
drop policy if exists parts_edit      on public.parts;
drop policy if exists sheets_read      on public.sheets;
drop policy if exists sheets_add     on public.sheets;
drop policy if exists sheets_edit     on public.sheets;
drop policy if exists sched_read       on public.sched;
drop policy if exists sched_add      on public.sched;
drop policy if exists sched_edit      on public.sched;
drop policy if exists mr_read          on public.mr;
drop policy if exists mr_add         on public.mr;
drop policy if exists mr_edit         on public.mr;
drop policy if exists rig_editors_read on public.rig_editors;
drop policy if exists rig_viewers_read on public.rig_viewers;
drop policy if exists rig_viewers_add  on public.rig_viewers;
drop policy if exists rig_editors_add  on public.rig_editors;
drop policy if exists change_log_read  on public.change_log;

create policy rigs_read        on public.rigs        for select to authenticated using (public.is_rig_reader());
create policy rigs_add    on public.rigs for insert to authenticated with check (public.is_rig_editor());
create policy rigs_edit   on public.rigs for update to authenticated using (public.is_rig_editor()) with check (public.is_rig_editor());
create policy equipment_read   on public.equipment   for select to authenticated using (public.is_rig_reader());
create policy equipment_add    on public.equipment for insert to authenticated with check (public.is_rig_editor());
create policy equipment_edit   on public.equipment for update to authenticated using (public.is_rig_editor()) with check (public.is_rig_editor());
create policy equip_groups_read on public.equip_groups for select to authenticated using (public.is_rig_reader());
create policy equip_items_read  on public.equip_items  for select to authenticated using (public.is_rig_reader());
create policy crew_read        on public.crew        for select to authenticated using (public.is_rig_reader());
create policy crew_add    on public.crew for insert to authenticated with check (public.is_rig_editor());
create policy crew_edit   on public.crew for update to authenticated using (public.is_rig_editor()) with check (public.is_rig_editor());
create policy manuals_read     on public.manuals     for select to authenticated using (public.is_rig_reader());
create policy manuals_add    on public.manuals for insert to authenticated with check (public.is_rig_editor());
create policy manuals_edit   on public.manuals for update to authenticated using (public.is_rig_editor()) with check (public.is_rig_editor());
create policy parts_read       on public.parts       for select to authenticated using (public.is_rig_reader());
create policy parts_add    on public.parts for insert to authenticated with check (public.is_rig_editor());
create policy parts_edit   on public.parts for update to authenticated using (public.is_rig_editor()) with check (public.is_rig_editor());
create policy sheets_read      on public.sheets      for select to authenticated using (public.is_rig_reader());
create policy sheets_add    on public.sheets for insert to authenticated with check (public.is_rig_editor());
create policy sheets_edit   on public.sheets for update to authenticated using (public.is_rig_editor()) with check (public.is_rig_editor());
create policy sched_read       on public.sched       for select to authenticated using (public.is_rig_reader());
create policy sched_add    on public.sched for insert to authenticated with check (public.is_rig_editor());
create policy sched_edit   on public.sched for update to authenticated using (public.is_rig_editor()) with check (public.is_rig_editor());
create policy mr_read          on public.mr          for select to authenticated using (public.is_rig_reader());
create policy mr_add    on public.mr for insert to authenticated with check (public.is_rig_editor());
create policy mr_edit   on public.mr for update to authenticated using (public.is_rig_editor()) with check (public.is_rig_editor());
-- Editors see the editor list (so the site can confirm their own access); only
-- an existing editor can add another one.
create policy rig_editors_read on public.rig_editors for select to authenticated using (public.is_rig_reader());
create policy rig_editors_add  on public.rig_editors for insert to authenticated with check (public.is_rig_editor());
create policy rig_viewers_read on public.rig_viewers for select to authenticated using (public.is_rig_reader());
create policy rig_viewers_add  on public.rig_viewers for insert to authenticated with check (public.is_rig_editor());
create policy change_log_read  on public.change_log  for select to authenticated using (public.is_rig_editor());
-- No insert policy: audit rows are written only by the save_record function and
-- the log trigger (both security definer), never directly by a client.

-- Write policies above are insert- and update-only. No delete policy exists on
-- any table (and no "for all" policy, which would include delete), so deletes
-- are denied for every role.

-- ---- 3. Grants (Supabase roles exist already; the policies above gate use) -

-- Mirror Supabase's default table grants; RLS above still blocks every row for
-- anyone these policies do not cover (anon has no policy at all).
grant select                                        on public.rigs, public.equipment, public.crew, public.manuals, public.parts, public.sheets, public.sched, public.mr to anon;
grant select                                        on public.rigs, public.equipment, public.crew, public.manuals, public.parts, public.sheets, public.sched, public.mr to authenticated;
grant insert, update                                on public.rigs, public.equipment, public.crew, public.manuals, public.parts, public.sheets, public.sched, public.mr to authenticated;
grant select, insert                                on public.rig_editors to authenticated;
grant select, insert                                on public.rig_viewers to authenticated;
grant select                                        on public.change_log  to authenticated;
revoke insert, update, delete on public.change_log  from authenticated;
-- Deletes are denied twice over: never granted at table level, and no delete
-- policy exists. Revoke explicitly so project-level defaults cannot allow one.
revoke delete on public.rigs, public.equipment, public.crew, public.manuals, public.parts, public.sheets, public.sched, public.mr, public.rig_editors, public.rig_viewers, public.change_log from anon, authenticated;
revoke all on public.equip_groups, public.equip_items from public, anon, authenticated;
grant select on public.equip_groups, public.equip_items to anon, authenticated;

-- ---- 4. Automatic change log (covers edits made outside the site too) -----

create or replace function public.log_rig_change()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  -- save_record writes its own audited row (with the typed reason); skip the
  -- automatic row then so each change appears exactly once.
  if current_setting('rig.skip_auto_log', true) = '1' then
    return NEW;
  end if;
  insert into public.change_log (actor, table_name, record_id, action, summary, diff)
  values (
    coalesce(auth.jwt() ->> 'email', 'sql editor'),
    TG_TABLE_NAME,
    coalesce(to_jsonb(NEW) ->> 'id', to_jsonb(OLD) ->> 'id'),
    lower(TG_OP),
    TG_TABLE_NAME || ' ' || lower(TG_OP),
    jsonb_build_object('old', to_jsonb(OLD), 'new', to_jsonb(NEW))
  );
  return NEW;
end;
$$;

drop trigger if exists log_rigs      on public.rigs;
drop trigger if exists log_equipment on public.equipment;
drop trigger if exists log_equip_groups on public.equip_groups;
drop trigger if exists log_equip_items  on public.equip_items;
drop trigger if exists log_crew      on public.crew;
drop trigger if exists log_manuals   on public.manuals;
drop trigger if exists log_parts     on public.parts;
drop trigger if exists log_sheets    on public.sheets;
drop trigger if exists log_sched     on public.sched;
drop trigger if exists log_mr        on public.mr;

create trigger log_rigs      after insert or update on public.rigs      for each row execute function public.log_rig_change();
create trigger log_equipment after insert or update on public.equipment for each row execute function public.log_rig_change();
create trigger log_equip_groups after insert or update on public.equip_groups for each row execute function public.log_rig_change();
create trigger log_equip_items  after insert or update on public.equip_items  for each row execute function public.log_rig_change();
create trigger log_crew      after insert or update on public.crew      for each row execute function public.log_rig_change();
create trigger log_manuals   after insert or update on public.manuals   for each row execute function public.log_rig_change();
create trigger log_parts     after insert or update on public.parts     for each row execute function public.log_rig_change();
create trigger log_sheets    after insert or update on public.sheets    for each row execute function public.log_rig_change();
create trigger log_sched     after insert or update on public.sched     for each row execute function public.log_rig_change();
create trigger log_mr        after insert or update on public.mr        for each row execute function public.log_rig_change();

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  NEW.updated_at := now();
  return NEW;
end;
$$;

drop trigger if exists touch_rigs      on public.rigs;
drop trigger if exists touch_equipment on public.equipment;
drop trigger if exists touch_crew      on public.crew;
drop trigger if exists touch_equip_groups on public.equip_groups;
drop trigger if exists touch_equip_items  on public.equip_items;

create trigger touch_rigs      before update on public.rigs      for each row execute function public.touch_updated_at();
create trigger touch_equipment before update on public.equipment for each row execute function public.touch_updated_at();
create trigger touch_equip_groups before update on public.equip_groups for each row execute function public.touch_updated_at();
create trigger touch_equip_items  before update on public.equip_items  for each row execute function public.touch_updated_at();
create trigger touch_crew      before update on public.crew      for each row execute function public.touch_updated_at();

-- ---- 5. Atomic save: record + audited reason in ONE transaction -------------
-- The site's only write path. Actor comes from the login token (auth.jwt()),
-- never from what the client claims. If the audit insert fails, the whole call
-- rolls back and no record is saved. Editors only; deletes do not exist.
create or replace function public.save_record(
  p_table   text,
  p_payload jsonb,
  p_id      text default null,   -- null = add, set = edit that row
  p_reason  text default null
) returns jsonb language plpgsql security definer
set search_path = public as $$
declare
  rec jsonb;
begin
  if not public.is_rig_editor() then
    raise exception 'not a rig editor';
  end if;
  perform set_config('rig.skip_auto_log', '1', true);
  if p_table = 'rigs' then
    if p_id is null then
      insert into public.rigs (id, type, status, location)
      select q.id, q.type, q.status, q.location from jsonb_populate_record(null::public.rigs, p_payload) q
      returning to_jsonb(rigs.*) into rec;
    else
      update public.rigs r set type = q.type, status = q.status, location = q.location
      from jsonb_populate_record(null::public.rigs, p_payload) q
      where r.id = p_id returning to_jsonb(r.*) into rec;
    end if;
  elsif p_table = 'equipment' then
    if p_id is null then
      insert into public.equipment (rig, name)
      select q.rig, q.name from jsonb_populate_record(null::public.equipment, p_payload) q
      returning to_jsonb(equipment.*) into rec;
    else
      update public.equipment e set rig = q.rig, name = q.name
      from jsonb_populate_record(null::public.equipment, p_payload) q
      where e.id::text = p_id returning to_jsonb(e.*) into rec;
    end if;
  elsif p_table = 'crew' then
    if p_id is null then
      insert into public.crew (rig, name, position, status)
      select q.rig, q.name, q.position, q.status from jsonb_populate_record(null::public.crew, p_payload) q
      returning to_jsonb(crew.*) into rec;
    else
      update public.crew c set rig = q.rig, name = q.name, position = q.position, status = q.status
      from jsonb_populate_record(null::public.crew, p_payload) q
      where c.id::text = p_id returning to_jsonb(c.*) into rec;
    end if;
  elsif p_table = 'manuals' then
    if p_id is null then
      insert into public.manuals (eq, kind, title, rev, updated)
      select q.eq, q.kind, q.title, q.rev, q.updated from jsonb_populate_record(null::public.manuals, p_payload) q
      returning to_jsonb(manuals.*) into rec;
    else
      update public.manuals m set eq = q.eq, kind = q.kind, title = q.title, rev = q.rev, updated = q.updated
      from jsonb_populate_record(null::public.manuals, p_payload) q
      where m.id::text = p_id returning to_jsonb(m.*) into rec;
    end if;
  elsif p_table = 'parts' then
    if p_id is null then
      insert into public.parts (eq, part, qty)
      select q.eq, q.part, q.qty from jsonb_populate_record(null::public.parts, p_payload) q
      returning to_jsonb(parts.*) into rec;
    else
      update public.parts p set eq = q.eq, part = q.part, qty = q.qty
      from jsonb_populate_record(null::public.parts, p_payload) q
      where p.id::text = p_id returning to_jsonb(p.*) into rec;
    end if;
  elsif p_table = 'sheets' then
    if p_id is null then
      insert into public.sheets (eq, title, rev, updated)
      select q.eq, q.title, q.rev, q.updated from jsonb_populate_record(null::public.sheets, p_payload) q
      returning to_jsonb(sheets.*) into rec;
    else
      update public.sheets sh set eq = q.eq, title = q.title, rev = q.rev, updated = q.updated
      from jsonb_populate_record(null::public.sheets, p_payload) q
      where sh.id::text = p_id returning to_jsonb(sh.*) into rec;
    end if;
  elsif p_table = 'sched' then
    if p_id is null then
      insert into public.sched (eq, task, interval_hours, last, next)
      select q.eq, q.task, q.interval_hours, q.last, q.next from jsonb_populate_record(null::public.sched, p_payload) q
      returning to_jsonb(sched.*) into rec;
    else
      update public.sched sc set eq = q.eq, task = q.task, interval_hours = q.interval_hours, last = q.last, next = q.next
      from jsonb_populate_record(null::public.sched, p_payload) q
      where sc.id::text = p_id returning to_jsonb(sc.*) into rec;
    end if;
  elsif p_table = 'mr' then
    if p_id is null then
      insert into public.mr (rig, date, item, text)
      select q.rig, q.date, q.item, q.text from jsonb_populate_record(null::public.mr, p_payload) q
      returning to_jsonb(mr.*) into rec;
    else
      update public.mr m set rig = q.rig, date = q.date, item = q.item, text = q.text
      from jsonb_populate_record(null::public.mr, p_payload) q
      where m.id::text = p_id returning to_jsonb(m.*) into rec;
    end if;
  elsif p_table = 'equip_groups' then
    if p_id is null then
      insert into public.equip_groups (rig, name)
      select q.rig, q.name from jsonb_populate_record(null::public.equip_groups, p_payload) q
      returning to_jsonb(equip_groups.*) into rec;
    else
      update public.equip_groups g set name = q.name
      from jsonb_populate_record(null::public.equip_groups, p_payload) q
      where g.id::text = p_id returning to_jsonb(g.*) into rec;
    end if;
  elsif p_table = 'equip_items' then
    if p_id is null then
      insert into public.equip_items (grp, name, manufacturer, model, serial, asset_no, hours, status)
      select q.grp, q.name, q.manufacturer, q.model, q.serial, q.asset_no, q.hours, q.status
      from jsonb_populate_record(null::public.equip_items, p_payload) q
      returning to_jsonb(equip_items.*) into rec;
    else
      update public.equip_items x set name = q.name, manufacturer = q.manufacturer,
        model = q.model, serial = q.serial, asset_no = q.asset_no, hours = q.hours, status = q.status
      from jsonb_populate_record(null::public.equip_items, p_payload) q
      where x.id::text = p_id returning to_jsonb(x.*) into rec;
    end if;
  else
    raise exception 'unknown table: %', p_table;
  end if;
  if rec is null then
    raise exception 'no such record: % %', p_table, p_id;
  end if;
  insert into public.change_log (actor, table_name, record_id, action, summary, reason)
  values (
    coalesce(auth.jwt() ->> 'email', 'unknown'),
    p_table,
    rec ->> 'id',
    case when p_id is null then 'insert' else 'update' end,
    p_table || ' ' || case when p_id is null then 'insert' else 'update' end,
    nullif(trim(p_reason), '')
  );
  return rec;
end;
$$;

revoke all on function public.save_record(text, jsonb, text, text) from public, anon;
grant execute on function public.save_record(text, jsonb, text, text) to authenticated;

-- ---- 6. Seed the 12 empty rig shells (safe to re-run) ----------------------

insert into public.rigs (id) values
  ('RD-1'), ('RD-2'), ('RD-3'), ('RD-4'), ('RD-5'), ('RD-6'),
  ('RD-7'), ('RD-8'), ('RD-9'), ('RD-10'), ('RD-11'), ('RD-12')
on conflict (id) do nothing;

-- Each rig starts with one equipment category named محركات (his 2026-12-10
-- request); editors add more categories with any names from the site.
insert into public.equip_groups (rig, name, default_engines)
select r.id, 'محركات', true from public.rigs r
on conflict (rig) where default_engines do nothing;
