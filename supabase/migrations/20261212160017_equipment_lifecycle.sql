-- Source-bound historical events. An entry documents an event, not a PM approval.
begin;
create table if not exists public.equipment_lifecycle_events (
 id uuid primary key default gen_random_uuid(), profile_id uuid not null references public.asset_profiles(id),
 kind text not null check (kind in ('service','oil','filter','major_repair','overhaul','fault','repair')),
 occurred_on date not null check (isfinite(occurred_on)),
 source_note text not null check (length(btrim(source_note)) between 1 and 500),
 notes text check (length(notes)<=2000),
 entered_by uuid not null references auth.users(id),
 created_at timestamptz not null default statement_timestamp()
);
create index if not exists equipment_lifecycle_profile_date on public.equipment_lifecycle_events(profile_id,occurred_on desc,id desc);
alter table public.equipment_lifecycle_events enable row level security;
revoke all on public.equipment_lifecycle_events from public,anon,authenticated;
grant select on public.equipment_lifecycle_events to authenticated;
drop policy if exists lifecycle_read on public.equipment_lifecycle_events;
create policy lifecycle_read on public.equipment_lifecycle_events for select to authenticated using(exists(select 1 from public.asset_profiles a where a.id=profile_id));
create or replace function public.record_equipment_lifecycle_event(p_profile uuid,p_kind text,p_date date,p_source text,p_notes text)
returns public.equipment_lifecycle_events language plpgsql security definer set search_path='' as $$
declare event public.equipment_lifecycle_events;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not an editor' using errcode='42501'; end if;
 if p_date is null or not isfinite(p_date) or p_date>(statement_timestamp() at time zone 'Africa/Tripoli')::date then raise exception 'historical date required' using errcode='22023'; end if;
 if coalesce(length(btrim(p_source)),0) not between 1 and 500 or length(p_notes)>2000 then raise exception 'source note required' using errcode='22023';end if;
 perform public.rig_lock_active_profile(p_profile);
 insert into public.equipment_lifecycle_events(profile_id,kind,occurred_on,source_note,notes,entered_by)
 values(p_profile,p_kind,p_date,btrim(p_source),nullif(btrim(p_notes),''),auth.uid()) returning * into event;
 perform public.rig_append_audit('equipment_lifecycle_events',event.id::text,'insert',event.source_note,to_jsonb(event));
 return event;
end $$;
revoke all on function public.record_equipment_lifecycle_event(uuid,text,date,text,text) from public,anon;
grant execute on function public.record_equipment_lifecycle_event(uuid,text,date,text,text) to authenticated;
commit;
