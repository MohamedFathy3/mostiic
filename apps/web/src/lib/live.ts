import { useEffect } from 'react';
import { QueryCache, QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, type Me } from '@mostiic/shared';
import { ApiError, api } from './api';
import { toast } from '../ui/toast';
import type { Can } from './types';

export const client: QueryClient = new QueryClient({
  // الجلسة خلصت: ارجع لشاشة الدخول
  queryCache: new QueryCache({ onError: (e, q) => { if (e instanceof ApiError && e.status === 401 && q.queryKey[0] !== 'me') void client.invalidateQueries({ queryKey: ['me'] }); } }),
  defaultOptions: { queries: { staleTime: 30_000, gcTime: 30 * 60_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400), refetchOnWindowFocus: true } },
});
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/auth/me'), staleTime: 5 * 60_000 });
export const useCan = (): Can => { const { data } = useMe(); return (a) => !!data && can(data.role, a); };
export const useGet = <T,>(key: (string | number)[], path: string, enabled = true) => useQuery({ queryKey: key, queryFn: () => api<T>(path), enabled });

/** السيرفر بيقول إيه اللي اتغيّر، وإحنا نجيبه لو حد فاتحه بس */
export function useLive(on: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!on) return;
    let dropped = false;
    const s = new EventSource('/api/stream'), wait = new Map<string, unknown[]>(); let t = 0;
    s.onmessage = (e) => {
      for (const k of JSON.parse(e.data) as unknown[][]) wait.set(JSON.stringify(k), k);
      clearTimeout(t); t = window.setTimeout(() => { for (const k of wait.values()) void qc.invalidateQueries({ queryKey: k }); wait.clear(); }, 60);
    };
    s.onerror = () => { dropped = true; };
    s.onopen = () => { if (dropped) { dropped = false; void qc.invalidateQueries(); } };
    return () => { clearTimeout(t); s.close(); };
  }, [on, qc]);
}

/** أي عملية حفظ: رسالة، وتحديث القوايم المطلوبة */
export function useDo<V = void, R = unknown>(fn: (v: V) => Promise<R>, keys: (string | number)[][] = [], ok?: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => { if (ok) toast(ok); for (const k of keys) void qc.invalidateQueries({ queryKey: k }); }, onError: (e) => toast(e.message, true) });
}
