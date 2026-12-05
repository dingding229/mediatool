import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Cpu,
  Film,
  HardDrive,
  RefreshCw,
  Search,
  Server,
  Sparkles,
} from 'lucide-react'
import { listConnections } from '@/api/connections'
import { queryKeys } from '@/api/query-client'
import {
  getDashboardSummary,
  getReadiness,
  getRecentMedia,
  getRecentSearches,
  getSystemRuntime,
  resolveHeroImages,
} from '@/api/system'
import { PageHeader } from '@/components/common/PageHeader'
import { ErrorState, LoadingSkeleton } from '@/components/common/StateViews'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { evaluateDependencyStatus, mapOnboardingSteps } from '@/pages/dashboard/onboarding'
import { useUIPrefs } from '@/stores/ui-prefs'

function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes < 0) return '—'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let val = bytes
  let i = 0
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024
    i++
  }
  return `${val.toFixed(val >= 100 ? 0 : 1)} ${units[i]}`
}

function formatUptime(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '—'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  if (days > 0) return `${days} 天 ${hours} 小时`
  const mins = Math.floor((seconds % 3600) / 60)
  return hours > 0 ? `${hours} 小时 ${mins} 分` : `${mins} 分钟`
}

const POSTER_GRADIENTS = [
  'from-rose-900 via-amber-900 to-stone-950',
  'from-amber-800 via-stone-900 to-neutral-950',
  'from-sky-900 via-indigo-950 to-slate-950',
  'from-emerald-900 via-teal-950 to-stone-950',
]

export function DashboardPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { heroCollapsed, setHeroCollapsed } = useUIPrefs()
  const [heroIdx, setHeroIdx] = useState(0)
  const [manualGuideExpanded, setManualGuideExpanded] = useState<boolean | null>(null)
  const [failedImageUrls, setFailedImageUrls] = useState<Set<string>>(() => new Set())

  const markImageFailed = (url: string) => {
    setFailedImageUrls((prev) => {
      if (prev.has(url)) return prev
      const next = new Set(prev)
      next.add(url)
      return next
    })
  }

  const summaryQuery = useQuery({
    queryKey: queryKeys.dashboard.summary,
    queryFn: getDashboardSummary,
  })

  const readinessQuery = useQuery({
    queryKey: queryKeys.dashboard.readiness,
    queryFn: getReadiness,
  })

  const connectionsQuery = useQuery({
    queryKey: queryKeys.connections.all,
    queryFn: listConnections,
  })

  const runtimeQuery = useQuery({
    queryKey: queryKeys.system.runtime,
    queryFn: getSystemRuntime,
  })

  const recentMediaQuery = useQuery({
    queryKey: queryKeys.dashboard.recentMedia,
    queryFn: getRecentMedia,
  })

  const recentSearchesQuery = useQuery({
    queryKey: queryKeys.dashboard.recentSearches,
    queryFn: getRecentSearches,
  })

  const go = (to: string, tab?: string) => {
    void navigate({
      to: to as never,
      search: (tab ? { tab } : {}) as never,
    })
  }

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.summary })
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.readiness })
    void queryClient.invalidateQueries({ queryKey: queryKeys.connections.all })
    void queryClient.invalidateQueries({ queryKey: queryKeys.system.runtime })
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.recentMedia })
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.recentSearches })
  }

  if (summaryQuery.isLoading) {
    return (
      <div className="space-y-5">
        <PageHeader title="首页" description="查看最近入库、初始配置进度、核心依赖健康度与待处理事项" />
        <LoadingSkeleton rows={5} cards={4} />
      </div>
    )
  }

  if (summaryQuery.isError) {
    return (
      <div className="space-y-5">
        <PageHeader title="首页" description="查看最近入库、初始配置进度、核心依赖健康度与待处理事项" />
        <ErrorState title="首页概览加载失败" error={summaryQuery.error} onRetry={() => void summaryQuery.refetch()} />
      </div>
    )
  }

  const summary = summaryQuery.data
  const conns = connectionsQuery.data ?? []
  const onboarding = mapOnboardingSteps(summary, conns)
  const guideExpanded = manualGuideExpanded ?? !onboarding.complete

  const recentMedia = recentMediaQuery.data ?? []
  const heroWork = recentMedia[heroIdx] ?? recentMedia[0]
  const heroGradient = POSTER_GRADIENTS[heroIdx % POSTER_GRADIENTS.length]!
  const heroImages = resolveHeroImages(heroWork, failedImageUrls)

  const storageDep = evaluateDependencyStatus(conns, ['open115', 'clouddrive2'])
  const downloaderDep = evaluateDependencyStatus(conns, ['qbittorrent'])
  const tmdbDep = evaluateDependencyStatus(conns, ['tmdb'])

  const strmReadyItem = (readinessQuery.data ?? []).find((r) =>
    r.key.toLowerCase().includes('strm'),
  )

  const dependencyCards = [
    {
      key: 'storage',
      name: '存储（115 / CD2）',
      status: storageDep.status,
      variant: storageDep.variant,
      detail: storageDep.done
        ? '云端存储已启用，支持目录浏览与 302 播放'
        : storageDep.status === '连接异常'
          ? '存储连接最近一次健康检查失败，请核查授权与网络'
          : '尚未启用 115 授权或 CloudDrive2 连接',
      to: '/connections',
      tab: 'storage',
    },
    {
      key: 'downloader',
      name: '下载器',
      status: downloaderDep.status,
      variant: downloaderDep.variant,
      detail: downloaderDep.done
        ? '可接收搜索与订阅自动投递下载任务'
        : downloaderDep.status === '连接异常'
          ? '下载器连接最近一次健康检查失败，请核查地址与凭据'
          : '配置 qBittorrent 后可一键投递资源',
      to: '/connections',
      tab: 'downloader',
    },
    {
      key: 'tmdb',
      name: 'TMDB 元数据',
      status: tmdbDep.status,
      variant: tmdbDep.variant,
      detail: tmdbDep.done
        ? '用于自动匹配海报、季集信息与目录分类'
        : tmdbDep.status === '连接异常'
          ? 'TMDB 连接最近一次健康检查失败，请核查密钥与代理'
          : '填写 TMDB 密钥以启用自动刮削与识别',
      to: '/connections',
      tab: 'aux',
    },
    {
      key: 'strm',
      name: 'STRM 播放入口',
      status: strmReadyItem?.ready ? '已就绪' : '可调整',
      variant: strmReadyItem?.ready ? ('info' as const) : ('secondary' as const),
      detail: strmReadyItem?.message || '固定解析入口地址在「设置 › 通用与访问」中维护',
      // S1-11: STRM 就绪卡片直达「设置 › 通用与访问」，不再跳存储连接死胡同
      to: '/settings',
      tab: 'general',
    },
  ]

  const pending = summary?.pending ?? {
    failedJobs: 0,
    candidates: 0,
    alerts: 0,
    pendingTransfers: 0,
    manualDownloads: 0,
  }
  const pendingTotal =
    pending.failedJobs +
    pending.candidates +
    pending.alerts +
    pending.pendingTransfers +
    pending.manualDownloads

  const runtime = runtimeQuery.data
  const memoryText =
    runtime?.memoryUsedBytes !== undefined && runtime?.memoryTotalBytes !== undefined
      ? `${formatBytes(runtime.memoryUsedBytes)} / ${formatBytes(runtime.memoryTotalBytes)}`
      : formatBytes(runtime?.memoryUsedBytes)
  const diskText =
    runtime?.diskAvailableBytes !== undefined && runtime?.diskTotalBytes !== undefined
      ? `${formatBytes(runtime.diskAvailableBytes)} / ${formatBytes(runtime.diskTotalBytes)}`
      : formatBytes(runtime?.diskAvailableBytes)
  const serverMetrics = [
    {
      label: '系统负载 (1/5/15m)',
      value:
        runtime?.load1 !== undefined
          ? `${runtime.load1.toFixed(2)} / ${(runtime.loadAverage?.[1] ?? 0).toFixed(2)} / ${(runtime.loadAverage?.[2] ?? 0).toFixed(2)}`
          : '—',
      icon: Cpu,
    },
    { label: '已用内存', value: memoryText, icon: Server },
    { label: '可用磁盘', value: diskText, icon: HardDrive },
    { label: '连续运行', value: formatUptime(runtime?.uptimeSeconds), icon: Sparkles },
  ]

  const quickStatCards = [
    { label: 'PT 站点', value: summary?.counts?.sites ?? 0, to: '/sites', tab: 'accounts' },
    { label: '活跃订阅', value: summary?.counts?.subscriptions ?? 0, to: '/subscriptions', tab: undefined },
    { label: '下载任务', value: summary?.counts?.downloads ?? 0, to: '/downloads', tab: 'tasks' },
    { label: '媒体文件', value: summary?.counts?.mediaFiles ?? 0, to: '/library', tab: undefined },
    { label: '今日搜索', value: summary?.counts?.todaySearches ?? 0, to: '/search', tab: undefined },
  ]

  const recentSearches = recentSearchesQuery.data ?? []

  return (
    <div className="space-y-5">
      <PageHeader
        title="首页"
        description="查看最近入库、初始配置进度、核心依赖健康度与待处理事项"
        actions={
          <Button variant="outline" size="sm" onClick={refreshAll}>
            <RefreshCw className="h-3.5 w-3.5" />
            刷新状态
          </Button>
        }
      />

      {/* 银幕焦点横幅（深色底 + 当前作品 backdrop 或模糊 poster 背景 + 暗角，图片失败时退回渐变占位） */}
      <section
        aria-label="最近入库银幕"
        className="relative overflow-hidden rounded-2xl border border-stone-900/15 bg-[#12141b] text-white shadow-md dark:border-white/10"
      >
        {heroImages.backgroundSrc ? (
          <img
            src={heroImages.backgroundSrc}
            alt=""
            aria-hidden="true"
            data-testid="dashboard-hero-bg"
            onError={() => markImageFailed(heroImages.backgroundSrc!)}
            className={cn(
              'pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-500',
              heroImages.isBlurredPosterFallback ? 'scale-110 opacity-45 blur-xl' : 'opacity-50',
            )}
          />
        ) : (
          <div
            className={cn(
              'pointer-events-none absolute inset-0 scale-110 bg-gradient-to-br opacity-55 blur-2xl',
              heroGradient,
            )}
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0c0e14]/95 via-[#0c0e14]/75 to-[#0c0e14]/45" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,transparent_30%,rgba(9,11,16,0.72)_100%)]" />

        {heroCollapsed ? (
          <div className="relative z-10 flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <Film className="h-3.5 w-3.5 shrink-0 text-[#f5a524]" />
              <span className="font-medium text-white/90">最近入库银幕已收起</span>
              {heroWork && (
                <span className="hidden truncate text-white/60 sm:inline">最新：{heroWork.title}</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setHeroCollapsed(false)}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" />
              展开银幕
            </button>
          </div>
        ) : heroWork ? (
          <div className="relative z-10 flex flex-col gap-4 px-5 py-4 lg:min-h-[196px] lg:flex-row lg:items-center lg:justify-between lg:px-6">
            <div className="max-w-xl space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 rounded-full border border-[#f5a524]/35 bg-[#f5a524]/20 px-2.5 py-0.5 font-medium text-[#fcd34d]">
                  <Film className="h-3 w-3" />
                  最近入库
                </span>
                {heroWork.category && (
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-white/85">{heroWork.category}</span>
                )}
                <span className="text-white/65">
                  {[heroWork.year, heroWork.resolution].filter(Boolean).join(' · ') || '已入库媒体'}
                </span>
              </div>

              <div>
                <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">{heroWork.title}</h2>
              </div>

              {heroWork.overview && (
                <p className="line-clamp-2 text-[13px] leading-relaxed text-white/80">{heroWork.overview}</p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => go('/library')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#f5a524] px-3 text-xs font-semibold text-[#161108] transition-colors hover:bg-[#fbbf24] cursor-pointer"
                >
                  前往媒体库查看
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => go('/search', 'query')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-white/20 cursor-pointer"
                >
                  搜索相关资源
                </button>
                <button
                  type="button"
                  onClick={() => setHeroCollapsed(true)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-white/65 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                  收起
                </button>
              </div>
            </div>

            {recentMedia.length > 0 && (
              <div
                data-testid="dashboard-hero-posters"
                className="scrollbar-none flex shrink-0 items-center gap-2.5 overflow-x-auto px-1 py-1"
              >
                {recentMedia.slice(0, 4).map((w, idx) => {
                  const posterSrc = w.poster && !failedImageUrls.has(w.poster) ? w.poster : undefined
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setHeroIdx(idx)}
                      className={cn(
                        'relative h-[112px] w-[76px] shrink-0 overflow-hidden rounded-xl border-2 text-left transition-all cursor-pointer sm:h-[124px] sm:w-[84px]',
                        idx === heroIdx
                          ? 'border-[#f5a524] shadow-lg scale-[1.03]'
                          : 'border-white/15 opacity-80 hover:opacity-100',
                      )}
                    >
                      {posterSrc ? (
                        <>
                          <img
                            src={posterSrc}
                            alt={w.title}
                            loading="lazy"
                            data-testid="dashboard-hero-poster"
                            onError={() => markImageFailed(posterSrc)}
                            className="h-full w-full object-cover"
                          />
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-1.5">
                            <div className="line-clamp-2 text-[10px] font-semibold leading-tight text-white drop-shadow-xs">
                              {w.title}
                            </div>
                          </div>
                        </>
                      ) : (
                        <div
                          className={cn(
                            'flex h-full w-full flex-col justify-end bg-gradient-to-br p-2 text-white',
                            POSTER_GRADIENTS[idx % POSTER_GRADIENTS.length],
                          )}
                        >
                          <div className="line-clamp-2 text-[11px] font-semibold leading-tight drop-shadow-xs">
                            {w.title}
                          </div>
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="relative z-10 flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-center sm:justify-between lg:min-h-[168px] lg:px-6">
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#f5a524]/35 bg-[#f5a524]/20 px-2.5 py-0.5 text-xs font-medium text-[#fcd34d]">
                <Film className="h-3 w-3" />
                最近入库
              </span>
              <h2 className="text-lg font-semibold text-white">暂无最近入库作品</h2>
              <p className="max-w-lg text-xs leading-relaxed text-white/75">
                完成存储连接与入库整理后，最新入库的电影与剧集海报将在此银幕展示。
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => go('/organize', 'candidates')}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#f5a524] px-3 text-xs font-semibold text-[#161108] hover:bg-[#fbbf24] cursor-pointer"
              >
                前往入库整理
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setHeroCollapsed(true)}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-white/65 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <ChevronUp className="h-3.5 w-3.5" />
                收起
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 5 步初始配置引导（S1-01：全部完成后自动收起为一行「配置已完成」） */}
      {onboarding.complete && !guideExpanded ? (
        <Card className="border-emerald-500/25 bg-emerald-500/[0.05]">
          <CardContent className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>配置已完成（{onboarding.completed} / {onboarding.total}）</span>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setManualGuideExpanded(true)}>
              <ChevronDown className="h-4 w-4" />
              展开查看
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-amber-500/20 bg-[var(--accent-soft)]">
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>开始配置工作台</CardTitle>
                <Badge variant="default" className="tabular-nums">
                  已完成 {onboarding.completed} / {onboarding.total}
                </Badge>
              </div>
              <CardDescription className="mt-1">
                按顺序完成以下 5 项核心配置即可跑通「搜索 → 下载 → 整理 → 播放」全流程，全部完成后将自动收起
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setManualGuideExpanded(!guideExpanded)}>
              {guideExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              {guideExpanded ? '收起' : '展开'}
            </Button>
          </CardHeader>
          {guideExpanded && (
            <CardContent className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-5">
              {onboarding.steps.map((step) => (
                <button
                  key={step.key}
                  type="button"
                  data-testid={`onboarding-step-${step.key}`}
                  onClick={() => go(step.to, step.tab)}
                  className="flex flex-col justify-between rounded-xl border border-border bg-card p-3.5 text-left transition-colors hover:border-primary/45 cursor-pointer"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      {step.done ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      )}
                      <Badge variant={step.done ? 'success' : 'warning'}>{step.done ? '已完成' : '待配置'}</Badge>
                    </div>
                    <div className="mt-2.5 text-[13px] font-semibold">{step.title}</div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{step.description}</p>
                  </div>
                  <div className="mt-link mt-3 inline-flex items-center gap-1 text-xs font-medium">
                    {step.done ? '查看配置' : '去配置'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </div>
                </button>
              ))}
            </CardContent>
          )}
        </Card>
      )}

      {/* 核心依赖状态卡片（手机端两列） */}
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        {dependencyCards.map((item) => (
          <Card key={item.name} data-testid={`dependency-card-${item.key}`} className="flex flex-col justify-between">
            <CardHeader className="p-4 pb-2 sm:p-5 sm:pb-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <CardTitle className="text-sm">{item.name}</CardTitle>
                <Badge variant={item.variant}>{item.status}</Badge>
              </div>
              <CardDescription className="pt-1 text-xs">{item.detail}</CardDescription>
            </CardHeader>
            <CardContent className="px-4 pb-4 pt-1 sm:px-5 sm:pb-5">
              <button
                type="button"
                onClick={() => go(item.to, item.tab)}
                className="mt-link inline-flex items-center gap-1 text-xs font-medium hover:underline cursor-pointer"
              >
                前往管理 <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* 业务规模 5 项快捷统计卡 */}
      <div data-testid="dashboard-quick-stats" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {quickStatCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => go(card.to, card.tab)}
            className="flex flex-col items-start rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors hover:bg-secondary/50 cursor-pointer"
          >
            <span className="text-xs text-muted-foreground">{card.label}</span>
            <span className="mt-1 text-xl font-bold tabular-nums text-foreground">{card.value}</span>
          </button>
        ))}
      </div>

      {/* 待处理事项 + 服务器状态 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>待处理事项</CardTitle>
              <CardDescription className="mt-1">需人工核对或重试的异常项集中展示</CardDescription>
            </div>
            <Badge variant={pendingTotal > 0 ? 'warning' : 'success'}>
              {pendingTotal > 0 ? `${pendingTotal} 项待处理` : '一切正常'}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {pendingTotal === 0 ? (
              <div className="rounded-xl border border-border bg-secondary/40 px-4 py-6 text-center text-xs text-muted-foreground">
                当前没有失败任务、待确认入库或未确认告警。
              </div>
            ) : (
              <>
                {pending.failedJobs > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/25 bg-rose-500/[0.06] px-3.5 py-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                      <div>
                        <div className="text-sm font-medium">{pending.failedJobs} 个后台任务执行失败</div>
                        <div className="text-xs text-muted-foreground">前往运维任务列表查看详细错误并重试</div>
                      </div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => go('/ops', 'jobs')}>
                      查看并重试
                    </Button>
                  </div>
                )}
                {pending.candidates > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div>
                        <div className="text-sm font-medium">{pending.candidates} 个媒体候选等待确认入库</div>
                        <div className="text-xs text-muted-foreground">核对识别结果后可批量确认入库</div>
                      </div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => go('/organize', 'candidates')}>
                      前往确认
                    </Button>
                  </div>
                )}
                {pending.alerts > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div>
                        <div className="text-sm font-medium">{pending.alerts} 条运维告警尚未确认</div>
                        <div className="text-xs text-muted-foreground">前往运维备份与告警页面查看详情</div>
                      </div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => go('/ops', 'maintenance')}>
                      前往处理
                    </Button>
                  </div>
                )}
                {pending.pendingTransfers > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div>
                        <div className="text-sm font-medium">{pending.pendingTransfers} 个上传入库任务待处理</div>
                        <div className="text-xs text-muted-foreground">前往下载页上传入库标签核对进度或重试</div>
                      </div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => go('/downloads', 'uploads')}>
                      查看上传
                    </Button>
                  </div>
                )}
                {pending.manualDownloads > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div>
                        <div className="text-sm font-medium">{pending.manualDownloads} 个手动下载任务进行中或待确认</div>
                        <div className="text-xs text-muted-foreground">前往下载页手动下载标签查看状态</div>
                      </div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => go('/downloads', 'manual')}>
                      查看手动下载
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>服务器状态</CardTitle>
            <CardDescription>
              媒体文件 {summary?.counts?.mediaFiles ?? 0} 条 · 今日搜索 {summary?.counts?.todaySearches ?? 0} 次
              {runtime?.sampledAt ? ` · 采样于 ${new Date(runtime.sampledAt).toLocaleTimeString('zh-CN')}` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {runtime && !runtime.procAvailable ? (
              <div className="rounded-xl border border-border bg-secondary/50 px-4 py-5 text-center text-xs text-muted-foreground">
                当前环境无法读取主机指标
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {serverMetrics.map((m) => {
                  const Icon = m.icon
                  return (
                    <div key={m.label} className="rounded-xl bg-secondary/70 p-3">
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Icon className="h-3.5 w-3.5" /> {m.label}
                      </div>
                      <div className="mt-1 text-base font-semibold tabular-nums">{m.value}</div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 最近搜索 */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>最近搜索</CardTitle>
            <CardDescription className="mt-1">快速回到最近检索过的作品结果</CardDescription>
          </div>
          <Button variant="ghost" size="sm" onClick={() => go('/search', 'history')}>
            全部记录 <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </CardHeader>
        <CardContent>
          {recentSearches.length === 0 ? (
            <div className="rounded-xl border border-border bg-secondary/40 px-4 py-5 text-center text-xs text-muted-foreground">
              暂无搜索记录，前往「搜索」页检索影片或剧集资源。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {recentSearches.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => go(`/search/results/${encodeURIComponent(item.id)}`)}
                  className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5 text-left hover:bg-secondary/60 cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{item.keyword}</div>
                      <div className="text-xs text-muted-foreground">
                        {`命中 ${item.total} 条资源`}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
