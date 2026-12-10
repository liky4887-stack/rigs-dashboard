-- Only approved editors can delete individual section records. No direct DELETE
-- grants, no delete for rig shells, memberships or audit history, and no cascade.
-- FK constraints require deleting an equipment item's children first.
begin;
create or replace function public.delete_record(p_table text, p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare deleted_id uuid;
begin
  if not public.is_rig_editor() then raise exception 'not a rig editor' using errcode = '42501'; end if;
  if p_table is null or p_table not in ('equipment','manuals','parts','sheets','sched','crew','mr') then
    raise exception 'unsupported section' using errcode = '22023';
  end if;
  execute format('delete from public.%I where id = $1 returning id', p_table) into deleted_id using p_id;
  if deleted_id is null then raise exception 'record not found' using errcode = 'P0002'; end if;
  insert into public.change_log (actor, table_name, record_id, action, summary, reason)
    values (coalesce(auth.jwt() ->> 'email','unknown'), p_table, deleted_id::text, 'delete', p_table || ' delete', nullif(btrim(p_reason),''));
end;
$$;
revoke all on function public.delete_record(text,uuid,text) from public, anon;
grant execute on function public.delete_record(text,uuid,text) to authenticated;
commit;
