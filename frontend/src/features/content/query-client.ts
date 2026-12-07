import { QueryClient } from '@tanstack/react-query'
import { ContentApiError } from './api'
export const queryClient = new QueryClient({ defaultOptions: { queries: {
  staleTime: 30_000,
  retry: (count, error) => count < 1 && (!(error instanceof ContentApiError) || error.status === 0 || error.status >= 500),
} } })
