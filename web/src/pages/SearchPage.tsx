import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Film,
  History,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react'
import { listConnections } from '@/api/connections'
import { formatDownloadTmdbLabel } from '@/api/downloads'
import { queryKeys } from '@/api/query-client'
import {
  classifySearchSubmitError,
  listDiscoverySources,
  listSearchRuns,
  searchTmdbMedia,
  startSearchRun,
  type MetadataItem,
  type SearchSubmitFailure,
} from '@/api/search'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/StateViews'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTabSearch } from '@/router/use-tab-search'

type SearchTab = 'query' | 'history' | 'discover'
const VALID_TABS: readonly SearchTab[] = ['query', 'history', 'discover']
const HISTORY_PAGE_SIZE = 15

function stateLabel(state: string): { label: string; variant: 'success' | 'warning' | 'destructive' | 'info' | 'secondary' } {
  switch (state) {
    case 'succeeded':
      return { label: '已完成', variant: 'success' }
    case 'partial':
      return { label: '部分完成', variant: 'warning' }
    case 'failed':
      return { label: '搜索失败', variant: 'destructive' }
    case 'running':
    case 'pending':
      return { label: '搜索中', variant: 'info' }
    default:
      return { label: state, variant: 'secondary' }
  }
}

export function SearchPage() {
  const { activeTab: tab, setTab } = useTabSearch('query', VALID_TABS)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const searchParams = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown>) ?? {},
  })
  const historyPage = Math.max(1, Number(searchParams.page) || 1)

  const [mode, setMode] = useState<'media' | 'site'>('media')
  const [tmdbQuery, setTmdbQuery] = useState('')
  const [tmdbType, setTmdbType] = useState<'auto' | 'movie' | 'series'>('auto')
  const [tmdbYear, setTmdbYear] = useState('')
  const [tmdbResults, setTmdbResults] = useState<MetadataItem[]>([])
  const [tmdbSearched, setTmdbSearched] = useState(false)
  const [tmdbCached, setTmdbCached] = useState(false)
  const [siteKeyword, setSiteKeyword] = useState('')
  const [submitFailure, setSubmitFailure] = useState<SearchSubmitFailure | null>(null)
  const [discoverKind, setDiscoverKind] = useState<'discover.source' | 'recommend.source'>('discover.source')
  const [historyFilter, setHistoryFilter] = useState('')
  const [discoverDetail, setDiscoverDetail] = useState<DiscoverySourceCard | null>(null)

  const connectionsQuery = useQuery({
    queryKey: queryKeys.connections.all,
    queryFn: listConnections,
  })
  const enabledSites = useMemo(
    () => (connectionsQuery.data ?? []).filter((c) => c.kind === 'ptsite' && c.enabled),
    [connectionsQuery.data],
  )

  const historyQuery = useQuery({
    queryKey: queryKeys.search.runs,
    queryFn: listSearchRuns,
  })

  const discoverQuery = useQuery({
    queryKey: queryKeys.search.discover(discoverKind),
    queryFn: () => listDiscoverySources(discoverKind),
    enabled: tab === 'discover',
  })

  const tmdbMutation = useMutation({
    mutationFn: (refresh: boolean) =>
      searchTmdbMedia({
        q: tmdbQuery.trim(),
        mediaType: tmdbType,
        year: tmdbYear,
        refresh,
      }),
    onSuccess: (res) => {
      setTmdbResults(res.items)
      setTmdbSearched(true)
      setTmdbCached(res.cached)
    },
  })

  // S1-05 / S1-15: Pure mutation state, zero persistent locks in localStorage/sessionStorage.
  // Clicking the same work again always works on the first click; 5xx/network error unlocks immediately.
  const startSearchMutation = useMutation({
    mutationFn: (payload: {
      keyword: string
      media?: { id: number; mediaType: string } | null
      refresh?: boolean
    }) =>
      startSearchRun({
        accountIds: [],
        keyword: payload.keyword.trim(),
        media: payload.media ?? null,
        refresh: Boolean(payload.refresh),
      }),
    onMutate: () => {
      setSubmitFailure(null)
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.search.runs })
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.recentSearches })
      void navigate({ to: '/search/results/$runId', params: { runId: data.id } })
    },
    onError: (err) => {
      setSubmitFailure(classifySearchSubmitError(err))
    },
  })

  const historyItems = historyQuery.data ?? []
  const totalHistoryPages = Math.max(1, Math.ceil(historyItems.length / HISTORY_PAGE_SIZE))
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages)
  const pagedHistory = historyItems.slice(
    (safeHistoryPage - 1) * HISTORY_PAGE_SIZE,
    safeHistoryPage * HISTORY_PAGE_SIZE,
  )

  const setHistoryPage = (nextPage: number) => {
    void navigate({
      to: '/search',
      search: { tab: 'history', page: nextPage } as never,
      replace: true,
    })
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="搜索"
        description="按 TMDB 作品身份或关键词检索全部已启用站点；投递前核对作品身份与做种要求"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void queryClient.invalidateQueries({ queryKey: queryKeys.search.runs })
              void queryClient.invalidateQueries({ queryKey: queryKeys.connections.all })
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as SearchTab)}>
        <TabsList>
          <TabsTrigger value="query">
            <Search className="mr-1.5 h-3.5 w-3.5" />
            资源搜索
          </TabsTrigger>
          <TabsTrigger value="history">
            <History className="mr-1.5 h-3.5 w-3.5" />
            搜索历史
            {historyItems.length > 0 && (
              <Badge variant="secondary" className="ml-1.5 tabular-nums">
                {historyItems.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="discover">
            <Compass className="mr-1.5 h-3.5 w-3.5" />
            发现推荐
          </TabsTrigger>
        </TabsList>

        {/* 1. 资源搜索 */}
        <TabsContent value="query" className="space-y-4">
          {submitFailure && (
            <div
              role="alert"
              className={`flex flex-col gap-3 rounded-xl border p-4 text-xs sm:flex-row sm:items-center sm:justify-between ${
                submitFailure.unknownOutcome
                  ? 'border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                  : 'border-rose-500/35 bg-rose-500/[0.06] text-rose-800 dark:text-rose-200'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-semibold">{submitFailure.title}</div>
                  <div className="mt-0.5 opacity-90">{submitFailure.description}</div>
                </div>
              </div>
              {submitFailure.unknownOutcome && (
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => {
                    setSubmitFailure(null)
                    void queryClient.invalidateQueries({ queryKey: queryKeys.search.runs })
                    setTab('history')
                  }}
                >
                  核对搜索历史
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          )}

          <Card>
            <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between space-y-0">
              <div>
                <CardTitle>发起站点检索</CardTitle>
                <CardDescription className="mt-1">
                  当前已启用 {enabledSites.length} 个站点；点击作品卡片或提交关键词即刻检索全部已启用站点
                </CardDescription>
              </div>
              <div className="inline-flex rounded-lg border border-border bg-secondary/60 p-0.5 text-xs" role="group" aria-label="搜索方式">
                <button
                  type="button"
                  aria-pressed={mode === 'media'}
                  onClick={() => setMode('media')}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                    mode === 'media'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  TMDB 媒体搜索
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'site'}
                  onClick={() => setMode('site')}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                    mode === 'site'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  站点直搜
                </button>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {mode === 'media' ? (
                <form
                  className="space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (tmdbQuery.trim()) tmdbMutation.mutate(false)
                  }}
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="space-y-1.5 sm:col-span-6">
                      <label htmlFor="tmdb-media-name" className="text-xs font-medium text-muted-foreground">
                        媒体名称
                      </label>
                      <Input
                        id="tmdb-media-name"
                        value={tmdbQuery}
                        onChange={(e) => setTmdbQuery(e.target.value)}
                        placeholder="输入电影或剧集名称，如 沙丘 / 权力的游戏"
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-3">
                      <label className="text-xs font-medium text-muted-foreground">类型</label>
                      <Select value={tmdbType} onValueChange={(v) => setTmdbType(v as 'auto' | 'movie' | 'series')}>
                        <SelectTrigger aria-label="媒体类型">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">自动识别</SelectItem>
                          <SelectItem value="movie">电影</SelectItem>
                          <SelectItem value="series">剧集</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5 sm:col-span-3">
                      <label htmlFor="tmdb-media-year" className="text-xs font-medium text-muted-foreground">
                        年份（可选）
                      </label>
                      <Input
                        id="tmdb-media-year"
                        value={tmdbYear}
                        maxLength={4}
                        inputMode="numeric"
                        onChange={(e) => setTmdbYear(e.target.value.replace(/\D/g, ''))}
                        placeholder="如 2026"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AsyncActionButton
                      type="submit"
                      size="sm"
                      pending={tmdbMutation.isPending}
                      pendingLabel="检索 TMDB..."
                      disabled={!tmdbQuery.trim()}
                    >
                      <Search className="h-3.5 w-3.5" />
                      搜索媒体
                    </AsyncActionButton>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={tmdbMutation.isPending || !tmdbQuery.trim()}
                      onClick={() => tmdbMutation.mutate(true)}
                    >
                      忽略 TMDB 缓存
                    </Button>
                    {tmdbSearched && (
                      <span className="text-xs text-muted-foreground">
                        {tmdbCached ? '本次命中 TMDB 缓存' : '已实时查询 TMDB'} · 共 {tmdbResults.length} 个候选
                      </span>
                    )}
                  </div>
                </form>
              ) : (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (siteKeyword.trim()) {
                      startSearchMutation.mutate({ keyword: siteKeyword, refresh: false })
                    }
                  }}
                >
                  <div className="space-y-1.5">
                    <label htmlFor="site-direct-keyword" className="text-xs font-medium text-muted-foreground">
                      资源关键词
                    </label>
                    <Input
                      id="site-direct-keyword"
                      value={siteKeyword}
                      onChange={(e) => setSiteKeyword(e.target.value)}
                      placeholder="输入影片名、剧集名、发布组或分辨率关键词"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AsyncActionButton
                      type="submit"
                      size="sm"
                      pending={startSearchMutation.isPending}
                      pendingLabel="正在提交..."
                      disabled={!siteKeyword.trim()}
                    >
                      <Search className="h-3.5 w-3.5" />
                      开始搜索
                    </AsyncActionButton>
                    <AsyncActionButton
                      type="button"
                      size="sm"
                      variant="outline"
                      pending={startSearchMutation.isPending}
                      pendingLabel="重新检索中..."
                      disabled={!siteKeyword.trim()}
                      onClick={() => startSearchMutation.mutate({ keyword: siteKeyword, refresh: true })}
                    >
                      忽略缓存重新搜索
                    </AsyncActionButton>
                  </div>
                </form>
              )}

              {tmdbMutation.error && <ErrorState title="TMDB 媒体搜索失败" error={tmdbMutation.error} />}

              {mode === 'media' && tmdbSearched && tmdbResults.length === 0 && (
                <EmptyState
                  icon={Film}
                  title="未找到匹配的 TMDB 作品"
                  description="请尝试更换中英文片名、清空年份筛选，或切换到「站点直搜」按关键词检索。"
                />
              )}

              {mode === 'media' && tmdbResults.length > 0 && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {tmdbResults.map((item) => (
                    <div
                      key={`${item.mediaType}-${item.id}`}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-secondary/35 p-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">{item.title}</span>
                          <Badge variant="secondary">{item.mediaType === 'series' ? '剧集' : '电影'}</Badge>
                          {item.year && <span className="text-xs text-muted-foreground tabular-nums">{item.year}</span>}
                          <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                            {formatDownloadTmdbLabel(item)}
                          </Badge>
                        </div>
                        {item.originalTitle && item.originalTitle !== item.title && (
                          <div className="text-xs text-muted-foreground">{item.originalTitle}</div>
                        )}
                        {item.overview && (
                          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{item.overview}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <AsyncActionButton
                          type="button"
                          size="sm"
                          pending={startSearchMutation.isPending}
                          pendingLabel="搜索中..."
                          onClick={() =>
                            startSearchMutation.mutate({
                              keyword: item.title,
                              media: { id: item.id, mediaType: item.mediaType },
                              refresh: false,
                            })
                          }
                        >
                          搜索资源
                          <ArrowRight className="h-3.5 w-3.5" />
                        </AsyncActionButton>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={startSearchMutation.isPending}
                          onClick={() =>
                            startSearchMutation.mutate({
                              keyword: item.title,
                              media: { id: item.id, mediaType: item.mediaType },
                              refresh: true,
                            })
                          }
                        >
                          忽略缓存
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. 搜索历史 */}
        <TabsContent value="history" className="space-y-4">
          {historyQuery.isLoading ? (
            <LoadingSkeleton rows={5} cards={0} />
          ) : historyQuery.isError ? (
            <ErrorState title="搜索历史加载失败" error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />
          ) : historyItems.length === 0 ? (
            <EmptyState
              icon={History}
              title="暂无搜索历史"
              description="发起资源搜索后，历史快照会保存在这里，随时可查看或重新搜索。"
              actionLabel="立即搜索"
              onAction={() => setTab('query')}
            />
          ) : (
            <Card>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                <div>
                  <CardTitle>搜索历史记录</CardTitle>
                  <CardDescription className="mt-1">共 {historyItems.length} 条记录，点击任意记录查看结果快照</CardDescription>
                </div>
                <Input
                  aria-label="筛选搜索历史"
                  value={historyFilter}
                  onChange={(e) => {
                    setHistoryFilter(e.target.value)
                    setHistoryPage(1)
                  }}
                  placeholder="按关键词筛选历史..."
                  className="h-8 w-48 text-xs"
                />
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(historyFilter.trim()
                    ? historyItems.filter((r) => r.keyword.toLowerCase().includes(historyFilter.trim().toLowerCase()))
                    : pagedHistory
                  ).map((run) => {
                    const st = stateLabel(run.state)
                    return (
                      <button
                        key={run.id}
                        type="button"
                        onClick={() => void navigate({ to: '/search/results/$runId', params: { runId: run.id } })}
                        className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-secondary/50 cursor-pointer"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-foreground">{run.keyword}</span>
                            <Badge variant={st.variant}>{st.label}</Badge>
                          </div>
                          <div className="text-xs text-muted-foreground tabular-nums">
                            命中 {run.total} 条资源 · {new Date(run.createdAt).toLocaleString('zh-CN')}
                          </div>
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </button>
                    )
                  })}
                </div>

                {totalHistoryPages > 1 && (
                  <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      第 {safeHistoryPage} / {totalHistoryPages} 页
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={safeHistoryPage <= 1}
                        onClick={() => setHistoryPage(safeHistoryPage - 1)}
                      >
                        上一页
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={safeHistoryPage >= totalHistoryPages}
                        onClick={() => setHistoryPage(safeHistoryPage + 1)}
                      >
                        下一页
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* 3. 发现推荐 */}
        <TabsContent value="discover" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-border bg-secondary/60 p-0.5 text-xs">
              <button
                type="button"
                aria-pressed={discoverKind === 'discover.source'}
                onClick={() => setDiscoverKind('discover.source')}
                className={`rounded-md px-3 py-1.5 font-medium cursor-pointer ${
                  discoverKind === 'discover.source'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                发现
              </button>
              <button
                type="button"
                aria-pressed={discoverKind === 'recommend.source'}
                onClick={() => setDiscoverKind('recommend.source')}
                className={`rounded-md px-3 py-1.5 font-medium cursor-pointer ${
                  discoverKind === 'recommend.source'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                推荐
              </button>
            </div>
          </div>

          {discoverQuery.isLoading ? (
            <LoadingSkeleton rows={4} cards={0} />
          ) : discoverQuery.isError ? (
            <ErrorState title="发现推荐加载失败" error={discoverQuery.error} onRetry={() => void discoverQuery.refetch()} />
          ) : (discoverQuery.data?.items?.length ?? 0) === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="暂无发现推荐内容"
              description="在「插件」页启用发现或推荐数据源插件后，可在此浏览热门与推荐影视并一键搜索资源。"
              actionLabel="前往插件管理"
              onAction={() => void navigate({ to: '/plugins' })}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(discoverQuery.data?.items ?? []).map((card) => (
                <Card key={`${card.instanceId}-${card.mediaType}-${card.tmdbId}`} className="overflow-hidden">
                  <CardContent className="flex flex-col justify-between gap-3 p-4">
                    <div className="flex gap-3">
                      {card.posterUrl && (
                        <img
                          src={card.posterUrl}
                          alt={card.title}
                          loading="lazy"
                          className="h-24 w-16 shrink-0 rounded-lg object-cover bg-secondary"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setDiscoverDetail(card)}
                            className="truncate text-left text-sm font-semibold hover:text-primary hover:underline cursor-pointer"
                          >
                            {card.title}
                          </button>
                          <Badge variant="secondary">{card.mediaType === 'series' ? '剧集' : '电影'}</Badge>
                        </div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                          {card.year > 0 ? `${card.year} · ` : ''}
                          TMDB {card.tmdbId} · 来源 {card.source || '插件'}
                        </div>
                        {card.overview && (
                          <p className="line-clamp-2 text-[11px] text-muted-foreground">{card.overview}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setDiscoverDetail(card)}>
                        详情
                      </Button>
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        pending={startSearchMutation.isPending}
                        disabled={!card.tmdbId}
                        onClick={() =>
                          startSearchMutation.mutate({
                            keyword: card.title,
                            media: { id: card.tmdbId, mediaType: card.mediaType || 'movie' },
                            refresh: false,
                          })
                        }
                      >
                        搜索资源
                        <ArrowRight className="h-3.5 w-3.5" />
                      </AsyncActionButton>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {discoverDetail && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setDiscoverDetail(null)}
        >
          <div
            className="w-full max-w-lg space-y-3 rounded-2xl border border-border bg-card p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-foreground">{discoverDetail.title}</h3>
                <div className="mt-1 text-xs text-muted-foreground">
                  {discoverDetail.mediaType === 'series' ? '剧集' : '电影'}
                  {discoverDetail.year > 0 ? ` · ${discoverDetail.year}` : ''} · TMDB {discoverDetail.tmdbId} · 来源{' '}
                  {discoverDetail.source || '插件'}
                </div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setDiscoverDetail(null)}>
                关闭
              </Button>
            </div>
            {discoverDetail.overview && (
              <p className="text-xs leading-relaxed text-muted-foreground">{discoverDetail.overview}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="outline" onClick={() => setDiscoverDetail(null)}>
                关闭
              </Button>
              <AsyncActionButton
                size="sm"
                pending={startSearchMutation.isPending}
                disabled={!discoverDetail.tmdbId}
                onClick={() => {
                  const c = discoverDetail
                  setDiscoverDetail(null)
                  startSearchMutation.mutate({
                    keyword: c.title,
                    media: { id: c.tmdbId, mediaType: c.mediaType || 'movie' },
                    refresh: false,
                  })
                }}
              >
                立即搜索资源
              </AsyncActionButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
