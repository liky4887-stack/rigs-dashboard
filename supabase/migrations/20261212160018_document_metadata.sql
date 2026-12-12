-- Audited metadata edits preserve document identity and original object bytes.
begin;
create or replace function public.update_technical_document_metadata(p_profile uuid,p_document uuid,p_expected timestamptz,p_fields jsonb,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare old_doc public.technical_documents; patch public.technical_documents; new_doc public.technical_documents;
begin
 if auth.uid() is null or not public.is_rig_editor() then raise exception 'not an editor' using errcode='42501';end if;
 if jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>16384 or coalesce(length(btrim(p_reason)),0) not between 1 and 2000 then raise exception 'valid metadata and reason required' using errcode='22023';end if;
 if exists(select 1 from jsonb_each(p_fields) f where f.key not in ('title','category','document_number','manufacturer','model','language','notes') or jsonb_typeof(f.value) not in ('string','null')) then raise exception 'invalid metadata field' using errcode='22023';end if;
 perform public.rig_lock_active_profile(p_profile);
 select d.* into old_doc from public.technical_documents d where d.id=p_document and d.archived_at is null and exists(select 1 from public.technical_document_assets a where a.document_id=p_document and a.profile_id=p_profile) for update;
 if not found then raise exception 'active linked document required' using errcode='P0002';end if;
 if p_expected is distinct from old_doc.updated_at then raise exception 'metadata changed, reload' using errcode='40001';end if;
 select * into patch from jsonb_populate_record(old_doc,p_fields);
 if greatest(length(patch.document_number),length(patch.manufacturer),length(patch.model))>250 or length(patch.language)>100 or length(patch.notes)>2000 then raise exception 'document metadata exceeds field limit' using errcode='22023';end if;
 if coalesce(length(btrim(patch.title)),0) not between 1 and 250 or patch.category is null or not exists(select 1 from public.document_categories c where c.id=patch.category) then raise exception 'title and valid category required' using errcode='22023';end if;
 update public.technical_documents set title=btrim(patch.title),category=patch.category,document_number=nullif(btrim(patch.document_number),''),manufacturer=nullif(btrim(patch.manufacturer),''),model=nullif(btrim(patch.model),''),language=nullif(btrim(patch.language),''),notes=nullif(btrim(patch.notes),''),updated_at=statement_timestamp() where id=p_document returning * into new_doc;
 perform public.rig_append_audit('technical_documents',p_document::text,'update',btrim(p_reason),jsonb_build_object('before',to_jsonb(old_doc),'after',to_jsonb(new_doc),'originals_unchanged',true));
end $$;
revoke all on function public.update_technical_document_metadata(uuid,uuid,timestamptz,jsonb,text) from public,anon;
grant execute on function public.update_technical_document_metadata(uuid,uuid,timestamptz,jsonb,text) to authenticated;
commit;
