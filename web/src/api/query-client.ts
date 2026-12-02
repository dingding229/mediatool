import { QueryClient } from '@tanstack/react-query'
import { APIError } from './client'

export const queryKeys = {
  auth: {
    session: ['auth', 'session'] as const,
    setup: ['auth', 'setup'] as const,
  },
  system: {
    version: ['system', 'version'] as const,
    updates: ['system', 'updates'] as const,
    status: ['system', 'status'] as const,
    runtime: ['system', 'runtime'] as const,
  },
  dashboard: {
    summary: ['dashboard', 'summary'] as const,
    readiness: ['dashboard', 'readiness'] as const,
    recentMedia: ['dashboard', 'recent-media'] as const,
    recentSearches: ['dashboard', 'recent-searches'] as const,
  },
  connections: {
    all: ['connections'] as const,
    cloudAccount: ['connections', 'cloud-account'] as const,
    networkProxy: ['connections', 'network-proxy'] as const,
  },
  ops: {
    overview: ['ops', 'overview'] as const,
    jobs: (params?: Record<string, unknown>) => ['ops', 'jobs', params ?? {}] as const,
  },
} as const

export function createAppQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        retry(failureCount, error) {
          if (error instanceof APIError && error.status >= 400 && error.status < 500) {
            return false
          }
          return failureCount < 1
        },
      },
      mutations: {
        retry: false,
      },
    },
  })
}
