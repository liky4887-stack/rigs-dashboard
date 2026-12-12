-- Read-only fleet-wide rollup. Reuses rig_work_summary per rig so unknowns
-- remain explicit and no count is inferred from offline guesses. Additive:
-- no existing table, function or policy is changed.
begin;
create or replace function public.portfolio_summary()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare per_rig jsonb; totals jsonb;
begin
 if not public.is_rig_reader() or auth.uid() is null then raise exception 'not a rig reader' using errcode='42501'; end if;
 select coalesce(jsonb_agg(x order by x->>'rig'),'[]'::jsonb) into per_rig
 from (select jsonb_build_object('rig',r.id)||public.rig_work_summary(r.id) as x from public.rigs r order by r.id) q;
 select jsonb_build_object(
  'rigs',coalesce(jsonb_array_length(per_rig),0),
  'legacy_assets',coalesce(sum((x->>'legacy_assets')::int),0),
  'categorized_assets',coalesce(sum((x->>'categorized_assets')::int),0),
  'profiles',coalesce(sum((x->>'profiles')::int),0),
  'status_unrecorded',coalesce(sum((x->>'status_unrecorded')::int),0),
  'identification_incomplete',coalesce(sum((x->>'identification_incomplete')::int),0),
  'current_documents',coalesce(sum((x->>'current_documents')::int),0),
  'staged_documents',case when bool_and((x ? 'staged_documents') and (x->>'staged_documents' is not null)) then coalesce(sum((x->>'staged_documents')::int),0) else null end,
  'work_for_review',coalesce(sum((x->>'work_for_review')::int),0),
  'work_returned',coalesce(sum((x->>'work_returned')::int),0),
  'approved_history',coalesce(sum((x->>'approved_history')::int),0)
 ) into totals from jsonb_array_elements(per_rig) x;
 return jsonb_build_object('totals',totals,'rigs',per_rig);
end $$;
revoke all on function public.portfolio_summary() from public,anon;
grant execute on function public.portfolio_summary() to authenticated;
commit;
