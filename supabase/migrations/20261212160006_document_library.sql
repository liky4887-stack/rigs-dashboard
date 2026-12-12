-- Additive technical library. Storage remains private; original object keys
-- are assigned server-side and never overwritten via the application.
-- Production: owner-run only after backup/restore and policy checks.
begin;
create table if not exists public.document_categories (
 id text primary key check (id in ('maintenance','parts','operation'))
);
insert into public.document_categories values ('maintenance'),('parts'),('operation') on conflict do nothing;
create table if not exists public.technical_documents (
 id uuid primary key default gen_random_uuid(),
 category text not null references public.document_categories(id),
 title text not null check(length(trim(title)) between 1 and 250),
 document_number text, manufacturer text, model text, language text, notes text,
 archived_at timestamptz,
 created_by uuid not null, created_at timestamptz not null default statement_timestamp(),
 updated_at timestamptz not null default statement_timestamp()
);
create table if not exists public.technical_document_versions (
 id uuid primary key default gen_random_uuid(),
 document_id uuid not null references public.technical_documents(id),
 revision text, issue_date date, reason text not null,
 original_name text not null, mime_type text not null, object_bytes bigint not null check(object_bytes between 1 and 52428800),
 content_sha256 text not null check(content_sha256 ~ '^[0-9a-f]{64}$'),
 object_key text not null unique,
 state text not null check(state in ('staged','current','superseded','cancelled')),
 uploaded_by uuid not null, created_at timestamptz not null default statement_timestamp(),
 published_at timestamptz
);
create unique index if not exists tech_docs_current on public.technical_document_versions(document_id) where state='current';
create table if not exists public.technical_document_assets (
 document_id uuid not null references public.technical_documents(id),
 profile_id uuid not null references public.asset_profiles(id),
 linked_at timestamptz not null default statement_timestamp(), linked_by uuid not null,
 primary key(document_id,profile_id)
);
create index if not exists tech_doc_link_profiles on public.technical_document_assets(profile_id,document_id);
create table if not exists public.technical_document_formats (
 extension text primary key, mime_type text not null
);
insert into public.technical_document_formats values
 ('pdf','application/pdf'),('doc','application/msword'),
 ('docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
 ('xls','application/vnd.ms-excel'),('xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
 ('jpeg','image/jpeg'),('jpg','image/jpeg'),('png','image/png') on conflict do nothing;

alter table public.document_categories enable row level security;
alter table public.technical_documents enable row level security;
alter table public.technical_document_formats enable row level security;
alter table public.technical_document_versions enable row level security;
alter table public.technical_document_assets enable row level security;
revoke all on public.document_categories,public.technical_document_formats,public.technical_documents,public.technical_document_versions,public.technical_document_assets from public,anon,authenticated;
grant select on public.document_categories,public.technical_documents,public.technical_document_versions,public.technical_document_assets to authenticated;
drop policy if exists tech_categories_read on public.document_categories;
create policy tech_categories_read on public.document_categories for select to authenticated using(public.is_rig_reader());
drop policy if exists tech_documents_read on public.technical_documents;
create policy tech_documents_read on public.technical_documents for select to authenticated using(public.is_rig_editor() or (public.is_rig_reader() and archived_at is null));
drop policy if exists tech_versions_read on public.technical_document_versions;
create policy tech_versions_read on public.technical_document_versions for select to authenticated using(exists(select 1 from public.technical_documents d where d.id=document_id) and (state in ('current','superseded') or public.is_rig_editor()));
drop policy if exists tech_documents_assets_read on public.technical_document_assets;
create policy tech_documents_assets_read on public.technical_document_assets for select to authenticated using(exists(select 1 from public.technical_documents d where d.id=document_id) and exists(select 1 from public.asset_profiles a where a.id=profile_id));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('rigs-technical-originals','rigs-technical-originals',false,52428800,array(select distinct mime_type from public.technical_document_formats order by mime_type))
on conflict(id) do nothing;
do $$ begin
 if exists(select 1 from storage.buckets where id='rigs-technical-originals' and public) then
  raise exception 'the existing rigs originals bucket is public; stop and review';
 end if;
end $$;
create table if not exists public.rig_document_verifiers(user_id uuid primary key references auth.users(id));
alter table public.rig_document_verifiers enable row level security;
revoke all on public.rig_document_verifiers from public,anon,authenticated;
create or replace function public.is_rig_document_verifier()
returns boolean language sql stable security definer set search_path='' as $$
 select public.is_rig_reader() and exists(select 1 from public.rig_document_verifiers where user_id=auth.uid())
$$;
revoke all on function public.is_rig_document_verifier() from public,anon;
grant execute on function public.is_rig_document_verifier() to authenticated;
create or replace function public.rig_has_verified_document(p_doc uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.is_rig_reader() and exists(select 1 from public.technical_document_versions v where v.document_id=p_doc and v.state in ('current','superseded'))
$$;
revoke all on function public.rig_has_verified_document(uuid) from public,anon;
grant execute on function public.rig_has_verified_document(uuid) to authenticated;
drop policy if exists tech_documents_read on public.technical_documents;
create policy tech_documents_read on public.technical_documents for select to authenticated using(public.is_rig_editor() or (archived_at is null and (public.is_rig_document_verifier() or public.rig_has_verified_document(id))));
drop policy if exists tech_verifier_versions on public.technical_document_versions;
create policy tech_verifier_versions on public.technical_document_versions for select to authenticated using(public.is_rig_document_verifier());
create or replace function public.rig_can_upload_original(path text)
returns boolean language sql stable security definer set search_path='' as $$
 select public.is_rig_editor() and exists(select 1 from public.technical_document_versions v
  join public.technical_documents d on d.id=v.document_id
  where v.object_key=path and v.uploaded_by=auth.uid() and v.state='staged' and d.archived_at is null)
$$;
create or replace function public.rig_can_read_original(path text)
returns boolean language sql stable security definer set search_path='' as $$
 select public.is_rig_reader() and exists(select 1 from public.technical_document_versions v
  join public.technical_documents d on d.id=v.document_id where v.object_key=path and
  (public.is_rig_editor() or (d.archived_at is null and (v.state in ('current','superseded') or (v.state='staged' and public.is_rig_document_verifier())))))
$$;
revoke all on function public.rig_can_upload_original(text),public.rig_can_read_original(text) from public,anon;
grant execute on function public.rig_can_upload_original(text),public.rig_can_read_original(text) to authenticated;
drop policy if exists rigs_doc_object_insert on storage.objects;
create policy rigs_doc_object_insert on storage.objects for insert to authenticated with check(bucket_id='rigs-technical-originals' and public.rig_can_upload_original(name));
drop policy if exists rigs_doc_object_read on storage.objects;
create policy rigs_doc_object_read on storage.objects for select to authenticated using(bucket_id='rigs-technical-originals' and public.rig_can_read_original(name));
-- Restrictive policies prevent another broad Storage policy weakening this bucket.
drop policy if exists rigs_doc_object_insert_boundary on storage.objects;
create policy rigs_doc_object_insert_boundary on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'rigs-technical-originals' or public.rig_can_upload_original(name));
drop policy if exists rigs_doc_object_read_boundary on storage.objects;
create policy rigs_doc_object_read_boundary on storage.objects as restrictive for select to authenticated using(bucket_id<>'rigs-technical-originals' or public.rig_can_read_original(name));
drop policy if exists rigs_doc_object_update_boundary on storage.objects;
create policy rigs_doc_object_update_boundary on storage.objects as restrictive for update to anon,authenticated using(bucket_id<>'rigs-technical-originals') with check(bucket_id<>'rigs-technical-originals');
drop policy if exists rigs_doc_object_delete_boundary on storage.objects;
create policy rigs_doc_object_delete_boundary on storage.objects as restrictive for delete to anon,authenticated using(bucket_id<>'rigs-technical-originals');
drop policy if exists rigs_doc_object_anon_insert_boundary on storage.objects;
create policy rigs_doc_object_anon_insert_boundary on storage.objects as restrictive for insert to anon with check(bucket_id<>'rigs-technical-originals');
drop policy if exists rigs_doc_object_anon_read_boundary on storage.objects;
create policy rigs_doc_object_anon_read_boundary on storage.objects as restrictive for select to anon using(bucket_id<>'rigs-technical-originals');
-- Private verification roles are explicitly assigned; a shared team login
-- must never be assigned this capability. Verification receives an independently
-- computed digest and byte count only after scanning the stored original.
create or replace function public.stage_technical_document(
 p_profile uuid, p_document uuid, p_category text, p_title text, p_doc_number text,
 p_manufacturer text,p_model text,p_language text,p_notes text,p_revision text,p_issue_date date,
 p_reason text,p_original_name text,p_mime text,p_bytes bigint,p_sha text
) returns public.technical_document_versions language plpgsql security definer set search_path='' as $$
declare v public.technical_document_versions; d public.technical_documents; v_id uuid:=gen_random_uuid(); ext text;
 a public.asset_profiles;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 select * into a from public.asset_profiles where id=p_profile;
 if a.equipment_id is not null then perform 1 from public.equipment where id=a.equipment_id for update;
 elsif a.item_id is not null then perform 1 from public.equip_items where id=a.item_id and archived_at is null for update;
 else raise exception 'active asset profile required' using errcode='22023'; end if;
 if not found then raise exception 'active asset profile required' using errcode='22023'; end if;
 ext:=lower(substring(p_original_name from '[.]([^.]+)$'));
 if coalesce(length(btrim(p_original_name)),0) not between 1 and 250 or p_original_name ~ '[[:cntrl:]/\\]' or
    not exists(select 1 from public.technical_document_formats f where f.extension=ext and f.mime_type=p_mime) or
    coalesce(length(btrim(p_reason)),0) not between 1 and 2000 then raise exception 'invalid document name, type, or reason' using errcode='22023'; end if;
 if p_document is null then
  insert into public.technical_documents(category,title,document_number,manufacturer,model,language,notes,created_by)
  values(p_category,btrim(p_title),nullif(btrim(p_doc_number),''),nullif(btrim(p_manufacturer),''),nullif(btrim(p_model),''),
    nullif(btrim(p_language),''),nullif(btrim(p_notes),''),auth.uid()) returning * into d;
  insert into public.technical_document_assets(document_id,profile_id,linked_by) values(d.id,a.id,auth.uid());
 else
  select * into d from public.technical_documents d0 where d0.id=p_document and d0.archived_at is null for update;
  if d.id is null or not exists(select 1 from public.technical_document_assets da where da.document_id=d.id and da.profile_id=a.id) then
    raise exception 'document does not belong to this asset' using errcode='22023';
  end if;
 end if;
 insert into public.technical_document_versions(id,document_id,revision,issue_date,reason,original_name,mime_type,object_bytes,
  content_sha256,object_key,state,uploaded_by)
 values(v_id,d.id,nullif(btrim(p_revision),''),p_issue_date,btrim(p_reason),p_original_name,p_mime,p_bytes,lower(p_sha),
  d.id::text||'/'||v_id::text||'.'||ext,'staged',auth.uid()) returning * into v;
 insert into public.change_log(actor,table_name,record_id,action,summary,reason)
 values(coalesce(auth.jwt()->>'email','unknown'),'technical_document_versions',v.id::text,'stage','original document staged',v.reason);
 return v;
end;
$$;
create or replace function public.verify_technical_document(p_version uuid,p_verified_sha text,p_verified_bytes bigint,p_verification_note text)
returns void language plpgsql security definer set search_path='' as $$
declare v public.technical_document_versions; d public.technical_documents; obj jsonb;
begin
 if not public.is_rig_reader() or not exists(select 1 from public.rig_document_verifiers where user_id=auth.uid()) then
   raise exception 'independent document verifier required' using errcode='42501';
 end if;
 if coalesce(length(btrim(p_verification_note)),0) not between 1 and 2000 then raise exception 'verification note required' using errcode='22023'; end if;
 select * into v from public.technical_document_versions where id=p_version;
 if v.id is null or v.uploaded_by=auth.uid() then raise exception 'independent document verifier required' using errcode='42501'; end if;
 select * into d from public.technical_documents where id=v.document_id and archived_at is null for update;
 select * into v from public.technical_document_versions where id=p_version for update;
 if d.id is null or v.state<>'staged' then raise exception 'original not staged' using errcode='22023'; end if;
 select metadata into obj from storage.objects where bucket_id='rigs-technical-originals' and name=v.object_key;
 if obj is null or obj->>'mimetype' is distinct from v.mime_type or obj->>'size' is distinct from v.object_bytes::text or
    v.content_sha256 is distinct from lower(p_verified_sha) or v.object_bytes is distinct from p_verified_bytes then
   raise exception 'stored original does not match verification' using errcode='22023';
 end if;
 update public.technical_document_versions set state='superseded' where document_id=d.id and state='current';
 update public.technical_document_versions set state='current',published_at=statement_timestamp() where id=v.id;
 update public.technical_documents set updated_at=statement_timestamp() where id=d.id;
 insert into public.change_log(actor,table_name,record_id,action,summary,reason)
 values(coalesce(auth.jwt()->>'email','unknown'),'technical_document_versions',v.id::text,'verify','original document independently verified',btrim(p_verification_note));
end;
$$;
create or replace function public.link_technical_document(p_document uuid,p_existing_profile uuid,p_target_profile uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare src public.asset_profiles; dst public.asset_profiles;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 if coalesce(length(btrim(p_reason)),0) not between 1 and 2000 or p_existing_profile=p_target_profile then
   raise exception 'two assets and link reason required' using errcode='22023';
 end if;
 perform 1 from public.technical_documents where id=p_document and archived_at is null for update;
 if not found or not exists(select 1 from public.technical_document_assets where document_id=p_document and profile_id=p_existing_profile) then
   raise exception 'document does not belong to this asset' using errcode='22023';
 end if;
 select * into src from public.asset_profiles where id=p_existing_profile;
 select * into dst from public.asset_profiles where id=p_target_profile;
 if src.id is null or dst.id is null or (src.item_id is not null and not exists(select 1 from public.equip_items where id=src.item_id and archived_at is null)) or
   (dst.item_id is not null and not exists(select 1 from public.equip_items where id=dst.item_id and archived_at is null)) then
  raise exception 'two active asset profiles required' using errcode='22023';
 end if;
 insert into public.technical_document_assets(document_id,profile_id,linked_by) values(p_document,p_target_profile,auth.uid()) on conflict do nothing;
 if found then insert into public.change_log(actor,table_name,record_id,action,summary,reason,diff)
 values(coalesce(auth.jwt()->>'email','unknown'),'technical_document_assets',p_document::text,'link','document linked to asset',btrim(p_reason),jsonb_build_object('asset',p_target_profile)); end if;
end;
$$;
create or replace function public.archive_technical_document(p_document uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 if coalesce(length(btrim(p_reason)),0) not between 1 and 2000 then raise exception 'archive reason required' using errcode='22023'; end if;
 update public.technical_documents set archived_at=statement_timestamp() where id=p_document and archived_at is null;
 if found then insert into public.change_log(actor,table_name,record_id,action,summary,reason)
 values(coalesce(auth.jwt()->>'email','unknown'),'technical_documents',p_document::text,'archive','document archived, original retained',btrim(p_reason)); end if;
end;
$$;
revoke all on function
 public.stage_technical_document(uuid,uuid,text,text,text,text,text,text,text,text,date,text,text,text,bigint,text),
 public.verify_technical_document(uuid,text,bigint,text),public.link_technical_document(uuid,uuid,uuid,text),public.archive_technical_document(uuid,text)
 from public,anon;
grant execute on function
 public.stage_technical_document(uuid,uuid,text,text,text,text,text,text,text,text,date,text,text,text,bigint,text),
 public.verify_technical_document(uuid,text,bigint,text),public.link_technical_document(uuid,uuid,uuid,text),public.archive_technical_document(uuid,text)
 to authenticated;
commit;
