-- Requires 20261212160001_asset_archive.sql first. Additive: no automatic merges,
-- backfills, asset matching, move, rename or rewrite of either source table.
begin;
create table if not exists public.asset_profiles (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid unique references public.equipment(id),
  item_id uuid unique references public.equip_items(id),
  manufacturer text, model text, serial text, asset_no text,
  notes text, department text, location text,
  installed_on date, commissioned_on date,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  constraint profile_exactly_one_source check (num_nonnulls(equipment_id,item_id)=1),
  constraint profile_existing_item_fields check (item_id is null or num_nonnulls(manufacturer,model,serial,asset_no)=0)
);
alter table public.asset_profiles enable row level security;
revoke all on public.asset_profiles from public, anon, authenticated;
grant select on public.asset_profiles to authenticated;
drop policy if exists asset_profiles_read on public.asset_profiles;
create policy asset_profiles_read on public.asset_profiles for select to authenticated using (
  public.is_rig_reader() and (
    (equipment_id is not null and exists(select 1 from public.equipment e where e.id=equipment_id)) or
    (item_id is not null and exists(select 1 from public.equip_items i where i.id=item_id))
  )
);

-- Explicit nullable patch fields. Stable source is immutable; optimistic version
-- is checked on every write. Membership and actor are derived server-side.
create or replace function public.save_asset_profile(p_source text, p_source_id uuid, p_version integer, p_fields jsonb, p_reason text default null)
returns public.asset_profiles language plpgsql security definer set search_path = '' as $$
declare patched public.asset_profiles; before_row public.asset_profiles; after_row public.asset_profiles;
begin
  if not public.is_rig_editor() or auth.uid() is null then
    raise exception 'not a rig editor' using errcode='42501';
  end if;
  if p_source is null or p_source_id is null or p_version is null or p_version < 0 or p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'invalid profile request' using errcode='22023';
  end if;
  if exists (select 1 from jsonb_each(p_fields) kv where kv.key not in
    ('manufacturer','model','serial','asset_no','notes','department','location','installed_on','commissioned_on')
    or jsonb_typeof(kv.value) not in ('string','null')) then
    raise exception 'invalid profile field' using errcode='22023';
  end if;
  if octet_length(p_fields::text)>16384 or length(p_reason)>2000 then
    raise exception 'profile text too long' using errcode='22023';
  end if;
  if p_source='equipment' then
    perform 1 from public.equipment where id=p_source_id for update;
  elsif p_source='equip_items' then
    if p_fields ?| array['manufacturer','model','serial','asset_no'] then
      raise exception 'edit core categorized item fields on the existing item' using errcode='22023';
    end if;
    perform 1 from public.equip_items where id=p_source_id and archived_at is null for update;
  else
    raise exception 'invalid asset source' using errcode='22023';
  end if;
  if not found then raise exception 'active source not found' using errcode='P0002'; end if;
  select a.* into before_row from public.asset_profiles a where
    (p_source='equipment' and a.equipment_id=p_source_id) or (p_source='equip_items' and a.item_id=p_source_id);
  if coalesce(before_row.version,0)<>p_version then
    raise exception 'profile was changed, reload before saving' using errcode='40001';
  end if;
  select * into patched from jsonb_populate_record(before_row,p_fields);
  if before_row.id is null then
    insert into public.asset_profiles(equipment_id,item_id,manufacturer,model,serial,asset_no,notes,department,location,installed_on,commissioned_on)
    values (case when p_source='equipment' then p_source_id end, case when p_source='equip_items' then p_source_id end,
      patched.manufacturer,patched.model,patched.serial,patched.asset_no,patched.notes,patched.department,patched.location,patched.installed_on,patched.commissioned_on)
    returning * into after_row;
  else
    update public.asset_profiles set manufacturer=patched.manufacturer, model=patched.model, serial=patched.serial, asset_no=patched.asset_no,
      notes=patched.notes,department=patched.department,location=patched.location,installed_on=patched.installed_on, commissioned_on=patched.commissioned_on,
      version=p_version+1,updated_at=statement_timestamp()
    where id=before_row.id returning * into after_row;
  end if;
  insert into public.change_log(actor,table_name,record_id,action,summary,reason,diff)
  values (coalesce(auth.jwt()->>'email','unknown'),'asset_profiles',after_row.id::text,
    case when before_row.id is null then 'insert' else 'update' end,'asset profile saved',nullif(btrim(p_reason),''),
    jsonb_build_object('before',case when before_row.id is not null then to_jsonb(before_row) end,'after',to_jsonb(after_row)));
  return after_row;
end;
$$;
revoke all on function public.save_asset_profile(text,uuid,integer,jsonb,text) from public, anon;
grant execute on function public.save_asset_profile(text,uuid,integer,jsonb,text) to authenticated;
commit;
