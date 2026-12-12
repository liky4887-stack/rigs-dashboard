-- Pin a reviewed archive member to the verified original; never publish a staged upload.
begin;
alter table public.rig_import_review
 add column if not exists original_version_id uuid references public.technical_document_versions(id),
 add column if not exists original_linked_by uuid references auth.users(id),
 add column if not exists original_linked_at timestamptz;
create index if not exists rig_import_original_version on public.rig_import_review(original_version_id) where original_version_id is not null;
create or replace function public.link_reviewed_import_original(p_member uuid,p_version uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare r public.rig_import_review; v public.technical_document_versions; d public.technical_documents;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501';end if;
 if coalesce(length(btrim(p_reason)),0) not between 1 and 2000 then raise exception 'documented provenance required' using errcode='22023';end if;
 select * into r from public.rig_import_review where id=p_member;
 if r.state is distinct from 'reviewed' or r.approved_profile_id is null then raise exception 'reviewed archive member required' using errcode='55000';end if;
 perform public.rig_lock_active_profile(r.approved_profile_id);
 select * into r from public.rig_import_review where id=p_member for update;
 if r.original_version_id is not null then
  if r.original_version_id=p_version then return;end if;
  raise exception 'the exact original version is already pinned' using errcode='55000';
 end if;
 select * into v from public.technical_document_versions where id=p_version;
 select * into d from public.technical_documents where id=v.document_id for share;
 select * into v from public.technical_document_versions where id=p_version for share;
 if d.id is null or d.archived_at is not null or v.state not in ('current','superseded') or
   v.content_sha256 is distinct from r.content_sha256 or v.object_bytes is distinct from r.member_bytes or
   v.original_name is distinct from r.original_name or not exists(select 1 from public.technical_document_assets a where a.document_id=d.id and a.profile_id=r.approved_profile_id) then
   raise exception 'verified original must match the reviewed equipment, name, digest and byte count' using errcode='22023';
 end if;
 update public.rig_import_review set original_version_id=v.id, original_linked_by=auth.uid(),original_linked_at=statement_timestamp() where id=r.id;
 perform public.rig_append_audit('rig_import_review',r.id::text,'pin_original',btrim(p_reason),jsonb_build_object('version_id',v.id,'classification',r.classification,'profile_id',r.approved_profile_id,'archive_sha256',r.archive_digest,'member_sequence',r.member_sequence,'content_sha256',v.content_sha256));
end $$;
revoke all on function public.link_reviewed_import_original(uuid,uuid,text) from public,anon;
grant execute on function public.link_reviewed_import_original(uuid,uuid,text) to authenticated;
commit;
