import { MutationCache, QueryClient } from '@tanstack/react-query'
import { toast } from '@/components/ui/sonner'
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
  library: {
    list: (params: Record<string, unknown>) => ['library', 'list', params] as const,
    detail: (id: string) => ['library', 'detail', id] as const,
    metadata: (id: string) => ['library', 'metadata', id] as const,
  },
  organize: {
    candidates: (page: number, state?: string) => ['organize', 'candidates', page, state ?? ''] as const,
    assets: (page: number) => ['organize', 'assets', page] as const,
    activity: (params: Record<string, unknown>) => ['organize', 'activity', params] as const,
    scans: (page: number) => ['organize', 'scans', page] as const,
  },
  files: {
    roots: ['files', 'roots'] as const,
    list: (connId: string, path: string, page: number) => ['files', 'list', connId, path, page] as const,
    preflight: ['files', 'preflight'] as const,
  },
  playback: {
    settings: ['playback', 'settings'] as const,
    mappings: (page: number) => ['playback', 'mappings', page] as const,
    users: (page: number) => ['playback', 'users', page] as const,
    stats: (days: number) => ['playback', 'stats', days] as const,
    events: (days: number, page: number) => ['playback', 'events', days, page] as const,
    ips: (days: number, page: number) => ['playback', 'ips', days, page] as const,
    accessPolicy: ['playback', 'access-policy'] as const,
    observations: (page: number) => ['playback', 'observations', page] as const,
    ipBlocklist: (page: number) => ['playback', 'ip-blocklist', page] as const,
    processing: ['playback', 'processing'] as const,
    processingTasks: (kind: string, state: string) => ['playback', 'processing-tasks', kind, state] as const,
    appSettings: ['settings', 'application'] as const,
  },
  sites: {
    accounts: ['sites', 'accounts'] as const,
    definitions: ['sites', 'definitions'] as const,
    templates: ['sites', 'templates'] as const,
    metrics: ['sites', 'metrics'] as const,
    schedule: ['sites', 'schedule'] as const,
  },
  plugins: {
    installed: (q: string, page: number) => ['plugins', 'installed', q, page] as const,
    catalog: (q: string, page: number) => ['plugins', 'catalog', q, page] as const,
    detail: (id: string) => ['plugins', 'detail', id] as const,
    review: (id: string) => ['plugins', 'review', id] as const,
    uiSurfaces: ['plugins', 'ui-surfaces'] as const,
  },
  ops: {
    overview: ['ops', 'overview'] as const,
    restores: ['ops', 'restores'] as const,
    trends: (hours: number) => ['ops', 'trends', hours] as const,
    jobs: (params?: Record<string, unknown>) => ['ops', 'jobs', params ?? {}] as const,
    jobDetail: (id: string) => ['ops', 'job', id] as const,
    logs: (params?: Record<string, unknown>) => ['ops', 'logs', params ?? {}] as const,
    logsSummary: ['ops', 'logs-summary'] as const,
    cache: (kind: string, page: number, q: string) => ['ops', 'cache', kind, page, q] as const,
    cacheDetail: (kind: string, id: string) => ['ops', 'cache-detail', kind, id] as const,
  },
  settings: {
    access: ['settings', 'access'] as const,
    classification: ['settings', 'classification'] as const,
    apiKeys: ['settings', 'api-keys'] as const,
    apiCalls: ['settings', 'api-calls'] as const,
    onlineUpdate: ['settings', 'online-update'] as const,
    idleUpdate: ['settings', 'idle-update'] as const,
  },
} as const

export function createAppQueryClient() {
  return new QueryClient({
    mutationCache: new MutationCache({
      onError(error, _variables, _context, mutation) {
        // Fallback toast for mutations that do not define their own onError handler (S19-15).
        if (!mutation.options.onError) {
          toast.error(error instanceof Error && error.message ? error.message : '操作失败，请稍后重试')
        }
      },
    }),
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
