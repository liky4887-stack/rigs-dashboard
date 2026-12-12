-- Technical definitions carry field names and units only. No manufacturer
-- values, limits, intervals or instructions are seeded.
begin;
create table if not exists public.equipment_spec_definitions (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.equip_groups(id),
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{0,62}$'),
  label_ar text not null check (length(btrim(label_ar)) between 1 and 120),
  label_en text not null check (length(btrim(label_en)) between 1 and 120),
  unit text check (length(unit)<=24),
  value_kind text not null check (value_kind in ('text','number')),
  created_at timestamptz not null default statement_timestamp(),
  unique(category_id,field_key)
);
create table if not exists public.equipment_spec_values (
  definition_id uuid not null references public.equipment_spec_definitions(id),
  item_id uuid not null references public.equip_items(id),
  spec_value jsonb not null check (jsonb_typeof(spec_value) in ('string','number')),
  source_note text not null check (length(btrim(source_note)) between 1 and 500),
  revision integer not null default 1 check (revision>0),
  updated_at timestamptz not null default statement_timestamp(),
  primary key(definition_id,item_id)
);
alter table public.equipment_spec_definitions enable row level security;
alter table public.equipment_spec_values enable row level security;
revoke all on public.equipment_spec_definitions,public.equipment_spec_values from public,anon,authenticated;
grant select on public.equipment_spec_definitions,public.equipment_spec_values to authenticated;
drop policy if exists rig_spec_defs_read on public.equipment_spec_definitions;
create policy rig_spec_defs_read on public.equipment_spec_definitions for select to authenticated using(public.is_rig_reader());
drop policy if exists rig_spec_vals_read on public.equipment_spec_values;
create policy rig_spec_vals_read on public.equipment_spec_values for select to authenticated using(exists(select 1 from public.equip_items where id=item_id));

create or replace function public.add_equipment_spec_definition(p_category uuid,p_key text,p_ar text,p_en text,p_kind text,p_unit text)
returns public.equipment_spec_definitions language plpgsql security definer set search_path='' as $$
declare d public.equipment_spec_definitions;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 insert into public.equipment_spec_definitions(category_id,field_key,label_ar,label_en,value_kind,unit)
 values(p_category,p_key,btrim(p_ar),btrim(p_en),p_kind,nullif(btrim(p_unit),'')) returning * into d;
 insert into public.change_log(actor,table_name,record_id,action,summary,diff)
 values(coalesce(auth.jwt()->>'email','unknown'),'equipment_spec_definitions',d.id::text,'insert','technical definition created',to_jsonb(d));
 return d;
end;
$$;
create or replace function public.save_equipment_spec_value(p_item uuid,p_definition uuid,p_revision integer,p_value jsonb,p_source text)
returns public.equipment_spec_values language plpgsql security definer set search_path='' as $$
declare d public.equipment_spec_definitions; grp_id uuid; old_val public.equipment_spec_values; new_val public.equipment_spec_values;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not a rig editor' using errcode='42501'; end if;
 if p_value is null or octet_length(p_value::text)>4000 or (jsonb_typeof(p_value)='string' and coalesce(length(btrim(p_value #>> '{}')),0)=0) then raise exception 'invalid technical value' using errcode='22023'; end if;
 select grp into grp_id from public.equip_items where id=p_item and archived_at is null for update;
 select * into d from public.equipment_spec_definitions where id=p_definition and category_id=grp_id;
 if d.id is null then raise exception 'definition does not apply to active item' using errcode='22023'; end if;
 if (d.value_kind='number' and jsonb_typeof(p_value)<>'number') or (d.value_kind='text' and jsonb_typeof(p_value)<>'string') then raise exception 'invalid technical value kind' using errcode='22023'; end if;
 select * into old_val from public.equipment_spec_values where definition_id=p_definition and item_id=p_item;
 if p_revision is distinct from coalesce(old_val.revision,0) then raise exception 'specification changed, reload' using errcode='40001'; end if;
 insert into public.equipment_spec_values(definition_id,item_id,spec_value,source_note,revision)
 values(p_definition,p_item,p_value,btrim(p_source),p_revision+1)
 on conflict(definition_id,item_id) do update set spec_value=excluded.spec_value,source_note=excluded.source_note,revision=excluded.revision,updated_at=statement_timestamp()
 returning * into new_val;
 insert into public.change_log(actor,table_name,record_id,action,summary,reason,diff)
 values(coalesce(auth.jwt()->>'email','unknown'),'equipment_spec_values',p_item::text,case when p_revision=0 then 'insert' else 'update' end,
 'technical specification saved',btrim(p_source),jsonb_build_object('before',case when p_revision<>0 then to_jsonb(old_val) end,'after',to_jsonb(new_val)));
 return new_val;
end;
$$;
revoke all on function public.add_equipment_spec_definition(uuid,text,text,text,text,text),public.save_equipment_spec_value(uuid,uuid,integer,jsonb,text) from public,anon;
grant execute on function public.add_equipment_spec_definition(uuid,text,text,text,text,text),public.save_equipment_spec_value(uuid,uuid,integer,jsonb,text) to authenticated;
commit;
