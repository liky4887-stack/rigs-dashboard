-- ============================================================================
-- RIG PLATFORM - ADD-ON: flexible equipment categories (محركات and more)
-- Run ONCE in the Supabase SQL Editor of the rig project, AFTER the base
-- rig-platform-schema.txt has already been run there. Safe to run more than
-- once: everything is "if not exists" / drop-then-create / create-or-replace.
--
-- What this adds:
--   1. equip_groups (named categories per rig) and equip_items (their records).
--   2. The same access rules as every other table: readers read, editors write
--      through save_record only, site/API roles cannot delete.
--   3. save_record learns the two new tables (full replacement, same audited
--      one-transaction behavior). Existing tables and data are untouched.
--   4. Seeds one category named محركات for each existing rig (re-run safe).
-- ============================================================================

begin;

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


alter table public.equip_groups enable row level security;
alter table public.equip_items  enable row level security;

drop policy if exists equip_groups_read on public.equip_groups;
drop policy if exists equip_groups_add  on public.equip_groups;
drop policy if exists equip_groups_edit on public.equip_groups;
drop policy if exists equip_items_read  on public.equip_items;
drop policy if exists equip_items_add   on public.equip_items;
drop policy if exists equip_items_edit  on public.equip_items;

create policy equip_groups_read on public.equip_groups for select to authenticated using (public.is_rig_reader());
create policy equip_items_read  on public.equip_items  for select to authenticated using (public.is_rig_reader());

revoke all on public.equip_groups, public.equip_items from public, anon, authenticated;
grant select on public.equip_groups, public.equip_items to anon, authenticated;

drop trigger if exists log_equip_groups on public.equip_groups;
drop trigger if exists log_equip_items  on public.equip_items;
create trigger log_equip_groups after insert or update on public.equip_groups for each row execute function public.log_rig_change();
create trigger log_equip_items  after insert or update on public.equip_items  for each row execute function public.log_rig_change();

drop trigger if exists touch_equip_groups on public.equip_groups;
drop trigger if exists touch_equip_items  on public.equip_items;
create trigger touch_equip_groups before update on public.equip_groups for each row execute function public.touch_updated_at();
create trigger touch_equip_items  before update on public.equip_items  for each row execute function public.touch_updated_at();

-- save_record gains the two new tables. This is the SAME function body as in
-- the updated schema.sql, so a fresh install and a migrated install agree.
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

-- One category named محركات per existing rig (re-run safe).
insert into public.equip_groups (rig, name, default_engines)
select r.id, 'محركات', true from public.rigs r
on conflict (rig) where default_engines do nothing;

commit;
