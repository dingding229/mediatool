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
  search: {
    runs: ['search', 'runs'] as const,
    run: (id: string, query?: Record<string, string | undefined>) => ['search', 'run', id, query ?? {}] as const,
    discover: (kind: string) => ['search', 'discover', kind] as const,
  },
  subscriptions: {
    list: (params: Record<string, unknown>) => ['subscriptions', 'list', params] as const,
    history: (id: string, page: number) => ['subscriptions', 'history', id, page] as const,
    run: (id: string) => ['subscriptions', 'run', id] as const,
  },
  downloads: {
    tasks: (page: number, pageSize: number) => ['downloads', 'tasks', page, pageSize] as const,
    transfers: (page: number, pageSize: number) => ['downloads', 'transfers', page, pageSize] as const,
    manual: (page: number, pageSize: number) => ['downloads', 'manual', page, pageSize] as const,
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
