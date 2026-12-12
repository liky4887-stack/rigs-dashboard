-- Depends on equipment profiles. Components refer to existing profiles, not copies.
begin;
create table if not exists public.equipment_components (
  component_id uuid primary key references public.asset_profiles(id),
  parent_id uuid not null references public.asset_profiles(id),
  linked_by uuid not null,
  linked_at timestamptz not null default statement_timestamp(),
  check (component_id<>parent_id)
);
create index if not exists equipment_components_parent on public.equipment_components(parent_id);
alter table public.equipment_components enable row level security;
revoke all on public.equipment_components from public, anon, authenticated;
grant select on public.equipment_components to authenticated;
drop policy if exists components_read on public.equipment_components;
create policy components_read on public.equipment_components for select to authenticated using (
 exists(select 1 from public.asset_profiles where id=component_id) and exists(select 1 from public.asset_profiles where id=parent_id)
);
create or replace function public.link_equipment_component(p_parent uuid,p_component uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare a public.asset_profiles; b public.asset_profiles; a_rig text; b_rig text; existing_parent uuid;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 if p_parent is null or p_component is null or p_parent=p_component or coalesce(length(btrim(p_reason)),0) not between 1 and 2000 then
   raise exception 'component link requires two different assets and reason' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(81904757);
 select * into a from public.asset_profiles where id=p_parent;
 select * into b from public.asset_profiles where id=p_component;
 if a.equipment_id is not null then select rig into a_rig from public.equipment where id=a.equipment_id for update;
 else select g.rig into a_rig from public.equip_items x join public.equip_groups g on g.id=x.grp where x.id=a.item_id and x.archived_at is null for update of x; end if;
 if b.equipment_id is not null then select rig into b_rig from public.equipment where id=b.equipment_id for update;
 else select g.rig into b_rig from public.equip_items x join public.equip_groups g on g.id=x.grp where x.id=b.item_id and x.archived_at is null for update of x; end if;
 if a_rig is null or b_rig is null or a_rig<>b_rig then raise exception 'two active assets on the same rig required' using errcode='22023'; end if;
 select parent_id into existing_parent from public.equipment_components where component_id=p_component;
 if existing_parent=p_parent then return; end if;
 if existing_parent is not null then raise exception 'component already has a parent' using errcode='55000'; end if;
 if exists (with recursive ancestors(id) as (
   select p_parent union select c.parent_id from public.equipment_components c join ancestors on c.component_id=ancestors.id
 ) select 1 from ancestors where id=p_component) then raise exception 'component cycle' using errcode='22023'; end if;
 insert into public.equipment_components(component_id,parent_id,linked_by) values(p_component,p_parent,auth.uid());
 insert into public.change_log(actor,table_name,record_id,action,summary,reason,diff)
 values(coalesce(auth.jwt()->>'email','unknown'),'equipment_components',p_component::text,'link','component linked',btrim(p_reason),jsonb_build_object('parent',p_parent,'component',p_component));
end;
$$;
revoke all on function public.link_equipment_component(uuid,uuid,text) from public, anon;
grant execute on function public.link_equipment_component(uuid,uuid,text) to authenticated;
commit;
