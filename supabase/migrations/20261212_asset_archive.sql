-- Additive. Apply only after the environment-specific backup/restore gate.
-- Existing rows stay visible, retain their IDs and keep all their links.
begin;
alter table public.equip_items add column if not exists archived_at timestamptz;

-- Keep an archived item immutable through existing edit paths. No direct table
-- writes are granted to app roles; the first transition happens in the RPC.
create or replace function public.rig_keep_archived_asset()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.archived_at is not null then
    raise exception 'archived asset cannot be edited' using errcode = '55000';
  end if;
  return new;
end;
$$;
drop trigger if exists rig_keep_archived_asset on public.equip_items;
create trigger rig_keep_archived_asset before update on public.equip_items
for each row execute function public.rig_keep_archived_asset();

create or replace function public.archive_equipment_item(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  saved_actor text := auth.jwt() ->> 'email';
begin
  if not public.is_rig_editor() or auth.uid() is null then
    raise exception 'not a rig editor' using errcode = '42501';
  end if;
  if nullif(btrim(p_reason), '') is null or length(p_reason) > 2000 then
    raise exception 'archive reason required' using errcode = '22023';
  end if;
  perform pg_catalog.set_config('rig.skip_auto_log', '1', true);
  update public.equip_items set archived_at = statement_timestamp()
  where id = p_id and archived_at is null;
  if not found then
    -- A retry after a lost response is idempotent, not a second audit event.
    if exists (select 1 from public.equip_items where id=p_id and archived_at is not null) then
      return;
    end if;
    raise exception 'asset not found' using errcode = 'P0002';
  end if;
  insert into public.change_log (actor, table_name, record_id, action, summary, reason)
  values (coalesce(saved_actor, 'unknown'), 'equip_items', p_id::text, 'archive', 'equip_items archive', btrim(p_reason));
end;
$$;
revoke all on function public.archive_equipment_item(uuid,text) from public, anon;
grant execute on function public.archive_equipment_item(uuid,text) to authenticated;

-- Hide archived items at the server by default. Administrators remain able to
-- inspect them for accountable recovery; no restore or purge RPC is added.
drop policy if exists equip_items_active_filter on public.equip_items;
create policy equip_items_active_filter on public.equip_items as restrictive for select to authenticated
using (archived_at is null);
commit;
