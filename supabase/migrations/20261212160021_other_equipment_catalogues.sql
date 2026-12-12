-- Optional bilingual field definitions. No values, ratings, intervals or settings.
begin;
create or replace function public.apply_equipment_field_catalog(p_category uuid,p_catalog text,p_reason text)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if auth.uid() is null or not public.is_rig_editor() then raise exception 'not an editor' using errcode='42501';end if;
 if p_catalog is null or p_catalog not in ('generator','pump','compressor','drilling','hydraulic') or coalesce(length(btrim(p_reason)),0) not between 1 and 2000 then raise exception 'catalog and category evidence required' using errcode='22023';end if;
 perform 1 from public.equip_groups where id=p_category and not default_engines for update;
 if not found then raise exception 'existing non-engine category required' using errcode='22023';end if;
 insert into public.equipment_spec_definitions(category_id,field_key,label_ar,label_en,value_kind,unit)
 select p_category,f.kind||'_'||f.key,f.ar,f.en,f.type,f.unit from (values
 ('generator','set_number','رقم مجموعة المولد','Generator set number','text',null),
 ('generator','alternator_model','موديل المولد الكهربائي','Alternator model','text',null),
 ('generator','controller_model','موديل لوحة التحكم','Control panel model','text',null),
 ('generator','rated_kva','القدرة الظاهرية الاسمية','Rated apparent power','number','kVA'),
 ('generator','rated_kw','القدرة الفعلية الاسمية','Rated active power','number','kW'),
 ('generator','rated_voltage','الجهد الاسمي','Rated voltage','number','V'),
 ('generator','rated_frequency','التردد الاسمي','Rated frequency','number','Hz'),
 ('generator','phase','نظام الأطوار حسب المصدر','Phase configuration as documented','text',null),
 ('pump','pump_type','نوع المضخة','Pump type','text',null),
 ('pump','fluid','السائل حسب المصدر','Fluid as documented','text',null),
 ('pump','rated_flow','التدفق الاسمي حسب المصدر','Rated flow as documented','text',null),
 ('pump','rated_head','ارتفاع الضخ حسب المصدر','Rated head as documented','text',null),
 ('pump','rated_pressure','الضغط الاسمي حسب المصدر','Rated pressure as documented','text',null),
 ('pump','drive','نوع نظام الإدارة','Drive type','text',null),
 ('compressor','compressor_type','نوع الضاغط','Compressor type','text',null),
 ('compressor','rated_capacity','السعة الاسمية حسب المصدر','Rated capacity as documented','text',null),
 ('compressor','rated_pressure','الضغط الاسمي حسب المصدر','Rated pressure as documented','text',null),
 ('compressor','stages','عدد مراحل الضغط','Compression stages','number',null),
 ('compressor','drive','نوع نظام الإدارة','Drive type','text',null),
 ('drilling','equipment_type','نوع معدات الحفر','Drilling equipment type','text',null),
 ('drilling','assembly_number','رقم المجموعة','Assembly number','text',null),
 ('drilling','nameplate_rating','التصنيف الاسمي حسب المصدر','Nameplate rating as documented','text',null),
 ('drilling','drilling_application','استخدام المعدة حسب المصدر','Application as documented','text',null),
 ('hydraulic','equipment_type','نوع المعدة الهيدروليكية','Hydraulic equipment type','text',null),
 ('hydraulic','assembly_number','رقم المجموعة','Assembly number','text',null),
 ('hydraulic','rated_pressure','الضغط الاسمي حسب المصدر','Rated pressure as documented','text',null),
 ('hydraulic','rated_flow','التدفق الاسمي حسب المصدر','Rated flow as documented','text',null),
 ('hydraulic','fluid','السائل الهيدروليكي حسب المصدر','Hydraulic fluid as documented','text',null)
 ) f(kind,key,ar,en,type,unit) where f.kind=p_catalog on conflict(category_id,field_key) do nothing;
 get diagnostics n = row_count;
 if n>0 then perform public.rig_append_audit('equipment_spec_definitions',p_category::text,'apply_catalog',btrim(p_reason),jsonb_build_object('catalog',p_catalog||'-v1','added',n)); end if;
 return n;
end $$;
revoke all on function public.apply_equipment_field_catalog(uuid,text,text) from public,anon;
grant execute on function public.apply_equipment_field_catalog(uuid,text,text) to authenticated;
commit;
