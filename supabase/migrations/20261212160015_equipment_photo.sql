-- A profile photo references an independently verified, already linked image.
-- Changing this selection never deletes or duplicates the original object.
begin;
alter table public.asset_profiles add column if not exists photo_version_id uuid references public.technical_document_versions(id);
create or replace function public.set_equipment_photo(p_profile uuid,p_version uuid,p_expected uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare prev uuid;
begin
 if auth.uid() is null or not public.is_rig_editor() then raise exception 'not an editor' using errcode='42501';end if;
 if length(p_reason)>2000 then raise exception 'reason too long' using errcode='22023';end if;
 perform public.rig_lock_active_profile(p_profile);
 select photo_version_id into prev from public.asset_profiles where id=p_profile for update;
 if prev is distinct from p_expected then raise exception 'photo changed, reload' using errcode='40001';end if;
 if p_version is not null and not exists(select 1 from public.technical_document_versions v join public.technical_documents d on d.id=v.document_id join public.technical_document_assets a on a.document_id=d.id where v.id=p_version and a.profile_id=p_profile and d.archived_at is null and v.state in ('current','superseded') and v.mime_type in ('image/jpeg','image/png')) then
  raise exception 'verified image linked to this equipment required' using errcode='22023';end if;
 if prev is not distinct from p_version then return;end if;
 update public.asset_profiles set photo_version_id=p_version,version=version+1,updated_at=statement_timestamp() where id=p_profile;
 perform public.rig_append_audit('asset_profiles',p_profile::text,'update',nullif(btrim(p_reason),''),jsonb_build_object('before_photo',prev,'after_photo',p_version));
end $$;
revoke all on function public.set_equipment_photo(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.set_equipment_photo(uuid,uuid,uuid,text) to authenticated;
commit;
