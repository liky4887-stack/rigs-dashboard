-- An assessment records an account's evaluation, not independent approval.
-- Installs an empty configuration. Only a separately authorized database
-- administrator may select the existing responsible editor account.
begin;
create table if not exists public.rig_responsible_editor (
 singleton boolean primary key default true check(singleton),
 user_id uuid not null references public.rig_editors(user_id) on delete restrict,
 selected_at timestamptz not null default statement_timestamp()
);
alter table public.rig_responsible_editor enable row level security;
revoke all on public.rig_responsible_editor from public,anon,authenticated;

-- Respect earlier editor memberships until an authorized admin selects the
-- responsible account. Existing memberships still confer read access after selection.
create or replace function public.is_rig_editor()
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.rig_editors e where e.user_id=auth.uid())
   and (not exists(select 1 from public.rig_responsible_editor)
        or exists(select 1 from public.rig_responsible_editor e where e.user_id=auth.uid()))
$$;
create or replace function public.can_assess_rig_maintenance()
returns boolean language sql stable security definer set search_path='' as $$
 select public.is_rig_editor() and exists(select 1 from public.rig_responsible_editor r where r.user_id=auth.uid())
$$;
create table if not exists public.rig_administrator_assessments (
 id uuid primary key default gen_random_uuid(),
 work_order_id uuid not null references public.pm_work_orders(id),
 observed_revision integer not null check(observed_revision>0),
 actor_account_id uuid not null references auth.users(id),
 outcome text not null check(outcome in ('recorded','needs_attention')),
 note text not null check(length(btrim(note)) between 1 and 2000),
 evaluated_at timestamptz not null default statement_timestamp(),
 unique(work_order_id,observed_revision)
);
alter table public.rig_administrator_assessments enable row level security;
revoke all on public.rig_administrator_assessments from public,anon,authenticated;
grant select on public.rig_administrator_assessments to authenticated;
drop policy if exists rig_assessment_read on public.rig_administrator_assessments;
create policy rig_assessment_read on public.rig_administrator_assessments for select to authenticated using(public.is_rig_reader());

create or replace function public.record_rig_administrator_assessment(p_order uuid,p_revision integer,p_outcome text,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare w public.pm_work_orders; t public.pm_templates; a public.rig_administrator_assessments;
begin
 if not public.can_assess_rig_maintenance() then raise exception 'responsible account required' using errcode='42501';end if;
 if p_outcome is null or p_outcome not in ('recorded','needs_attention') or coalesce(length(btrim(p_note)),0) not between 1 and 2000 then raise exception 'valid assessment and note required' using errcode='22023';end if;
 select * into w from public.pm_work_orders where id=p_order;
 select * into t from public.pm_templates where id=w.template_id;
 perform public.rig_lock_active_profile(t.profile_id);
 select * into w from public.pm_work_orders where id=p_order for update;
 if w.submitted_by is distinct from auth.uid() then raise exception 'only own work may be assessed' using errcode='42501';end if;
 if p_revision is distinct from w.revision then raise exception 'work order revision changed' using errcode='40001';end if;
 if w.state not in ('draft','returned','submitted') then raise exception 'independently reviewed or approved work is not eligible' using errcode='55000';end if;
 insert into public.rig_administrator_assessments(work_order_id,observed_revision,actor_account_id,outcome,note)
 values(w.id,w.revision,auth.uid(),p_outcome,btrim(p_note)) returning * into a;
 perform public.rig_append_audit('rig_administrator_assessments',a.id::text,'assess',a.note,to_jsonb(a));
 -- Never issue an approval event, move state, sign as a human, or close a schedule.
end $$;
revoke all on function public.can_assess_rig_maintenance(),public.record_rig_administrator_assessment(uuid,integer,text,text) from public,anon;
grant execute on function public.can_assess_rig_maintenance(),public.record_rig_administrator_assessment(uuid,integer,text,text) to authenticated;
commit;
