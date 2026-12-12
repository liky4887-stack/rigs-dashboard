-- Keep existing table RLS; browse by stable cursor without an API row cap.
begin;
create or replace function public.technical_library_page(p_profile uuid,p_category text,p_search text default '',p_after uuid default null)
returns setof public.technical_documents language sql stable security invoker set search_path='' as $$
 select d.* from public.technical_document_assets a join public.technical_documents d on d.id=a.document_id
 where a.profile_id=p_profile and d.category=p_category and d.archived_at is null and (p_after is null or d.id>p_after)
 and (coalesce(btrim(p_search),'')='' or position(lower(left(btrim(p_search),250)) in lower(concat_ws(' ',d.title,d.document_number,d.manufacturer,d.model,d.language)))>0)
 order by d.id limit 21
$$;
create index if not exists tech_document_versions_page on public.technical_document_versions(document_id,created_at desc,id desc);
create or replace function public.technical_version_page(p_document uuid,p_date timestamptz default null,p_after uuid default null)
returns setof public.technical_document_versions language sql stable security invoker set search_path='' as $$
 select v.* from public.technical_document_versions v join public.technical_documents d on d.id=v.document_id
 where d.id=p_document and d.archived_at is null
 and ((p_date is null and p_after is null) or (v.created_at,v.id)<(p_date,p_after))
 order by v.created_at desc,v.id desc limit 21
$$;
revoke all on function public.technical_library_page(uuid,text,text,uuid),public.technical_version_page(uuid,timestamptz,uuid) from public,anon;
grant execute on function public.technical_library_page(uuid,text,text,uuid),public.technical_version_page(uuid,timestamptz,uuid) to authenticated;
commit;
