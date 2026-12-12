-- Optional, explicit field-definition template. Never seeds equipment values,
-- unit values, maintenance events, manufacturer limits or intervals.
begin;
create or replace function public.apply_engine_field_catalog(p_category uuid,p_reason text)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if not public.is_rig_editor() or auth.uid() is null then raise exception 'not an editor' using errcode='42501'; end if;
 if coalesce(length(btrim(p_reason)),0) not between 1 and 2000 then raise exception 'category evidence required' using errcode='22023'; end if;
 perform 1 from public.equip_groups where id=p_category and default_engines for update;
 if not found then raise exception 'choose the existing engine category' using errcode='22023'; end if;
 insert into public.equipment_spec_definitions(category_id,field_key,label_ar,label_en,value_kind,unit)
 select p_category,key,ar,en,kind,unit from (values
 ('engine_number','رقم المحرك','Engine number','text',null),
 ('engine_arrangement_number','رقم الترتيب','Arrangement number','text',null),
 ('engine_family','عائلة المحرك','Engine family','text',null),
 ('engine_manufacturing_year','سنة التصنيع','Manufacturing year','number',null),
 ('engine_application','نوع الاستخدام','Application type','text',null),
 ('engine_rated_power_kw','القدرة الاسمية بالكيلوواط','Rated power in kW','number','kW'),
 ('engine_rated_power_hp','القدرة الاسمية بالحصان','Rated power in HP','number','HP'),
 ('engine_rated_speed','السرعة الاسمية','Rated speed','number','RPM'),
 ('engine_cylinders','عدد الأسطوانات','Number of cylinders','number',null),
 ('engine_displacement','الإزاحة حسب المصدر','Displacement as documented','text',null),
 ('engine_bore','قطر الأسطوانة حسب المصدر','Bore as documented','text',null),
 ('engine_stroke','الشوط حسب المصدر','Stroke as documented','text',null),
 ('engine_cycle','دورة المحرك','Engine cycle','text',null),
 ('engine_aspiration','نظام سحب الهواء','Aspiration system','text',null),
 ('engine_fuel','نظام الوقود','Fuel system','text',null),
 ('engine_cooling','نظام التبريد','Cooling system','text',null),
 ('engine_lubrication','نظام التزييت','Lubrication system','text',null),
 ('engine_starting','نظام بدء التشغيل','Starting system','text',null),
 ('engine_oil_capacity','سعة الزيت حسب المصدر','Oil capacity as documented','text',null),
 ('engine_coolant_capacity','سعة سائل التبريد حسب المصدر','Coolant capacity as documented','text',null),
 ('engine_other','مواصفات أخرى موثقة','Other documented specifications','text',null)
 ) f(key,ar,en,kind,unit) on conflict(category_id,field_key) do nothing;
 get diagnostics n = row_count;
 if n>0 then perform public.rig_append_audit('equipment_spec_definitions',p_category::text,'apply_catalog',btrim(p_reason),jsonb_build_object('catalog','engine-v1','added',n)); end if;
 return n;
end $$;
revoke all on function public.apply_engine_field_catalog(uuid,text) from public,anon;
grant execute on function public.apply_engine_field_catalog(uuid,text) to authenticated;
commit;
