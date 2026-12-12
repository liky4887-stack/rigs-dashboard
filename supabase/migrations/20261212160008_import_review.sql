-- Private review queue. An accepted classification is not publication.
begin;
create table if not exists public.rig_import_review (
 id uuid primary key default gen_random_uuid(),
 archive_digest text not null check(archive_digest ~ '^[0-9a-f]{64}$'),
 archive_name text not null,
 member_sequence integer not null check(member_sequence>0),
 original_path text not null, original_name text not null, source_time_local timestamp,
 member_bytes bigint not null check(member_bytes>=0), content_sha256 text check(content_sha256 ~ '^[0-9a-f]{64}$'),
 state text not null default 'needs_review' check(state in ('needs_review','quarantine','reviewed')),
 hold_reason text, suggested_profile_id uuid references public.asset_profiles(id),
 classification text check(classification in ('template','historical_record','reference','unclassified')),
 approved_profile_id uuid references public.asset_profiles(id), reviewed_by uuid, reviewed_at timestamptz, reason text,
 unique(archive_digest,member_sequence)
);
create index if not exists rig_import_sha on public.rig_import_review(content_sha256);
alter table public.rig_import_review enable row level security;
revoke all on public.rig_import_review from public,anon,authenticated;
grant select on public.rig_import_review to authenticated;
drop policy if exists rig_import_editor_read on public.rig_import_review;
create policy rig_import_editor_read on public.rig_import_review for select to authenticated using(public.is_rig_editor());
create or replace function public.stage_rig_import_member(p_archive_digest text,p_archive_name text,p_sequence integer,p_path text,p_name text,p_time timestamp,p_bytes bigint,p_sha text,p_hold text,p_quarantine boolean)
returns public.rig_import_review language plpgsql security definer set search_path='' as $$
declare r public.rig_import_review;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 if coalesce(length(btrim(p_name)),0) not between 1 and 250 or coalesce(length(btrim(p_path)),0) not between 1 and 2048 or
  coalesce(length(btrim(p_archive_name)),0) not between 1 and 250 or (not coalesce(p_quarantine,false) and p_sha is null) then raise exception 'valid inventory metadata required' using errcode='22023'; end if;
 insert into public.rig_import_review(archive_digest,archive_name,member_sequence,original_path,original_name,source_time_local,member_bytes,content_sha256,state,hold_reason)
 values(p_archive_digest,p_archive_name,p_sequence,p_path,p_name,p_time,p_bytes,p_sha,case when p_quarantine is true then 'quarantine' else 'needs_review' end,p_hold)
 on conflict(archive_digest,member_sequence) do nothing returning * into r;
 if r.id is null then
  select * into r from public.rig_import_review where archive_digest=p_archive_digest and member_sequence=p_sequence;
  if r.original_path is distinct from p_path or r.content_sha256 is distinct from p_sha then raise exception 'existing inventory row differs' using errcode='22023'; end if;
 else perform public.rig_append_audit('rig_import_review',r.id::text,'stage',p_hold,jsonb_build_object('digest',p_archive_digest,'member',p_sequence));
 end if;
 return r;
end $$;
create or replace function public.review_rig_import_member(p_row uuid,p_asset uuid,p_kind text,p_reason text)
returns public.rig_import_review language plpgsql security definer set search_path='' as $$
declare r public.rig_import_review;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 if p_asset is null or p_kind is null or p_kind not in ('template','historical_record','reference') or coalesce(length(btrim(p_reason)),0) not between 1 and 2000 then
  raise exception 'explicit link, classification and evidence required' using errcode='22023'; end if;
 perform public.rig_lock_active_profile(p_asset);
 update public.rig_import_review set state='reviewed',approved_profile_id=p_asset,classification=p_kind,reviewed_by=auth.uid(),reviewed_at=statement_timestamp(),reason=btrim(p_reason)
 where id=p_row and state='needs_review' returning * into r;
 if r.id is null then raise exception 'row unavailable for review' using errcode='55000'; end if;
 perform public.rig_append_audit('rig_import_review',r.id::text,'review',p_reason,jsonb_build_object('classification',p_kind,'profile',p_asset));return r;
end $$;
revoke all on function public.stage_rig_import_member(text,text,integer,text,text,timestamp,bigint,text,text,boolean),public.review_rig_import_member(uuid,uuid,text,text) from public,anon;
grant execute on function public.stage_rig_import_member(text,text,integer,text,text,timestamp,bigint,text,text,boolean),public.review_rig_import_member(uuid,uuid,text,text) to authenticated;
commit;
