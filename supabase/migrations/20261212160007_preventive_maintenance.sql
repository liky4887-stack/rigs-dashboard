-- Isolated test first. References carry the approved procedure identifier;
-- no real maintenance task, interval, reading, staff account or signature is seeded.
begin;
create table if not exists public.pm_templates (
 id uuid primary key default gen_random_uuid(), profile_id uuid not null references public.asset_profiles(id),
 template_code text not null, revision integer not null check(revision>0), title text not null,
 approved_reference text not null, original_version_id uuid references public.technical_document_versions(id),
 source_definition jsonb not null, author_id uuid not null, created_at timestamptz not null default statement_timestamp(),
 unique(profile_id,template_code,revision)
);
create table if not exists public.pm_schedules (
 id uuid primary key default gen_random_uuid(), template_id uuid not null references public.pm_templates(id),
 task text not null, description text, due_date date, due_hours numeric check(due_hours >= 0 and due_hours <= 1000000000000),
 due_soon_days integer check(due_soon_days between 0 and 366), due_soon_hours numeric check(due_soon_hours >= 0 and due_soon_hours < 'Infinity'::numeric),
 interval_days integer check(interval_days>0), interval_months integer check(interval_months>0),
 interval_hours numeric check(interval_hours>0 and interval_hours < 'Infinity'::numeric),
 trigger_mode text not null check(trigger_mode in ('any','all')),
 approved_reference text not null, last_service_date date,last_service_hours numeric check(last_service_hours >=0 and last_service_hours <= 1000000000000),
 lifecycle text not null default 'scheduled' check(lifecycle in ('scheduled','completed','deferred')),
 notes text, created_by uuid not null, created_at timestamptz not null default statement_timestamp(),
 check(num_nonnulls(interval_days,interval_months)<=1),check(num_nonnulls(due_date,due_hours)>0)
);
create table if not exists public.pm_work_orders (
 id uuid primary key default gen_random_uuid(), template_id uuid not null references public.pm_templates(id),
 schedule_id uuid references public.pm_schedules(id), submitted_by uuid not null,
 work_reference text, performed_at timestamptz not null, hours numeric check(hours >= 0 and hours <= 1000000000000),
 state text not null default 'draft' check(state in ('draft','submitted','returned','reviewed','approved')),
 answers jsonb not null default '{}'::jsonb, findings text, repair text, parts text, downtime_minutes integer check(downtime_minutes>=0),
 revision integer not null default 1 check(revision>0), created_at timestamptz not null default statement_timestamp()
);
create table if not exists public.pm_actor_capabilities (
 user_id uuid not null references auth.users(id), capability text not null check(capability in ('review','approve')),
 primary key(user_id,capability)
);
create table if not exists public.pm_approvals (
 id uuid primary key default gen_random_uuid(), work_order_id uuid not null references public.pm_work_orders(id),
 actor_id uuid not null, actor_label text, action text not null check(action in ('submit','return','review','approve')),
 signed_at timestamptz not null default statement_timestamp(), note text, observed_revision integer not null
);
create table if not exists public.maintenance_records (
 id uuid primary key default gen_random_uuid(), work_order_id uuid not null unique references public.pm_work_orders(id),
 profile_id uuid not null references public.asset_profiles(id), closed_at timestamptz not null default statement_timestamp(),
 closed_by uuid not null, closed_by_label text, frozen_order jsonb not null, frozen_template jsonb not null
);
create index if not exists rig_maintenance_profile on public.maintenance_records(profile_id,closed_at desc);

do $$ declare tab text; begin
 foreach tab in array array['pm_templates','pm_schedules','pm_work_orders','pm_actor_capabilities','pm_approvals','maintenance_records'] loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('revoke all on public.%I from public,anon,authenticated',tab);
 end loop;
end $$;
grant select on public.pm_templates,public.pm_schedules,public.pm_work_orders,public.pm_approvals,public.maintenance_records to authenticated;
drop policy if exists pm_template_read on public.pm_templates;
create policy pm_template_read on public.pm_templates for select to authenticated using(exists(select 1 from public.asset_profiles where id=profile_id));
drop policy if exists pm_schedule_read on public.pm_schedules;
create policy pm_schedule_read on public.pm_schedules for select to authenticated using(exists(select 1 from public.pm_templates where id=template_id));
drop policy if exists pm_order_read on public.pm_work_orders;
create policy pm_order_read on public.pm_work_orders for select to authenticated using(exists(select 1 from public.pm_templates where id=template_id));
drop policy if exists pm_approvals_read on public.pm_approvals;
create policy pm_approvals_read on public.pm_approvals for select to authenticated using(exists(select 1 from public.pm_work_orders where id=work_order_id));
drop policy if exists pm_history_read on public.maintenance_records;
create policy pm_history_read on public.maintenance_records for select to authenticated using(exists(select 1 from public.asset_profiles where id=profile_id));

create or replace function public.rig_append_audit(tab text,key_text text,operation text,note text,details jsonb)
returns void language sql security definer set search_path='' as $$
 insert into public.change_log(actor,table_name,record_id,action,summary,reason,diff)
 values(coalesce(auth.jwt()->>'email','unknown'),tab,key_text,operation,tab||' '||operation,note,details)
$$;
revoke all on function public.rig_append_audit(text,text,text,text,jsonb) from public,anon,authenticated;
create or replace function public.rig_lock_active_profile(asset uuid)
returns void language plpgsql security definer set search_path='' as $$
declare a public.asset_profiles;
begin
 select * into a from public.asset_profiles where id=asset;
 if a.equipment_id is not null then perform 1 from public.equipment where id=a.equipment_id for update;
 elsif a.item_id is not null then perform 1 from public.equip_items where id=a.item_id and archived_at is null for update;
 else raise exception 'profile not found' using errcode='P0002'; end if;
 if not found then raise exception 'active profile required' using errcode='P0002'; end if;
end $$;
revoke all on function public.rig_lock_active_profile(uuid) from public,anon,authenticated;

-- Each checklist row carries its original section, item text and optional
-- approved metric metadata; structured version is append-only.
create or replace function public.create_pm_template(p_profile uuid,p_code text,p_title text,p_reference text,p_original uuid,p_definition jsonb)
returns public.pm_templates language plpgsql security definer set search_path='' as $$
declare t public.pm_templates; nxt integer;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 perform public.rig_lock_active_profile(p_profile);
 if coalesce(length(btrim(p_code)),0) not between 1 and 100 or coalesce(length(btrim(p_title)),0) not between 1 and 250 or
  coalesce(length(btrim(p_reference)),0) not between 1 and 2000 or p_definition is null or jsonb_typeof(p_definition)<>'array' then
  raise exception 'template code, title, approved source and items required' using errcode='22023'; end if;
 if jsonb_array_length(p_definition) not between 1 and 250 or octet_length(p_definition::text)>262144 or exists (
  select 1 from jsonb_array_elements(p_definition) e where coalesce(length(btrim(e->>'id')),0) not between 1 and 100
  or coalesce(length(btrim(e->>'section')),0) not between 1 and 250 or coalesce(length(btrim(e->>'label')),0) not between 1 and 4000
  or ((e ? 'unit') and coalesce(length(btrim(e->>'unit')),0) not between 1 and 24)
 ) or (select count(distinct e->>'id') from jsonb_array_elements(p_definition) e)<>jsonb_array_length(p_definition) then
  raise exception 'invalid template checklist' using errcode='22023'; end if;
 if p_original is not null and not exists(select 1 from public.technical_document_versions v join public.technical_document_assets l on l.document_id=v.document_id
     where v.id=p_original and l.profile_id=p_profile and v.state in ('current','superseded')) then raise exception 'verified original not linked to this equipment' using errcode='22023'; end if;
 select coalesce(max(revision),0)+1 into nxt from public.pm_templates where profile_id=p_profile and template_code=btrim(p_code);
 insert into public.pm_templates(profile_id,template_code,revision,title,approved_reference,original_version_id,source_definition,author_id)
 values(p_profile,btrim(p_code),nxt,btrim(p_title),btrim(p_reference),p_original,p_definition,auth.uid()) returning * into t;
 perform public.rig_append_audit('pm_templates',t.id::text,'insert',p_reference,to_jsonb(t));return t;
end $$;

create or replace function public.create_pm_schedule(p_template uuid,p_task text,p_reference text,p_last_date date,p_last_hours numeric,
 p_days integer,p_months integer,p_hours numeric,p_mode text,p_soon_days integer,p_soon_hours numeric,p_description text,p_notes text)
returns public.pm_schedules language plpgsql security definer set search_path='' as $$
declare t public.pm_templates; s public.pm_schedules; next_date date; next_hours numeric;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 select * into t from public.pm_templates where id=p_template;
 perform public.rig_lock_active_profile(t.profile_id);
 if coalesce(length(btrim(p_task)),0) not between 1 and 250 or coalesce(length(btrim(p_reference)),0) not between 1 and 2000 or
  num_nonnulls(p_days,p_months)>1 or (num_nonnulls(p_days,p_months)>0 and p_last_date is null) or (p_hours is not null and p_last_hours is null)
  then raise exception 'approved interval and actual baseline required' using errcode='22023'; end if;
 if p_days is not null then next_date:=p_last_date+p_days;
 elsif p_months is not null then next_date:=(p_last_date+make_interval(months=>p_months))::date; end if;
 if p_hours is not null then next_hours:=p_last_hours+p_hours; end if;
 insert into public.pm_schedules(template_id,task,description,due_date,due_hours,due_soon_days,due_soon_hours,interval_days,interval_months,interval_hours,trigger_mode,approved_reference,last_service_date,last_service_hours,notes,created_by)
 values(t.id,btrim(p_task),p_description,next_date,next_hours,p_soon_days,p_soon_hours,p_days,p_months,p_hours,p_mode,btrim(p_reference),p_last_date,p_last_hours,p_notes,auth.uid()) returning * into s;
 perform public.rig_append_audit('pm_schedules',s.id::text,'insert',p_reference,to_jsonb(s));return s;
end $$;

create or replace function public.save_pm_work_order(p_order uuid,p_template uuid,p_schedule uuid,p_revision integer,p_reference text,p_performed_at timestamptz,p_hours numeric,p_answers jsonb,
 p_findings text,p_repair text,p_parts text,p_downtime integer)
returns public.pm_work_orders language plpgsql security definer set search_path='' as $$
declare t public.pm_templates; w public.pm_work_orders;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 select * into t from public.pm_templates where id=p_template;
 perform public.rig_lock_active_profile(t.profile_id);
 if p_answers is null or jsonb_typeof(p_answers)<>'object' or octet_length(p_answers::text)>262144 or exists(
  select 1 from jsonb_object_keys(p_answers) as k(key) where not exists(select 1 from jsonb_array_elements(t.source_definition) as e where e->>'id'=k.key)
 ) or p_performed_at is null or not isfinite(p_performed_at) or p_performed_at>statement_timestamp() or (p_schedule is not null and not exists(
 select 1 from public.pm_schedules s where s.id=p_schedule and s.template_id=t.id)) then raise exception 'invalid work order or checklist values' using errcode='22023'; end if;
 if p_order is null then
  if p_revision is distinct from 0 then raise exception 'invalid initial revision' using errcode='40001'; end if;
  insert into public.pm_work_orders(template_id,schedule_id,submitted_by,work_reference,performed_at,hours,answers,findings,repair,parts,downtime_minutes)
  values(t.id,p_schedule,auth.uid(),p_reference,p_performed_at,p_hours,p_answers,p_findings,p_repair,p_parts,p_downtime) returning * into w;
 else
  update public.pm_work_orders set work_reference=p_reference,performed_at=p_performed_at,hours=p_hours,answers=p_answers,findings=p_findings,repair=p_repair,parts=p_parts,downtime_minutes=p_downtime,revision=revision+1
  where id=p_order and template_id=t.id and schedule_id is not distinct from p_schedule and submitted_by=auth.uid() and revision=p_revision and state in ('draft','returned')
  returning * into w;
  if w.id is null then raise exception 'work order no longer editable at this revision' using errcode='40001'; end if;
 end if;
 perform public.rig_append_audit('pm_work_orders',w.id::text,'save',null,to_jsonb(w));return w;
end $$;
create or replace function public.pm_action_capabilities()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(capability order by capability),'[]'::jsonb) from public.pm_actor_capabilities
 where user_id=auth.uid() and public.is_rig_reader()
$$;
create or replace function public.transition_pm_order(p_order uuid,p_revision integer,p_action text,p_note text)
returns public.pm_work_orders language plpgsql security definer set search_path='' as $$
declare t public.pm_templates; w public.pm_work_orders; actor uuid:=auth.uid(); reviewer uuid; next_state text;
begin
 if actor is null or not public.is_rig_reader() then raise exception 'active account required' using errcode='42501'; end if;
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
revoke all on function public.create_pm_template(uuid,text,text,text,uuid,jsonb),public.create_pm_schedule(uuid,text,text,date,numeric,integer,integer,numeric,text,integer,numeric,text,text),
 public.save_pm_work_order(uuid,uuid,uuid,integer,text,timestamptz,numeric,jsonb,text,text,text,integer),
 public.pm_action_capabilities(),public.transition_pm_order(uuid,integer,text,text) from public,anon;
grant execute on function public.create_pm_template(uuid,text,text,text,uuid,jsonb),public.create_pm_schedule(uuid,text,text,date,numeric,integer,integer,numeric,text,integer,numeric,text,text),
 public.save_pm_work_order(uuid,uuid,uuid,integer,text,timestamptz,numeric,jsonb,text,text,text,integer),
 public.pm_action_capabilities(),public.transition_pm_order(uuid,integer,text,text) to authenticated;
commit;
