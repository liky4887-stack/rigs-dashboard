-- Depends on 20261212160002_equipment_profiles.sql. No legacy hour is reinterpreted
-- as a dated reading. Histories start only when an editor records a source.
begin;
create table if not exists public.operating_meter_readings (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.asset_profiles(id),
  recorded_by uuid not null,
  recorded_at timestamptz not null default statement_timestamp(),
  read_at timestamptz not null,
  hours numeric not null check (hours >= 0 and hours <= 1000000000000),
  reading_source text not null check (length(btrim(reading_source)) between 1 and 500),
  meter_replaced boolean not null default false,
  notes text check (length(notes)<=2000),
  constraint meter_replace_requires_note check (not meter_replaced or coalesce(length(btrim(notes)),0)>0),
  unique(profile_id,read_at)
);
alter table public.operating_meter_readings enable row level security;
revoke all on public.operating_meter_readings from public, anon, authenticated;
grant select on public.operating_meter_readings to authenticated;
drop policy if exists rig_meter_read on public.operating_meter_readings;
create policy rig_meter_read on public.operating_meter_readings for select to authenticated using (
  exists(select 1 from public.asset_profiles a where a.id=profile_id)
);
create or replace function public.record_operating_meter(p_profile_id uuid, p_read_at timestamptz, p_hours numeric, p_reading_source text, p_meter_replaced boolean, p_notes text)
returns public.operating_meter_readings language plpgsql security definer set search_path = '' as $$
declare a public.asset_profiles; prev public.operating_meter_readings; latest public.operating_meter_readings;
begin
  if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
  if p_read_at is null or not isfinite(p_read_at) or p_read_at > statement_timestamp() then raise exception 'reading time invalid' using errcode='22023'; end if;
  select * into a from public.asset_profiles where id=p_profile_id;
  if a.id is null then raise exception 'profile not found' using errcode='P0002'; end if;
  -- Use the same source-row lock as profile writes and archive. It serializes
  -- appending readings and their monotonicity check; no client clock is relied on for audit.
  if a.equipment_id is not null then
    perform 1 from public.equipment where id=a.equipment_id for update;
  else
    perform 1 from public.equip_items where id=a.item_id and archived_at is null for update;
  end if;
  if not found then raise exception 'active equipment not found' using errcode='P0002'; end if;
  select * into prev from public.operating_meter_readings where profile_id=a.id order by read_at desc limit 1;
  if prev.id is not null and p_read_at <= prev.read_at then raise exception 'reading must follow latest reading' using errcode='22023'; end if;
  if prev.id is not null and p_hours < prev.hours and not coalesce(p_meter_replaced,false) then
    raise exception 'hours declined without a meter replacement' using errcode='22023';
  end if;
  insert into public.operating_meter_readings(profile_id,recorded_by,read_at,hours,reading_source,meter_replaced,notes)
  values(a.id, auth.uid(), p_read_at, p_hours, btrim(p_reading_source), coalesce(p_meter_replaced,false),nullif(btrim(p_notes),'')) returning * into latest;
  insert into public.change_log(actor,table_name,record_id,action,summary,diff)
  values(coalesce(auth.jwt()->>'email','unknown'),'operating_meter_readings',latest.id::text,'insert','operating meter reading recorded',to_jsonb(latest));
  return latest;
end;
$$;
revoke all on function public.record_operating_meter(uuid,timestamptz,numeric,text,boolean,text) from public, anon;
grant execute on function public.record_operating_meter(uuid,timestamptz,numeric,text,boolean,text) to authenticated;
commit;
