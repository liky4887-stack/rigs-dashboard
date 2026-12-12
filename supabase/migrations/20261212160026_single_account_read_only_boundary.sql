-- In single-account mode, separate sign-offs are paused, not delegated to the uploader.
-- Keep role rows and all history intact. Before an appointment, existing grants still work.
begin;
create or replace function public.rig_independent_actions_enabled()
returns boolean language sql stable security definer set search_path='' as $$
 select not exists(select 1 from public.rig_responsible_editor)
$$;
revoke all on function public.rig_independent_actions_enabled() from public,anon,authenticated;
create or replace function public.is_rig_document_verifier()
returns boolean language sql stable security definer set search_path='' as $$
 select public.rig_independent_actions_enabled() and public.is_rig_reader()
   and exists(select 1 from public.rig_document_verifiers where user_id=auth.uid())
$$;
create or replace function public.pm_action_capabilities()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(capability order by capability),'[]'::jsonb) from public.pm_actor_capabilities
 where user_id=auth.uid() and public.is_rig_reader() and public.rig_independent_actions_enabled()
$$;
create or replace function public.transition_pm_order(p_order uuid,p_revision integer,p_action text,p_note text)
returns public.pm_work_orders language plpgsql security definer set search_path='' as $$
declare t public.pm_templates; w public.pm_work_orders; actor uuid:=auth.uid(); reviewer uuid; next_state text;
begin
 if actor is null or not public.is_rig_reader() then raise exception 'active account required' using errcode='42501'; end if;
 if p_action is distinct from 'submit' and not public.rig_independent_actions_enabled() then raise exception 'independent actions are paused in single responsible account mode' using errcode='42501'; end if;
 select * into w from public.pm_work_orders where id=p_order;
 select * into t from public.pm_templates where id=w.template_id;
 perform public.rig_lock_active_profile(t.profile_id);
 select * into w from public.pm_work_orders where id=p_order for update;
 if p_revision is distinct from w.revision then raise exception 'work order revision changed' using errcode='40001'; end if;
 if p_action='submit' and w.state in ('draft','returned') and w.submitted_by=actor and public.is_rig_editor() then
  if exists (select 1 from jsonb_array_elements(t.source_definition) e
   cross join lateral (select w.answers->(e->>'id') as a) f
   where coalesce(f.a->>'status','') not in ('done','not_done','n_a','needs_repair') or
   ((f.a->>'status') in ('not_done','needs_repair','n_a') and coalesce(length(btrim(f.a->>'note')),0)=0) or
   ((f.a->>'status')='done' and e ? 'unit' and (coalesce(jsonb_typeof(f.a->'reading'),'')<>'number' or f.a->>'unit' is distinct from e->>'unit'))
  ) then raise exception 'every checklist item requires valid status and documented exceptions/readings' using errcode='22023'; end if;
  next_state:='submitted';
 elsif p_action in ('review','return') and w.state='submitted' and w.submitted_by<>actor and
  exists(select 1 from public.pm_actor_capabilities where user_id=actor and capability='review') then
  if p_action='return' and coalesce(length(btrim(p_note)),0)=0 then raise exception 'return requires reason' using errcode='22023'; end if;
  next_state:=case when p_action='review' then 'reviewed' else 'returned' end;
 elsif p_action='approve' and w.state='reviewed' and w.submitted_by<>actor and
  exists(select 1 from public.pm_actor_capabilities where user_id=actor and capability='approve') then
  select actor_id into reviewer from public.pm_approvals where work_order_id=p_order and action='review' and observed_revision=w.revision-1;
  if reviewer is null or reviewer=actor then raise exception 'independent final reviewer required' using errcode='42501'; end if;
  if w.schedule_id is not null then
   perform 1 from public.pm_schedules where id=w.schedule_id and lifecycle='scheduled' for update;
   if not found then raise exception 'the scheduled occurrence is not open for completion' using errcode='55000'; end if;
  end if;
  if exists(select 1 from jsonb_each(w.answers) q where q.value->>'status' in ('not_done','needs_repair')) then
   raise exception 'unresolved checklist items prevent final approval' using errcode='22023'; end if;
  next_state:='approved';
 else raise exception 'transition not allowed' using errcode='42501'; end if;
 insert into public.pm_approvals(work_order_id,actor_id,actor_label,action,note,observed_revision) values(w.id,actor,auth.jwt()->>'email',p_action,nullif(btrim(p_note),''),w.revision);
 update public.pm_work_orders set state=next_state,revision=revision+1 where id=w.id returning * into w;
 if next_state='approved' then
  insert into public.maintenance_records(work_order_id,profile_id,closed_by,closed_by_label,frozen_order,frozen_template)
  values(w.id,t.profile_id,actor,auth.jwt()->>'email',to_jsonb(w),to_jsonb(t));
  update public.pm_schedules set lifecycle='completed' where id=w.schedule_id;
 end if;
 perform public.rig_append_audit('pm_work_orders',w.id::text,p_action,p_note,jsonb_build_object('state',w.state,'revision',w.revision));
 return w;
end $$;
create or replace function public.verify_technical_document(p_version uuid,p_verified_sha text,p_verified_bytes bigint,p_verification_note text)
returns void language plpgsql security definer set search_path='' as $$
declare v public.technical_document_versions; d public.technical_documents; obj jsonb;
begin
 if not public.is_rig_document_verifier() then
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
commit;
