-- Read-only report. Unknowns remain explicit; no count is derived from offline
-- guesses, and no production or company fixtures are included in this migration.
begin;
create or replace function public.rig_work_summary(p_rig text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare summary jsonb;
begin
 if not public.is_rig_reader() or auth.uid() is null then raise exception 'not a rig reader' using errcode='42501'; end if;
 if not exists(select 1 from public.rigs where id=p_rig) then raise exception 'rig not found' using errcode='P0002'; end if;
 with legacy as (
  select id from public.equipment where rig=p_rig
 ), category as (
  select x.* from public.equip_items x join public.equip_groups g on g.id=x.grp where g.rig=p_rig and x.archived_at is null
 ), profiles as (
  select a.id from public.asset_profiles a where exists(select 1 from legacy where id=a.equipment_id) or exists(select 1 from category where id=a.item_id)
 ), maintenance as (
  select w.state from public.pm_work_orders w join public.pm_templates t on t.id=w.template_id join profiles a on a.id=t.profile_id
 ), relative_versions as (
  select distinct q.id,q.state from public.technical_document_versions q join public.technical_documents d on d.id=q.document_id
  join public.technical_document_assets a on a.document_id=d.id join profiles p on p.id=a.profile_id where d.archived_at is null
   and (q.state in ('current','superseded') or public.is_rig_editor() or public.is_rig_document_verifier())
 )
 select jsonb_build_object(
  'legacy_assets',(select count(*) from legacy),
  'categorized_assets',(select count(*) from category),
  'profiles',(select count(*) from profiles),
  'status_unrecorded',(select count(*) from category where status is null),
  'identification_incomplete',(select count(*) from category where manufacturer is null or model is null or (serial is null and asset_no is null)),
  'current_documents',(select count(*) from relative_versions where state='current'),
  'staged_documents',case when public.is_rig_editor() or public.is_rig_document_verifier() then (select count(*) from relative_versions where state='staged') else null end,
  'work_for_review',(select count(*) from maintenance where state in ('submitted','reviewed')),
  'work_returned',(select count(*) from maintenance where state='returned'),
  'approved_history',(select count(*) from public.maintenance_records m join profiles p on p.id=m.profile_id)
 ) into summary;
 return summary;
end $$;
revoke all on function public.rig_work_summary(text) from public,anon;
grant execute on function public.rig_work_summary(text) to authenticated;
commit;
