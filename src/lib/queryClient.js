import { QueryClient } from '@tanstack/react-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { clear, del, get, set } from 'idb-keyval';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, gcTime: 24 * 3600_000, refetchOnWindowFocus: true, retry: 1 },
    mutations: { retry: 0 },
  },
});

/**
 * Repeat visits draw instantly from IndexedDB, then refresh. Only non-sensitive query families are persisted
 * (listings, matches, dashboard): never documents, profiles, answers, applications payloads or email data.
 */
export const PERSISTED_KEYS = new Set(['matches', 'opportunities', 'opportunity', 'dashboard', 'search']);

export const persister = createAsyncStoragePersister({
  storage: { getItem: (k) => get(k), setItem: (k, v) => set(k, v), removeItem: (k) => del(k) },
  key: 'careerpilot-cache-v1',
  throttleTime: 2000,
});

export const persistOptions = {
  persister,
  maxAge: 24 * 3600_000,
  buster: 'v1',
  dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === 'success' && PERSISTED_KEYS.has(q.queryKey[0]) },
};

/** Logout: wipe memory and disk caches. */
export async function clearAllCaches() {
  queryClient.clear();
  try {
    await clear();
  } catch {
    /* IndexedDB unavailable */
  }
}
