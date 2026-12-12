-- The browser never chooses maintenance sources by filename alone.
begin;
create or replace function public.verified_asset_reference_page(p_profile uuid,p_search text default '',p_after uuid default null,p_category text default null)
returns table(version_id uuid,document_id uuid,title text,original_name text,revision text,mime_type text)
language sql stable security invoker set search_path='' as $$
 select v.id,d.id,d.title,v.original_name,v.revision,v.mime_type
 from public.technical_document_assets a join public.technical_documents d on d.id=a.document_id and d.archived_at is null
 join public.technical_document_versions v on v.document_id=d.id and v.state in ('current','superseded')
 where a.profile_id=p_profile and (p_category is null or d.category=p_category) and (p_after is null or v.id>p_after)
 and (coalesce(btrim(p_search),'')='' or position(lower(left(btrim(p_search),250)) in lower(concat_ws(' ',d.title,d.document_number,v.original_name,v.revision,v.id::text)))>0)
 order by v.id limit 21
$$;
revoke all on function public.verified_asset_reference_page(uuid,text,uuid,text) from public,anon;
grant execute on function public.verified_asset_reference_page(uuid,text,uuid,text) to authenticated;
create or replace function public.rig_require_active_pm_original()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.original_version_id is not null then
   perform d.id from public.technical_document_versions v join public.technical_documents d on d.id=v.document_id
   join public.technical_document_assets a on a.document_id=d.id and a.profile_id=new.profile_id
   where v.id=new.original_version_id and v.state in ('current','superseded') and d.archived_at is null for update of d;
   if not found then raise exception 'active verified original not linked to this equipment' using errcode='22023';end if;
 end if;
 return new;
end $$;
revoke all on function public.rig_require_active_pm_original() from public,anon,authenticated;
drop trigger if exists rig_require_active_pm_original on public.pm_templates;
create trigger rig_require_active_pm_original before insert on public.pm_templates for each row execute function public.rig_require_active_pm_original();
commit;
