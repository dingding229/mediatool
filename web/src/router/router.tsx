import { useEffect } from 'react'
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { getAuthSession } from '@/api/auth'
import { SESSION_EXPIRED_EVENT } from '@/api/client'
import { queryKeys } from '@/api/query-client'
import { LoadingSkeleton } from '@/components/common/StateViews'
import { AppShell } from '@/components/layout/AppShell'
import { WORKSPACES } from '@/navigation/pages'
import { ConnectionsPage } from '@/pages/ConnectionsPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { DownloadsPage } from '@/pages/DownloadsPage'
import { FilesPage } from '@/pages/FilesPage'
import { LibraryPage } from '@/pages/LibraryPage'
import { LoginPage } from '@/pages/LoginPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { OpsPage } from '@/pages/OpsPage'
import { OrganizePage } from '@/pages/OrganizePage'
import { PlaybackPage } from '@/pages/PlaybackPage'
import { PluginDetailPage, PluginsPage } from '@/pages/PluginsPage'
import { ResetPasswordPage } from '@/pages/ResetPasswordPage'
import { SearchPage } from '@/pages/SearchPage'
import { SearchResultsPage } from '@/pages/SearchResultsPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { SitesPage } from '@/pages/SitesPage'
import { SubscriptionsPage } from '@/pages/SubscriptionsPage'
import { resolveRedirect } from '@/router/redirects'

export interface RouterContext {
  queryClient: QueryClient
}

function RootLayout() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const location = useRouterState({ select: (s) => s.location })

  useEffect(() => {
    const onExpired = () => {
      queryClient.setQueryData(queryKeys.auth.session, null)
      const current = `${location.pathname}${location.searchStr || ''}${location.hash || ''}`
      if (!location.pathname.startsWith('/login')) {
        void navigate({
          to: '/login',
          search: { expired: '1', redirect: current } as never,
          replace: true,
        })
      }
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  }, [location.hash, location.pathname, location.searchStr, navigate, queryClient])

  return <Outlet />
}

function ProtectedShell() {
  const navigate = useNavigate()
  const location = useRouterState({ select: (s) => s.location })
  const sessionQuery = useQuery({
    queryKey: queryKeys.auth.session,
    queryFn: getAuthSession,
    staleTime: 60_000,
  })

  useEffect(() => {
    if (sessionQuery.isLoading) return
    if (location.pathname.startsWith('/login') || location.pathname.startsWith('/reset-password')) return
    const session = sessionQuery.data
    if (!session?.authenticated) {
      const target = `${location.pathname}${location.searchStr || ''}${location.hash || ''}`
      void navigate({
        to: '/login',
        search: { redirect: target } as never,
        replace: true,
      })
      return
    }
    if (session.account.mustChangePassword) {
      void navigate({ to: '/reset-password', replace: true })
    }
  }, [location.hash, location.pathname, location.searchStr, navigate, sessionQuery.data, sessionQuery.isLoading])

  if (sessionQuery.isLoading) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="mx-auto max-w-[1440px]">
          <LoadingSkeleton rows={5} cards={4} />
        </div>
      </div>
    )
  }

  if (!sessionQuery.data?.authenticated) {
    return null
  }

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  )
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  beforeLoad: ({ location }) => {
    const redirected = resolveRedirect(location.pathname, location.search as Record<string, unknown>, location.hash)
    if (redirected) {
      throw redirect({
        to: redirected.pathname as never,
        search: (redirected.search ?? {}) as never,
        hash: redirected.hash,
        replace: true,
      })
    }
  },
  component: RootLayout,
  notFoundComponent: () => (
    <div className="min-h-screen bg-background px-4 py-12 text-foreground">
      <NotFoundPage />
    </div>
  ),
})

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
})

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  component: ResetPasswordPage,
})

const protectedLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'protected',
  component: ProtectedShell,
})

const workspaceRoutes = WORKSPACES.map((ws) =>
  createRoute({
    getParentRoute: () => protectedLayoutRoute,
    path: ws.path,
    component: () => {
      if (ws.id === 'dashboard') return <DashboardPage />
      if (ws.id === 'connections') return <ConnectionsPage />
      if (ws.id === 'search') return <SearchPage />
      if (ws.id === 'subscriptions') return <SubscriptionsPage />
      if (ws.id === 'downloads') return <DownloadsPage />
      if (ws.id === 'library') return <LibraryPage />
      if (ws.id === 'organize') return <OrganizePage />
      if (ws.id === 'files') return <FilesPage />
      if (ws.id === 'playback') return <PlaybackPage />
      if (ws.id === 'sites') return <SitesPage />
      if (ws.id === 'plugins') return <PluginsPage />
      if (ws.id === 'ops') return <OpsPage />
      return <SettingsPage />
    },
  }),
)

const searchResultsRoute = createRoute({
  getParentRoute: () => protectedLayoutRoute,
  path: '/search/results/$runId',
  component: SearchResultsPage,
})

const pluginDetailRoute = createRoute({
  getParentRoute: () => protectedLayoutRoute,
  path: '/plugins/$id',
  component: function PluginDetailRouteComponent() {
    const { id } = pluginDetailRoute.useParams()
    return <PluginDetailPage id={id} />
  },
})

const pluginSurfaceRoute = createRoute({
  getParentRoute: () => protectedLayoutRoute,
  path: '/plugins/$id/pages/$key',
  component: function PluginSurfaceRouteComponent() {
    const { id, key } = pluginSurfaceRoute.useParams()
    return <PluginDetailPage id={id} pageKey={key} />
  },
})

const routeTree = rootRoute.addChildren([
  loginRoute,
  resetPasswordRoute,
  protectedLayoutRoute.addChildren([...workspaceRoutes, searchResultsRoute, pluginDetailRoute, pluginSurfaceRoute]),
])

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: 'intent',
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}
