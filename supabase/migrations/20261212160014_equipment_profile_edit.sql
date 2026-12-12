-- Edit a single stable source and its profile atomically. No record moves,
-- backfills, default readings, category guesses, or duplicate assets.
begin;
alter table public.asset_profiles add column if not exists legacy_status text check (legacy_status is null or (legacy_status in ('Operating','Standby','Maintenance','Moving') and item_id is null));
create or replace function public.equipment_edit_snapshot(p_source text,p_id uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare item jsonb; info public.asset_profiles; home text;
begin
 if auth.uid() is null or not public.is_rig_reader() then raise exception 'not a reader' using errcode='42501'; end if;
 if p_source='equipment' then
  select to_jsonb(e),e.rig into item,home from public.equipment e where e.id=p_id;
  select * into info from public.asset_profiles a where a.equipment_id=p_id;
 elsif p_source='equip_items' then
  select to_jsonb(e),g.rig into item,home from public.equip_items e join public.equip_groups g on g.id=e.grp where e.id=p_id and e.archived_at is null;
  select * into info from public.asset_profiles a where a.item_id=p_id;
 end if;
 if item is null then raise exception 'active source not found' using errcode='P0002';end if;
 return jsonb_build_object('source',item,'profile',case when info.id is null then null else to_jsonb(info) end,'rig',home);
end $$;
create or replace function public.save_equipment_profile_edit(p_source text,p_id uuid,p_updated_at timestamptz,p_version integer,p_core jsonb,p_profile jsonb,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous jsonb; saved public.asset_profiles; patch jsonb; new_status text; stmt_version timestamptz;
begin
 if auth.uid() is null or not public.is_rig_editor() then raise exception 'not an editor' using errcode='42501';end if;
 if p_source is null or p_source not in ('equip_items','equipment') or p_id is null or p_updated_at is null or p_version is null or p_version<0 or
  jsonb_typeof(p_core) is distinct from 'object' or jsonb_typeof(p_profile) is distinct from 'object' or
  not (p_core ?& array['name','manufacturer','model','serial','asset_no','status']) or
  coalesce(length(btrim(p_core->>'name')),0) not between 1 and 250 or length(p_reason)>2000 or octet_length(p_core::text)>4000 or octet_length(p_profile::text)>16384 or
  exists(select 1 from jsonb_each(p_core) x where x.key not in ('name','manufacturer','model','serial','asset_no','status') or jsonb_typeof(x.value) not in ('string','null')) or
  exists(select 1 from jsonb_each(p_profile) x where x.key not in ('department','location','installed_on','commissioned_on','notes')) then
  raise exception 'invalid equipment input' using errcode='22023';end if;
 new_status:=p_core->>'status';
 if new_status is not null and new_status not in ('Operating','Standby','Maintenance','Moving') then raise exception 'unknown status' using errcode='22023';end if;
 if p_source='equipment' then select e.updated_at into stmt_version from public.equipment e where e.id=p_id for update;
 else select e.updated_at into stmt_version from public.equip_items e where e.id=p_id and e.archived_at is null for update;end if;
 if not found then raise exception 'active source not found' using errcode='P0002';end if;
 if stmt_version is distinct from p_updated_at then raise exception 'source changed, reload' using errcode='40001';end if;
 previous:=public.equipment_edit_snapshot(p_source,p_id);
 if p_source='equipment' then
  patch:=p_profile||(p_core-'name'-'status');
  saved:=public.save_asset_profile(p_source,p_id,p_version,patch,p_reason);
  update public.asset_profiles set legacy_status=new_status where id=saved.id;
  update public.equipment set name=btrim(p_core->>'name') where id=p_id;
 else
  saved:=public.save_asset_profile(p_source,p_id,p_version,p_profile,p_reason);
  update public.equip_items set name=btrim(p_core->>'name'),manufacturer=p_core->>'manufacturer',model=p_core->>'model',serial=p_core->>'serial',asset_no=p_core->>'asset_no',status=new_status where id=p_id;
 end if;
 perform public.rig_append_audit(p_source,p_id::text,'update',nullif(btrim(p_reason),''),jsonb_build_object('before',previous,'after',public.equipment_edit_snapshot(p_source,p_id)));
 return public.equipment_edit_snapshot(p_source,p_id);
end $$;
revoke all on function public.equipment_edit_snapshot(text,uuid),public.save_equipment_profile_edit(text,uuid,timestamptz,integer,jsonb,jsonb,text) from public,anon;
grant execute on function public.equipment_edit_snapshot(text,uuid),public.save_equipment_profile_edit(text,uuid,timestamptz,integer,jsonb,jsonb,text) to authenticated;
commit;
