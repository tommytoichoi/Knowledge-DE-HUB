import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/auth/auth-context'
import { insightsApi } from './api'
import type { Period, SyncMode } from './types'

function useScope() {
  const { user } = useAuth()
  return { key: ['admin-insights', user?.id, user?.role] as const, enabled: user?.role === 'admin' }
}

export function useInsights(period: Period) {
  const scope = useScope()
  return useQuery({
    queryKey: [...scope.key, period.from ?? '', period.to ?? ''],
    queryFn: ({ signal }) => insightsApi.get(period, signal),
    enabled: scope.enabled,
    retry: false,
    // Changing the period keeps the previous numbers on screen (dimmed) until the new ones arrive.
    placeholderData: keepPreviousData,
  })
}

export function useInsightsSync() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (mode: SyncMode) => insightsApi.sync(mode),
    onSuccess: () => client.invalidateQueries({ queryKey: ['admin-insights'] }),
  })
}
