import type React from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Download,
  LogOut,
  Menu,
  Moon,
  Puzzle,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react'
import { logoutAdministrator } from '@/api/auth'
import { uiSurfaces } from '@/api/plugins'
import pluginInventory from '../../../../internal/modules/plugins/v2/library.json'
import { queryKeys } from '@/api/query-client'
import { getBuildInfo, getDashboardSummary, getUpdateState } from '@/api/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { COMMAND_ENTRIES, findWorkspace, WORKSPACES } from '@/navigation/pages'
import { usePWAInstallPrompt } from '@/pwa/register'
import { useUIPrefs } from '@/stores/ui-prefs'

export function AppShell({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const { theme, toggleTheme, sidebarCollapsed, toggleSidebar } = useUIPrefs()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const { canInstall, promptInstall } = usePWAInstallPrompt()

  const current = findWorkspace(pathname) ?? WORKSPACES[0]!

  const versionQuery = useQuery({
    queryKey: queryKeys.system.version,
    queryFn: getBuildInfo,
    staleTime: 5 * 60_000,
  })

  const updateQuery = useQuery({
    queryKey: queryKeys.system.updates,
    queryFn: getUpdateState,
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
  })

  const summaryQuery = useQuery({
    queryKey: queryKeys.dashboard.summary,
    queryFn: getDashboardSummary,
    staleTime: 30_000,
  })

  const pluginSurfacesQuery = useQuery({
    queryKey: queryKeys.plugins.uiSurfaces,
    queryFn: uiSurfaces,
    staleTime: 60_000,
    retry: false,
  })

  const pluginNavEntries = useMemo(() => {
    const items = pluginSurfacesQuery.data ?? []
    const manifests = (pluginInventory as unknown as {
      manifests: Array<{
        id: string
        name?: string
        ui?: { sidebar?: Array<{ page: string; title?: string }> }
      }>
    }).manifests
    return items.flatMap((surface) => {
      const m = manifests.find((x) => x.id === surface.pluginId)
      const sidebar = m?.ui?.sidebar ?? []
      return sidebar.map((entry) => ({
        id: `${surface.instanceId}:${entry.page}`,
        label: entry.title || m?.name || surface.pluginId,
        path: `/plugins/${surface.instanceId}/pages/${entry.page}`,
        description: `${m?.name || surface.pluginId} 插件应用页面`,
      }))
    })
  }, [pluginSurfacesQuery.data])

  const logoutMutation = useMutation({
    mutationFn: logoutAdministrator,
    onSettled: async () => {
      queryClient.setQueryData(queryKeys.auth.session, null)
      await navigate({ to: '/login', replace: true })
    },
  })

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const groups = useMemo(() => {
    const order = ['', '获取', '媒体', '系统'] as const
    return order.map((name) => ({
      name,
      items: WORKSPACES.filter((w) => w.group === name),
    }))
  }, [])

  const hasUpdate = Boolean(updateQuery.data?.hasUpdate)
  const latestVersion = updateQuery.data?.result?.latest?.version
  const currentVersion = versionQuery.data?.version || updateQuery.data?.current?.version || 'dev'
  const failedJobs = summaryQuery.data?.pending?.failedJobs ?? 0
  const pendingCandidates = summaryQuery.data?.pending?.candidates ?? 0
  const activeAlerts = summaryQuery.data?.pending?.alerts ?? 0
  const pendingTotal = failedJobs + pendingCandidates + activeAlerts

  const go = (to: string, tab?: string) => {
    void navigate({
      to: to as never,
      search: (tab ? { tab } : {}) as never,
    })
  }

  const renderNavList = (isCollapsed: boolean, onSelectExtra?: () => void) => (
    <nav className="flex-1 overflow-y-auto px-2.5 py-2" aria-label="主导航">
      {groups.map((group) => (
        <div key={group.name || 'home'} className="mb-2">
          {group.name && !isCollapsed && (
            <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium tracking-wide text-muted-foreground">
              {group.name}
            </div>
          )}
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon
              const isPluginPage = pathname.includes('/pages/') && pathname.startsWith('/plugins/')
              const active =
                item.id === 'plugins'
                  ? !isPluginPage && (pathname === item.path || pathname.startsWith(`${item.path}/`))
                  : pathname === item.path || pathname.startsWith(`${item.path}/`)
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    go(item.path, item.tabs[0]?.id)
                    onSelectExtra?.()
                  }}
                  title={isCollapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-[34px] w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors cursor-pointer',
                    active
                      ? 'bg-accent text-accent-foreground font-semibold'
                      : 'text-muted-foreground hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/[0.06]',
                    isCollapsed && 'justify-center px-0',
                  )}
                >
                  <Icon className="h-[17px] w-[17px] shrink-0" />
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      {pluginNavEntries.length > 0 && (
        <div className="mb-2">
          {!isCollapsed && (
            <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium tracking-wide text-muted-foreground">
              插件应用
            </div>
          )}
          <div className="space-y-0.5">
            {pluginNavEntries.map((entry) => {
              const active = pathname === entry.path
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    go(entry.path)
                    onSelectExtra?.()
                  }}
                  title={isCollapsed ? entry.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-[34px] w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors cursor-pointer',
                    active
                      ? 'bg-accent text-accent-foreground font-semibold'
                      : 'text-muted-foreground hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/[0.06]',
                    isCollapsed && 'justify-center px-0',
                  )}
                >
                  <Puzzle className="h-[17px] w-[17px] shrink-0" />
                  {!isCollapsed && <span className="truncate">{entry.label}</span>}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </nav>
  )

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar: 外层铺满整页高度，内层 sticky 固定视口 */}
      <aside
        className={cn(
          'hidden md:block shrink-0 border-r border-border bg-sidebar transition-[width] duration-150',
          sidebarCollapsed ? 'w-[64px]' : 'w-[228px]',
        )}
      >
        <div className="sticky top-0 flex h-screen flex-col">
          <div className="flex h-14 items-center justify-between border-b border-border px-3">
            <button
              type="button"
              onClick={() => go('/dashboard')}
              className={cn('flex items-center gap-2.5 text-left cursor-pointer', sidebarCollapsed && 'mx-auto')}
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground shadow-xs">
                M
              </span>
              {!sidebarCollapsed && (
                <div className="min-w-0 leading-tight">
                  <div className="text-sm font-semibold">Media Tool</div>
                  <div className="text-[11px] text-muted-foreground">私人影院工作台</div>
                </div>
              )}
            </button>
            {!sidebarCollapsed && (
              <button
                type="button"
                aria-label="收起侧栏"
                onClick={toggleSidebar}
                className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
          </div>

          {renderNavList(sidebarCollapsed)}

          <div className="border-t border-border p-2.5">
            {sidebarCollapsed ? (
              <button
                type="button"
                aria-label="展开侧栏"
                onClick={toggleSidebar}
                className="mx-auto flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => go('/settings', 'about')}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <span className="font-mono">{currentVersion}</span>
                {hasUpdate && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-accent-foreground">
                    <span className="h-2 w-2 rounded-full bg-rose-500" />
                    有新版本
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[272px] bg-sidebar p-0">
          <div className="flex h-14 items-center gap-2.5 border-b border-border px-4">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
              M
            </span>
            <div className="leading-tight">
              <div className="text-sm font-semibold">Media Tool</div>
              <div className="text-[11px] text-muted-foreground">私人影院工作台</div>
            </div>
          </div>
          {renderNavList(false, () => setMobileOpen(false))}
          <div className="border-t border-border p-3">
            <button
              type="button"
              onClick={() => {
                go('/settings', 'about')
                setMobileOpen(false)
              }}
              className="flex w-full items-center justify-between rounded-lg bg-secondary/70 px-3 py-2 text-xs cursor-pointer"
            >
              <span className="font-mono text-muted-foreground">当前 {currentVersion}</span>
              {hasUpdate ? (
                <span className="font-medium text-accent-foreground">
                  发现 {latestVersion || '新版本'} →
                </span>
              ) : (
                <span className="text-muted-foreground">关于与更新 →</span>
              )}
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border bg-card/95 px-3 dark:backdrop-blur-md md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label="打开导航"
              onClick={() => setMobileOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary md:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
              {current.group && (
                <>
                  <span className="hidden text-muted-foreground sm:inline">{current.group}</span>
                  <span className="hidden text-muted-foreground/60 sm:inline">/</span>
                </>
              )}
              <span className="truncate font-semibold text-foreground">{current.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Quick Command Palette Trigger (⌘K) */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="快速前往"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-2.5 text-xs text-muted-foreground hover:border-input hover:text-foreground cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">快速前往</span>
              <kbd className="hidden rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] sm:inline">
                ⌘K
              </kbd>
            </button>

            {/* PWA Install Prompt */}
            {canInstall && (
              <Button size="sm" variant="outline" onClick={() => void promptInstall()} className="hidden lg:inline-flex">
                <Download className="h-3.5 w-3.5" />
                安装应用
              </Button>
            )}

            {/* Update Pill (Decoupled from Notification Center Bell, S1-27) */}
            {hasUpdate && (
              <button
                type="button"
                onClick={() => go('/settings', 'about')}
                className="hidden items-center gap-1.5 rounded-full border border-amber-500/30 bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground hover:opacity-90 lg:inline-flex cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{latestVersion ? `${latestVersion} 可用` : '有新版本'}</span>
              </button>
            )}

            {/* Theme Toggle */}
            <Button
              variant="ghost"
              size="icon"
              aria-label={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}
              onClick={toggleTheme}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            {/* Notification Center Bell (Strictly Alerts & Pending Items, NOT Version Updates) */}
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="系统通知与待处理" className="relative">
                  <Bell className="h-4 w-4" />
                  {pendingTotal > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-rose-500" />}
                </Button>
              </PopoverTrigger>
              <PopoverContent>
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <span className="text-sm font-semibold">通知与待处理</span>
                  <Badge variant={pendingTotal > 0 ? 'destructive' : 'success'}>
                    {pendingTotal > 0 ? `${pendingTotal} 项待处理` : '一切正常'}
                  </Badge>
                </div>
                <div className="divide-y divide-border text-xs">
                  <button
                    type="button"
                    onClick={() => go('/ops', 'jobs')}
                    className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-secondary/60 cursor-pointer"
                  >
                    <span>失败的后台任务</span>
                    <Badge variant={failedJobs > 0 ? 'destructive' : 'secondary'}>{failedJobs}</Badge>
                  </button>
                  <button
                    type="button"
                    onClick={() => go('/organize', 'candidates')}
                    className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-secondary/60 cursor-pointer"
                  >
                    <span>待确认入库候选</span>
                    <Badge variant={pendingCandidates > 0 ? 'warning' : 'secondary'}>{pendingCandidates}</Badge>
                  </button>
                  <button
                    type="button"
                    onClick={() => go('/ops', 'maintenance')}
                    className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-secondary/60 cursor-pointer"
                  >
                    <span>未确认运维告警</span>
                    <Badge variant={activeAlerts > 0 ? 'warning' : 'secondary'}>{activeAlerts}</Badge>
                  </button>
                </div>
                <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => go('/connections', 'notifications')}
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    配置通知渠道
                  </button>
                  <button
                    type="button"
                    onClick={() => go('/ops', 'maintenance')}
                    className="mt-link font-medium hover:underline cursor-pointer"
                  >
                    前往运维处理 →
                  </button>
                </div>
              </PopoverContent>
            </Popover>

            <Button
              variant="ghost"
              size="sm"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
              className="px-2 sm:px-2.5"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">退出</span>
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 md:px-6 md:py-6">{children}</main>

        <footer className="border-t border-border px-4 py-3 text-xs text-muted-foreground md:px-6">
          Media Tool · 资源到播放，一站整理
        </footer>
      </div>

      {/* Global Command Palette (⌘K — indexes all pages & sub-tabs, S1-34) */}
      <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
        <DialogContent className="max-w-[520px] overflow-hidden p-0">
          <DialogHeader className="sr-only">
            <DialogTitle>快速前往</DialogTitle>
          </DialogHeader>
          <Command>
            <CommandInput placeholder="输入页面名称、标签或关键词（如：分类、STRM、备份、代理）..." />
            <CommandList>
              <CommandEmpty>没有匹配的功能入口</CommandEmpty>
              <CommandGroup heading="工作区与标签">
                {COMMAND_ENTRIES.map((entry) => (
                  <CommandItem
                    key={entry.id}
                    value={`${entry.label} ${entry.keywords}`}
                    onSelect={() => {
                      go(entry.path, entry.tab)
                      setCommandOpen(false)
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">{entry.label}</div>
                      <div className="truncate text-xs text-muted-foreground">{entry.description}</div>
                    </div>
                    <Badge variant="secondary">{entry.group}</Badge>
                  </CommandItem>
                ))}
              </CommandGroup>
              {pluginNavEntries.length > 0 && (
                <CommandGroup heading="插件应用">
                  {pluginNavEntries.map((entry) => (
                    <CommandItem
                      key={entry.id}
                      value={`${entry.label} ${entry.description}`}
                      onSelect={() => {
                        go(entry.path)
                        setCommandOpen(false)
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium">{entry.label}</div>
                        <div className="truncate text-xs text-muted-foreground">{entry.description}</div>
                      </div>
                      <Badge variant="secondary">插件</Badge>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </div>
  )
}
