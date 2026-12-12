-- Corrections are independent draft revisions. The originating approval and
-- maintenance record are never changed. A correction goes through the same
-- submit/review/approve gates; completion status on the original schedule is
-- not recalculated by a correction.
begin;
alter table public.pm_work_orders add column if not exists corrects_record_id uuid references public.maintenance_records(id);
alter table public.pm_work_orders add column if not exists correction_reason text;
alter table public.maintenance_records add column if not exists supersedes_record_id uuid references public.maintenance_records(id);
create unique index if not exists pm_one_correction_per_record on public.pm_work_orders(corrects_record_id) where corrects_record_id is not null;

create or replace function public.relate_approved_maintenance_correction()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  select w.corrects_record_id into new.supersedes_record_id from public.pm_work_orders w where w.id=new.work_order_id;
  return new;
end $$;
drop trigger if exists rig_relate_correction on public.maintenance_records;
create trigger rig_relate_correction before insert on public.maintenance_records for each row execute function public.relate_approved_maintenance_correction();

create or replace function public.start_pm_history_correction(p_record uuid,p_reason text)
returns public.pm_work_orders language plpgsql security definer set search_path='' as $$
declare r public.maintenance_records; w public.pm_work_orders; copy public.pm_work_orders;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 if coalesce(length(btrim(p_reason)),0) not between 1 and 2000 then raise exception 'correction reason required' using errcode='22023'; end if;
 select * into r from public.maintenance_records where id=p_record;
 perform public.rig_lock_active_profile(r.profile_id);
 if exists(select 1 from public.pm_work_orders where corrects_record_id=r.id) then raise exception 'this revision already has a correction' using errcode='55000'; end if;
 select * into w from public.pm_work_orders where id=r.work_order_id;
 if w.id is null or w.state<>'approved' then raise exception 'approved maintenance record required' using errcode='22023'; end if;
 insert into public.pm_work_orders(template_id,submitted_by,work_reference,performed_at,hours,answers,findings,repair,parts,downtime_minutes,corrects_record_id,correction_reason)
 values(w.template_id,auth.uid(),w.work_reference,w.performed_at,w.hours,w.answers,w.findings,w.repair,w.parts,w.downtime_minutes,r.id,btrim(p_reason)) returning * into copy;
 perform public.rig_append_audit('pm_work_orders',copy.id::text,'correction',btrim(p_reason),jsonb_build_object('original_record',r.id));
 return copy;
end $$;
revoke all on function public.start_pm_history_correction(uuid,text) from public,anon;
grant execute on function public.start_pm_history_correction(uuid,text) to authenticated;
commit;
