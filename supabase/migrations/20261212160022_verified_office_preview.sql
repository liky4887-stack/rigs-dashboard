-- A rendition is another independently verified original, never a replacement.
-- Real conversions are performed by authorized staff in company-controlled tooling.
begin;
create table if not exists public.technical_office_previews (
 office_version_id uuid primary key references public.technical_document_versions(id),
 pdf_version_id uuid not null unique references public.technical_document_versions(id),
 profile_id uuid not null references public.asset_profiles(id),
 nominated_by uuid not null,
 review_evidence text not null check(length(btrim(review_evidence)) between 1 and 2000),
 nominated_at timestamptz not null default statement_timestamp(),
 reviewed_by uuid, review_note text, reviewed_at timestamptz,
 check(office_version_id<>pdf_version_id),
 check(num_nonnulls(reviewed_by,review_note,reviewed_at) in (0,3)),
 check(reviewed_by is null or reviewed_by<>nominated_by)
);
alter table public.technical_office_previews enable row level security;
revoke all on public.technical_office_previews from public,anon,authenticated;
grant select on public.technical_office_previews to authenticated;
drop policy if exists rig_read_office_previews on public.technical_office_previews;
create policy rig_read_office_previews on public.technical_office_previews for select to authenticated using(
 (reviewed_by is not null or public.is_rig_editor() or public.is_rig_document_verifier())
 and exists(select 1 from public.technical_document_versions where id=office_version_id)
 and exists(select 1 from public.technical_document_versions where id=pdf_version_id)
);
create or replace function public.rig_check_office_rendition(p_profile uuid,p_office uuid,p_pdf uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.rig_lock_active_profile(p_profile);
 perform 1 from public.technical_documents d where d.id in(select v.document_id from public.technical_document_versions v where v.id in(p_office,p_pdf)) order by d.id for update;
 if not exists(select 1 from public.technical_document_versions o join public.technical_documents od on od.id=o.document_id and od.archived_at is null
 join public.technical_document_assets oa on oa.document_id=od.id and oa.profile_id=p_profile
 join public.technical_document_versions p on p.id=p_pdf and p.mime_type='application/pdf' and p.state in ('current','superseded')
 join public.technical_documents pd on pd.id=p.document_id and pd.archived_at is null and pd.id<>od.id
 join public.technical_document_assets pa on pa.document_id=pd.id and pa.profile_id=p_profile
 where o.id=p_office and o.state in ('current','superseded') and o.mime_type in ('application/msword','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) then
  raise exception 'two verified originals linked to the same active equipment are required' using errcode='22023';
 end if;
end $$;
revoke all on function public.rig_check_office_rendition(uuid,uuid,uuid) from public,anon,authenticated;
create or replace function public.nominate_technical_office_preview(p_profile uuid,p_office uuid,p_pdf uuid,p_evidence text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_rig_editor() then raise exception 'editor required' using errcode='42501';end if;
 if coalesce(length(btrim(p_evidence)),0) not between 1 and 2000 then raise exception 'rendition provenance required' using errcode='22023';end if;
 perform public.rig_check_office_rendition(p_profile,p_office,p_pdf);
 insert into public.technical_office_previews(office_version_id,pdf_version_id,profile_id,nominated_by,review_evidence) values(p_office,p_pdf,p_profile,auth.uid(),btrim(p_evidence));
 perform public.rig_append_audit('technical_office_previews',p_office::text,'nominate',btrim(p_evidence),jsonb_build_object('pdf_version',p_pdf,'profile',p_profile));
end $$;
create or replace function public.approve_technical_office_preview(p_office uuid,p_expected_pdf uuid,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare r public.technical_office_previews;
begin
 if auth.uid() is null or not public.is_rig_document_verifier() then raise exception 'independent reviewer required' using errcode='42501';end if;
 if coalesce(length(btrim(p_note)),0) not between 1 and 2000 then raise exception 'visual comparison note required' using errcode='22023';end if;
 select * into r from public.technical_office_previews where office_version_id=p_office and pdf_version_id=p_expected_pdf;
 if not found or r.nominated_by=auth.uid() then raise exception 'independent reviewer required' using errcode='42501';end if;
 perform public.rig_check_office_rendition(r.profile_id,r.office_version_id,r.pdf_version_id);
 update public.technical_office_previews set reviewed_by=auth.uid(),review_note=btrim(p_note),reviewed_at=statement_timestamp() where office_version_id=p_office and pdf_version_id=p_expected_pdf and reviewed_by is null;
 if not found then raise exception 'rendition no longer pending' using errcode='40001';end if;
 perform public.rig_append_audit('technical_office_previews',p_office::text,'verify',btrim(p_note),jsonb_build_object('pdf_version',p_expected_pdf));
end $$;
create or replace function public.technical_office_preview_for(p_office uuid)
returns table(pdf_version_id uuid,reviewed boolean, review_evidence text,original_name text,mime_type text,object_key text,object_bytes bigint,content_sha256 text)
language sql stable security invoker set search_path='' as $$
 select p.id,l.reviewed_by is not null,case when public.is_rig_editor() or public.is_rig_document_verifier() then l.review_evidence else null end,
 p.original_name,p.mime_type,p.object_key,p.object_bytes,p.content_sha256
 from public.technical_office_previews l
 join public.technical_document_versions p on p.id=l.pdf_version_id and p.state in ('current','superseded')
 join public.technical_documents d on d.id=p.document_id and d.archived_at is null
 join public.technical_document_versions o on o.id=l.office_version_id and o.state in ('current','superseded')
 join public.technical_documents od on od.id=o.document_id and od.archived_at is null
 where l.office_version_id=p_office
$$;
revoke all on function public.nominate_technical_office_preview(uuid,uuid,uuid,text),public.approve_technical_office_preview(uuid,uuid,text),public.technical_office_preview_for(uuid) from public,anon;
grant execute on function public.nominate_technical_office_preview(uuid,uuid,uuid,text),public.approve_technical_office_preview(uuid,uuid,text),public.technical_office_preview_for(uuid) to authenticated;
commit;
