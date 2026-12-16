import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { callFunction, supabase, unwrap } from '@/lib/supabase';

export const PAGE_SIZE = 24;

/** Find jobs / Find scholarships: one RPC with every filter, 24 per page, match scores included for signed-in users. */
export function useOpportunitySearch(params) {
  return useInfiniteQuery({
    queryKey: ['search', params],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => unwrap(await supabase.rpc('search_opportunities', { p: { ...params, limit: PAGE_SIZE, offset: pageParam } })),
    getNextPageParam: (last, all) => (last.length === PAGE_SIZE ? all.length * PAGE_SIZE : undefined),
    placeholderData: (prev) => prev,
  });
}

/** One numbered page of search results (page is 1-based). Each row carries `total` for the page count. */
export function useOpportunityPage(params, page = 1) {
  return useQuery({
    queryKey: ['search', params, page],
    queryFn: async () => unwrap(await supabase.rpc('search_opportunities', { p: { ...params, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE } })),
    placeholderData: (prev) => prev,
  });
}

const DETAIL_COLUMNS =
  'id, type, slug, title, organization, organization_domain, logo_url, category, source_url, application_url, apply_email, apply_routes, apply_instructions, summary, external_id, requirements, posted_at, deadline, deadline_tz, locations, eligible_countries, languages, last_verified, link_ok, status, flags, remote_type, allowed_timezones, employment_type, seniority, min_years_experience, salary_min, salary_max, salary_currency, salary_period, skills, preferred_skills, visa_sponsorship, degree_levels, fields_of_study, host_country, host_institution, funding_type, coverage, eligibility, required_documents, number_of_awards, ai_essay_policy, description_sections, work_arrangement, source:sources(name, attribution, connector)';

const fetchOpportunity = async (id) => unwrap(await supabase.from('opportunities').select(DETAIL_COLUMNS).eq('id', id).single());

export function useOpportunity(id) {
  return useQuery({ queryKey: ['opportunity', id], enabled: !!id, queryFn: () => fetchOpportunity(id) });
}

/** Prefetch a listing's detail when its card is hovered or focused. */
export function usePrefetchOpportunity() {
  const qc = useQueryClient();
  return (id) => qc.prefetchQuery({ queryKey: ['opportunity', id], queryFn: () => fetchOpportunity(id), staleTime: 60_000 });
}

export function useRates() {
  return useQuery({
    queryKey: ['rates'],
    staleTime: 6 * 3600_000,
    queryFn: async () => {
      const rows = unwrap(await supabase.from('fx_rates').select('currency, usd_rate, as_of, source'));
      const latest = rows.reduce((a, r) => (!a || r.as_of > a.as_of ? r : a), null);
      return { rates: Object.fromEntries(rows.map((r) => [r.currency, Number(r.usd_rate)])), asOf: latest?.as_of ?? null, source: latest?.source ?? null };
    },
  });
}

/**
 * Live details from the ORIGINAL SOURCE (descriptions are not stored in our database).
 * Cached in memory for 15 minutes; never persisted. `by` = { opportunity_id } or { application_id }.
 */
export function useListingDetails(by, { enabled = true } = {}) {
  const key = by?.opportunity_id ?? by?.application_id;
  return useQuery({
    queryKey: ['live', key],
    enabled: enabled && !!key,
    staleTime: 15 * 60_000,
    gcTime: 30 * 60_000,
    retry: 0,
    queryFn: () => callFunction('listing-details', by),
  });
}
