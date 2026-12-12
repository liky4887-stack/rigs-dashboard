-- Catalog compatibility only. Does not calculate inventory counts or balances.
begin;
create table if not exists public.spare_parts_catalog (
 id uuid primary key default gen_random_uuid(), name text not null check(length(btrim(name)) between 1 and 250),
 part_number text, oem_part_number text, manufacturer text, model text, description text, notes text,
 created_by uuid not null, created_at timestamptz not null default statement_timestamp()
);
create table if not exists public.spare_part_compatibility (
 part_id uuid not null references public.spare_parts_catalog(id), profile_id uuid not null references public.asset_profiles(id),
 evidence text not null check(length(btrim(evidence)) between 1 and 2000), catalog_document_id uuid references public.technical_documents(id),
 linked_by uuid not null, linked_at timestamptz not null default statement_timestamp(),primary key(part_id,profile_id)
);
create index if not exists spare_parts_by_asset on public.spare_part_compatibility(profile_id,part_id);
alter table public.spare_parts_catalog enable row level security;
alter table public.spare_part_compatibility enable row level security;
revoke all on public.spare_parts_catalog,public.spare_part_compatibility from public,anon,authenticated;
grant select on public.spare_parts_catalog,public.spare_part_compatibility to authenticated;
drop policy if exists rig_spare_catalog_read on public.spare_parts_catalog;
create policy rig_spare_catalog_read on public.spare_parts_catalog for select to authenticated using(public.is_rig_reader());
drop policy if exists rig_spare_links_read on public.spare_part_compatibility;
create policy rig_spare_links_read on public.spare_part_compatibility for select to authenticated using(exists(select 1 from public.asset_profiles where id=profile_id));
create or replace function public.save_rig_spare_part(p_profile uuid,p_part uuid,p_name text,p_number text,p_oem text,p_manufacturer text,p_model text,p_description text,p_notes text,p_evidence text,p_catalog_document uuid)
returns public.spare_parts_catalog language plpgsql security definer set search_path='' as $$
declare p public.spare_parts_catalog;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 perform public.rig_lock_active_profile(p_profile);
 if coalesce(length(btrim(p_evidence)),0) not between 1 and 2000 then raise exception 'compatibility evidence is required' using errcode='22023'; end if;
 if p_catalog_document is not null and not exists(select 1 from public.technical_documents d join public.technical_document_assets a on a.document_id=d.id
  where d.id=p_catalog_document and d.category='parts' and a.profile_id=p_profile and d.archived_at is null and public.rig_has_verified_document(d.id)) then
  raise exception 'verified parts document must belong to the equipment' using errcode='22023';
 end if;
 if p_part is null then
  insert into public.spare_parts_catalog(name,part_number,oem_part_number,manufacturer,model,description,notes,created_by)
  values(btrim(p_name),nullif(btrim(p_number),''),nullif(btrim(p_oem),''),nullif(btrim(p_manufacturer),''),nullif(btrim(p_model),''),nullif(btrim(p_description),''),nullif(btrim(p_notes),''),auth.uid()) returning * into p;
 else select * into p from public.spare_parts_catalog where id=p_part;
  if p.id is null then raise exception 'part not found' using errcode='P0002'; end if;
 end if;
 insert into public.spare_part_compatibility(part_id,profile_id,evidence,catalog_document_id,linked_by)
 values(p.id,p_profile,btrim(p_evidence),p_catalog_document,auth.uid()) on conflict do nothing;
 if found then perform public.rig_append_audit('spare_part_compatibility',p.id::text,'link',p_evidence,jsonb_build_object('profile',p_profile,'catalog_document',p_catalog_document)); end if;
 return p;
end $$;
revoke all on function public.save_rig_spare_part(uuid,uuid,text,text,text,text,text,text,text,text,uuid) from public,anon;
grant execute on function public.save_rig_spare_part(uuid,uuid,text,text,text,text,text,text,text,text,uuid) to authenticated;
commit;
