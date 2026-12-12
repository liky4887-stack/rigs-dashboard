-- Explicit editor-only technical reference sharing with a selected asset.
begin;
create or replace function public.technical_document_link_targets(p_document uuid,p_source uuid,p_rig text,p_after uuid default null)
returns table(profile_id uuid, source_id uuid, asset_name text, category_name text, serial text, asset_no text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_rig_editor() then raise exception 'not an editor' using errcode='42501';end if;
 if p_rig is null or not exists(select 1 from public.rigs r where r.id=p_rig) or not exists(select 1 from public.technical_document_assets l join public.technical_documents d on d.id=l.document_id where l.profile_id=p_source and d.id=p_document and d.archived_at is null and public.rig_has_verified_document(d.id)) then raise exception 'valid source, rig and verified document required' using errcode='22023';end if;
 return query select a.id,coalesce(e.id,i.id),coalesce(e.name,i.name),g.name,coalesce(i.serial,a.serial),coalesce(i.asset_no,a.asset_no)
 from public.asset_profiles a left join public.equipment e on e.id=a.equipment_id left join public.equip_items i on i.id=a.item_id and i.archived_at is null
 left join public.equip_groups g on g.id=i.grp
 where coalesce(e.rig,g.rig)=p_rig and (p_after is null or a.id>p_after)
 and not exists(select 1 from public.technical_document_assets links where links.document_id=p_document and links.profile_id=a.id)
 order by a.id limit 26;
end $$;
create or replace function public.link_technical_document(p_document uuid,p_existing_profile uuid,p_target_profile uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_rig_editor() then raise exception 'not an editor' using errcode='42501';end if;
 if p_existing_profile is null or p_target_profile is null or p_existing_profile=p_target_profile or coalesce(length(btrim(p_reason)),0) not between 1 and 2000 then raise exception 'two assets and link reason required' using errcode='22023';end if;
 perform public.rig_lock_active_profile(least(p_existing_profile,p_target_profile));
 perform public.rig_lock_active_profile(greatest(p_existing_profile,p_target_profile));
 perform 1 from public.technical_documents where id=p_document and archived_at is null for update;
 if not found or not public.rig_has_verified_document(p_document) or not exists(select 1 from public.technical_document_assets where document_id=p_document and profile_id=p_existing_profile) then
   raise exception 'verified source link required' using errcode='22023';
 end if;
 insert into public.technical_document_assets(document_id,profile_id,linked_by) values(p_document,p_target_profile,auth.uid()) on conflict do nothing;
 if found then perform public.rig_append_audit('technical_document_assets',p_document::text,'link',btrim(p_reason),jsonb_build_object('source_profile',p_existing_profile,'target_profile',p_target_profile));end if;
end $$;
create or replace function public.link_technical_document_at_rig(p_document uuid,p_existing_profile uuid,p_target_profile uuid,p_expected_rig text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare current_rig text;
begin
 if auth.uid() is null or not public.is_rig_editor() then raise exception 'not an editor' using errcode='42501';end if;
 if p_expected_rig is null or p_existing_profile is null or p_target_profile is null or p_existing_profile=p_target_profile then raise exception 'valid target required' using errcode='22023';end if;
 perform public.rig_lock_active_profile(least(p_existing_profile,p_target_profile));
 perform public.rig_lock_active_profile(greatest(p_existing_profile,p_target_profile));
 select coalesce(e.rig,g.rig) into current_rig from public.asset_profiles a left join public.equipment e on e.id=a.equipment_id left join public.equip_items i on i.id=a.item_id left join public.equip_groups g on g.id=i.grp where a.id=p_target_profile;
 if current_rig is distinct from p_expected_rig then raise exception 'target rig changed' using errcode='40001';end if;
 perform public.link_technical_document(p_document,p_existing_profile,p_target_profile,p_reason);
end $$;
revoke all on function public.link_technical_document_at_rig(uuid,uuid,uuid,text,text) from public,anon;
grant execute on function public.link_technical_document_at_rig(uuid,uuid,uuid,text,text) to authenticated;
revoke all on function public.technical_document_link_targets(uuid,uuid,text,uuid),public.link_technical_document(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.technical_document_link_targets(uuid,uuid,text,uuid),public.link_technical_document(uuid,uuid,uuid,text) to authenticated;
commit;
