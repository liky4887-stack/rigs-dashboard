-- Work orders can reference immutable, independently verified versions already
-- linked to the exact asset. Final approval snapshots only links, never bytes.
begin;
create table if not exists public.pm_order_attachments (
 work_order_id uuid not null references public.pm_work_orders(id),
 document_version_id uuid not null references public.technical_document_versions(id),
 kind text not null check(kind in ('photo','attachment')),
 note text, attached_by uuid not null, attached_at timestamptz not null default statement_timestamp(),
 primary key(work_order_id,document_version_id)
);
alter table public.pm_order_attachments enable row level security;
revoke all on public.pm_order_attachments from public,anon,authenticated;
grant select on public.pm_order_attachments to authenticated;
drop policy if exists rig_pm_attachment_read on public.pm_order_attachments;
create policy rig_pm_attachment_read on public.pm_order_attachments for select to authenticated
using(exists(select 1 from public.pm_work_orders w where w.id=work_order_id) and exists(select 1 from public.technical_document_versions v where v.id=document_version_id));
alter table public.maintenance_records add column if not exists frozen_attachments jsonb not null default '[]'::jsonb;

create or replace function public.link_pm_attachment(p_order uuid,p_revision integer,p_version uuid,p_kind text,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare w public.pm_work_orders; t public.pm_templates; d public.technical_documents; v public.technical_document_versions;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 if p_kind is null or p_kind not in ('photo','attachment') or length(p_note)>2000 then raise exception 'invalid attachment parameters' using errcode='22023'; end if;
 select * into w from public.pm_work_orders where id=p_order;
 select * into t from public.pm_templates where id=w.template_id;
 perform public.rig_lock_active_profile(t.profile_id);
 select * into w from public.pm_work_orders where id=p_order for update;
 if w.submitted_by<>auth.uid() or w.state not in ('draft','returned') or w.revision is distinct from p_revision then
   raise exception 'only the technician may amend this draft at the current revision' using errcode='40001';
 end if;
 select * into v from public.technical_document_versions where id=p_version and state in ('current','superseded');
 select * into d from public.technical_documents where id=v.document_id and archived_at is null for update;
 if d.id is null or (p_kind='photo' and v.mime_type not in ('image/png','image/jpeg')) or not exists(
  select 1 from public.technical_document_assets a where a.document_id=d.id and a.profile_id=t.profile_id
 ) then raise exception 'verified original must belong to this exact asset and attachment type' using errcode='22023'; end if;
 insert into public.pm_order_attachments(work_order_id,document_version_id,kind,note,attached_by)
 values(w.id,v.id,p_kind,nullif(btrim(p_note),''),auth.uid()) on conflict do nothing;
 if found then
  update public.pm_work_orders set revision=revision+1 where id=w.id;
  perform public.rig_append_audit('pm_work_orders',w.id::text,'attach',p_note,jsonb_build_object('document_version',v.id,'kind',p_kind));
 end if;
end $$;
revoke all on function public.link_pm_attachment(uuid,integer,uuid,text,text) from public,anon;
grant execute on function public.link_pm_attachment(uuid,integer,uuid,text,text) to authenticated;

create or replace function public.freeze_pm_attachment_references()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 select coalesce(jsonb_agg(jsonb_build_object('version_id',v.id,'original_name',v.original_name,'sha256',v.content_sha256,
   'kind',s.kind,'note',s.note,'attached_at',s.attached_at,'attached_by',s.attached_by) order by s.attached_at,v.id),'[]'::jsonb)
 into new.frozen_attachments from public.pm_order_attachments s join public.technical_document_versions v on v.id=s.document_version_id
 where s.work_order_id=new.work_order_id;
 return new;
end $$;
drop trigger if exists rig_freeze_pm_attachments on public.maintenance_records;
create trigger rig_freeze_pm_attachments before insert on public.maintenance_records for each row execute function public.freeze_pm_attachment_references();

-- A superseding draft inherits the previous frozen references intact. It does
-- not silently replace or drop the originals.
create or replace function public.copy_pm_correction_attachments()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.corrects_record_id is not null then
  insert into public.pm_order_attachments(work_order_id,document_version_id,kind,note,attached_by,attached_at)
  select new.id,s.document_version_id,s.kind,s.note,s.attached_by,s.attached_at
  from public.maintenance_records r join public.pm_order_attachments s on s.work_order_id=r.work_order_id where r.id=new.corrects_record_id;
 end if;
 return new;
end $$;
drop trigger if exists rig_copy_pm_correction_attachments on public.pm_work_orders;
create trigger rig_copy_pm_correction_attachments after insert on public.pm_work_orders for each row execute function public.copy_pm_correction_attachments();
commit;
