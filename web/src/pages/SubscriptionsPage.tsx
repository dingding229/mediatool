import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  CalendarClock,
  FlaskConical,
  Film,
  History,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import { listConnections } from '@/api/connections'
import { formatDownloadTmdbLabel } from '@/api/downloads'
import { queryKeys } from '@/api/query-client'
import { searchTmdbMedia, type MetadataItem } from '@/api/search'
import {
  buildSubscriptionUpsertInput,
  createSubscription,
  deleteSubscription,
  evaluateSubscription,
  formatEpisodeList,
  formatKeywordList,
  getSubscriptionRun,
  listSubscriptionHistory,
  listSubscriptions,
  updateSubscription,
  type SubscriptionRecord,
} from '@/api/subscriptions'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/StateViews'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/sonner'
import { useTabSearch } from '@/router/use-tab-search'

type SubscriptionTab = 'list' | 'history'
const VALID_TABS: readonly SubscriptionTab[] = ['list', 'history']
const PAGE_SIZE = 25

function runStateBadge(state: string): { label: string; variant: 'success' | 'warning' | 'destructive' | 'info' | 'secondary' } {
  switch (state) {
    case 'succeeded':
      return { label: '成功', variant: 'success' }
    case 'failed':
      return { label: '失败', variant: 'destructive' }
    case 'running':
    case 'pending':
      return { label: '运行中', variant: 'info' }
    case 'cancelled':
      return { label: '已取消', variant: 'secondary' }
    case 'needs_refresh':
      return { label: '需刷新重试', variant: 'warning' }
    default:
      return { label: state || '尚未运行', variant: 'secondary' }
  }
}

export function SubscriptionsPage() {
  const { activeTab: tab, setTab } = useTabSearch('list', VALID_TABS)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const searchParams = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown>) ?? {},
  })
  const page = Math.max(1, Number(searchParams.page) || 1)

  const [scope, setScope] = useState<'current' | 'history'>('current')
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'paused'>('all')
  const [searchKeyword, setSearchKeyword] = useState('')
  const [selectedHistorySubId, setSelectedHistorySubId] = useState<string>('')
  const [historyPage, setHistoryPage] = useState(1)
  const [decisionFilter, setDecisionFilter] = useState<'all' | 'matched' | 'confirm' | 'skipped'>('all')
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SubscriptionRecord | null>(null)

  // Editor dialog state
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<SubscriptionRecord | null>(null)
  const [tmdbQuery, setTmdbQuery] = useState('')
  const [tmdbType, setTmdbType] = useState<'movie' | 'series'>('movie')
  const [tmdbIdInput, setTmdbIdInput] = useState('')
  const [chosenMedia, setChosenMedia] = useState<MetadataItem | null>(null)
  const [tmdbCandidates, setTmdbCandidates] = useState<MetadataItem[]>([])
  const [ruleKeyword, setRuleKeyword] = useState('')
  const [ruleResolution, setRuleResolution] = useState('any')
  const [ruleSource, setRuleSource] = useState('search')
  const [ruleReleaseSource, setRuleReleaseSource] = useState('any')
  const [ruleCodec, setRuleCodec] = useState('any')
  const [ruleRejectHR, setRuleRejectHR] = useState(false)
  const [ruleIncludeHistory, setRuleIncludeHistory] = useState(false)
  const [ruleFreeOnly, setRuleFreeOnly] = useState(false)
  const [ruleRegexKeywords, setRuleRegexKeywords] = useState(false)
  const [ruleSeason, setRuleSeason] = useState('1')
  const [ruleEpisodesText, setRuleEpisodesText] = useState('')
  const [ruleIncludeText, setRuleIncludeText] = useState('')
  const [ruleExcludeText, setRuleExcludeText] = useState('')
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([])
  const [enabled, setEnabled] = useState(true)

  const listParams = useMemo(
    () => ({
      page,
      pageSize: PAGE_SIZE,
      q: searchKeyword.trim() || undefined,
      status: statusFilter === 'all' ? undefined : statusFilter,
      view: scope,
    }),
    [page, searchKeyword, statusFilter, scope],
  )

  const subsQuery = useQuery({
    queryKey: queryKeys.subscriptions.list(listParams),
    queryFn: () => listSubscriptions(listParams),
  })

  const connectionsQuery = useQuery({
    queryKey: queryKeys.connections.all,
    queryFn: listConnections,
  })
  const ptSites = useMemo(
    () => (connectionsQuery.data ?? []).filter((c) => c.kind === 'ptsite' && c.enabled),
    [connectionsQuery.data],
  )

  const items = subsQuery.data?.items ?? []
  const total = subsQuery.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const activeHistorySubId = selectedHistorySubId || items[0]?.id || ''
  const historyQuery = useQuery({
    queryKey: queryKeys.subscriptions.history(activeHistorySubId, historyPage),
    queryFn: () => listSubscriptionHistory(activeHistorySubId, { page: historyPage, pageSize: 25 }),
    enabled: tab === 'history' && Boolean(activeHistorySubId),
  })

  const runDetailQuery = useQuery({
    queryKey: queryKeys.subscriptions.run(selectedRunId ?? ''),
    queryFn: () => getSubscriptionRun(selectedRunId!),
    enabled: Boolean(selectedRunId),
    refetchInterval: (query) => {
      const st = query.state.data?.state
      return st === 'pending' || st === 'running' ? 1200 : false
    },
  })

  const lookupTmdbMutation = useMutation({
    mutationFn: () => searchTmdbMedia({ q: tmdbQuery.trim(), mediaType: tmdbType }),
    onSuccess: (res) => setTmdbCandidates(res.items),
  })

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['subscriptions'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.summary })
  }

  const openCreateDialog = () => {
    setEditing(null)
    setTmdbQuery('')
    setTmdbType('movie')
    setTmdbIdInput('')
    setChosenMedia(null)
    setTmdbCandidates([])
    setRuleKeyword('')
    setRuleResolution('any')
    setRuleSource('search')
    setRuleReleaseSource('any')
    setRuleCodec('any')
    setRuleRejectHR(false)
    setRuleIncludeHistory(false)
    setRuleFreeOnly(false)
    setRuleRegexKeywords(false)
    setRuleSeason('1')
    setRuleEpisodesText('')
    setRuleIncludeText('')
    setRuleExcludeText('')
    setSelectedAccountIds(ptSites.map((s) => s.id))
    setEnabled(true)
    setEditorOpen(true)
  }

  const openEditDialog = (rec: SubscriptionRecord) => {
    setEditing(rec)
    setTmdbQuery(rec.title)
    setTmdbType(rec.media?.mediaType === 'series' ? 'series' : 'movie')
    setTmdbIdInput(String(rec.media?.id ?? ''))
    setChosenMedia(rec.media)
    setTmdbCandidates([])
    setRuleKeyword(rec.rules?.keyword ?? '')
    setRuleResolution(rec.rules?.resolution || 'any')
    setRuleSource(rec.source || 'search')
    setRuleReleaseSource(rec.rules?.source || 'any')
    setRuleCodec(rec.rules?.codec || 'any')
    setRuleRejectHR(Boolean(rec.rules?.rejectHR))
    setRuleIncludeHistory(Boolean(rec.rules?.includeHistory))
    setRuleFreeOnly(Boolean(rec.rules?.freeOnly))
    setRuleRegexKeywords(Boolean(rec.rules?.regexKeywords))
    setRuleSeason(String(rec.rules?.season ?? 1))
    setRuleEpisodesText(formatEpisodeList(rec.rules?.episodes))
    setRuleIncludeText(formatKeywordList(rec.rules?.include))
    setRuleExcludeText(formatKeywordList(rec.rules?.exclude))
    setSelectedAccountIds(
      rec.rules?.accountIds && rec.rules.accountIds.length > 0
        ? rec.rules.accountIds
        : ptSites.map((s) => s.id),
    )
    setEnabled(rec.enabled)
    setEditorOpen(true)
  }

  const toggleAccountId = (id: string) => {
    setSelectedAccountIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const tmdbId = chosenMedia?.id ?? Number.parseInt(tmdbIdInput.trim(), 10)
      const mediaType: 'movie' | 'series' = (chosenMedia?.mediaType || tmdbType) === 'series' ? 'series' : 'movie'
      const built = buildSubscriptionUpsertInput({
        tmdbId,
        mediaType,
        titleFallback: chosenMedia?.title || tmdbQuery.trim(),
        enabled,
        source: ruleSource || 'search',
        revision: editing?.revision ?? 0,
        accountIds: selectedAccountIds,
        availableAccountCount: ptSites.length,
        keyword: ruleKeyword,
        resolution: ruleResolution,
        releaseSource: ruleReleaseSource,
        codec: ruleCodec,
        rejectHR: ruleRejectHR,
        freeOnly: ruleFreeOnly,
        regexKeywords: ruleRegexKeywords,
        includeText: ruleIncludeText,
        excludeText: ruleExcludeText,
        season: Number.isFinite(Number.parseInt(ruleSeason, 10)) ? Number.parseInt(ruleSeason, 10) : 1,
        episodesText: ruleEpisodesText,
        includeHistory: ruleIncludeHistory,
      })
      if (built.error || !built.input) {
        throw new Error(built.error ?? '订阅表单校验失败')
      }
      if (editing) {
        return updateSubscription(editing.id, built.input)
      }
      return createSubscription(built.input)
    },
    onSuccess: () => {
      setEditorOpen(false)
      invalidateAll()
      toast.success(editing ? '订阅已更新' : '订阅已创建')
    },
  })

  const toggleMutation = useMutation({
    mutationFn: (rec: SubscriptionRecord) =>
      updateSubscription(rec.id, {
        tmdbId: rec.media.id,
        mediaType: rec.media.mediaType,
        enabled: !rec.enabled,
        intervalMinutes: rec.intervalMinutes || 30,
        source: rec.source || 'search',
        revision: rec.revision,
        rules: rec.rules,
      }),
    onSuccess: (updated) => {
      invalidateAll()
      toast.success(updated.enabled ? '已启用订阅' : '已停用订阅')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '切换订阅状态失败')
    },
  })

  const evaluateMutation = useMutation({
    mutationFn: ({ id, preview }: { id: string; preview: boolean }) => evaluateSubscription(id, preview),
    onSuccess: (data, vars) => {
      invalidateAll()
      if (vars.preview && data.id) {
        setSelectedRunId(data.id)
      }
      toast.success(vars.preview ? '规则预演已提交' : '已触发立即执行')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '触发订阅执行失败')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteSubscription(id),
    onSuccess: () => {
      setDeleteTarget(null)
      invalidateAll()
      toast.success('订阅已删除')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '删除订阅失败')
    },
  })

  const setPage = (nextPage: number) => {
    void navigate({
      to: '/subscriptions',
      search: { tab: 'list', page: nextPage } as never,
      replace: true,
    })
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="订阅"
        description="选择关注的电影或剧集并配置筛选规则，自动跟进新发布的匹配资源"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={invalidateAll}>
              <RefreshCw className="h-3.5 w-3.5" />
              刷新
            </Button>
            <Button size="sm" onClick={openCreateDialog}>
              <Plus className="h-3.5 w-3.5" />
              新建订阅
            </Button>
          </>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as SubscriptionTab)}>
        <TabsList>
          <TabsTrigger value="list">
            <CalendarClock className="mr-1.5 h-3.5 w-3.5" />
            订阅列表
            <Badge variant="secondary" className="ml-1.5 tabular-nums">
              {total}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="history">
            <History className="mr-1.5 h-3.5 w-3.5" />
            执行记录
          </TabsTrigger>
        </TabsList>

        {/* 1. 订阅列表 */}
        <TabsContent value="list" className="space-y-4">
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label="搜索订阅"
                    value={searchKeyword}
                    onChange={(e) => setSearchKeyword(e.target.value)}
                    placeholder="按片名筛选订阅"
                    className="h-8 w-48 text-xs"
                  />
                  <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as 'all' | 'enabled' | 'paused')}>
                    <SelectTrigger aria-label="订阅状态筛选" className="h-8 w-28 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部状态</SelectItem>
                      <SelectItem value="enabled">已启用</SelectItem>
                      <SelectItem value="paused">已停用</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={scope} onValueChange={(v) => setScope(v as 'current' | 'history')}>
                    <SelectTrigger aria-label="订阅范围" className="h-8 w-28 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="current">当前订阅</SelectItem>
                      <SelectItem value="history">已归档</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">共 {total} 条订阅</span>
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              {subsQuery.isLoading ? (
                <LoadingSkeleton rows={4} cards={0} />
              ) : subsQuery.isError ? (
                <ErrorState title="订阅列表加载失败" error={subsQuery.error} onRetry={() => void subsQuery.refetch()} />
              ) : items.length === 0 ? (
                <EmptyState
                  icon={CalendarClock}
                  title="还没有订阅任务"
                  description="新建订阅并设置分辨率、免费与做种人数等规则，系统将按计划自动检出并投递。"
                  actionLabel="新建订阅"
                  onAction={openCreateDialog}
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {items.map((rec) => {
                    const st = runStateBadge(rec.lastState)
                    return (
                      <div
                        key={rec.id}
                        className="flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Film className="h-4 w-4 shrink-0 text-primary" />
                            <span className="truncate text-sm font-semibold text-foreground">{rec.title}</span>
                            <Badge variant={rec.enabled ? 'success' : 'secondary'}>
                              {rec.enabled ? '已启用' : '已停用'}
                            </Badge>
                            <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                              {formatDownloadTmdbLabel(rec.media)}
                            </Badge>
                            <Badge variant={st.variant}>{st.label}</Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                            <span>{rec.media?.mediaType === 'series' ? `剧集 · 第 ${rec.rules?.season || 1} 季` : '电影'}</span>
                            {rec.rules?.episodes && rec.rules.episodes.length > 0 && (
                              <span>集数 {formatEpisodeList(rec.rules.episodes)}</span>
                            )}
                            {rec.rules?.resolution && <span>{rec.rules.resolution}</span>}
                            {rec.rules?.freeOnly && <span>仅免费</span>}
                            {rec.rules?.regexKeywords && <span>RE2 正则</span>}
                            <span>
                              下次执行：
                              {rec.nextRunAt === null
                                ? '计划已结束'
                                : new Date(rec.nextRunAt).toLocaleString('zh-CN')}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Switch
                            checked={rec.enabled}
                            disabled={toggleMutation.isPending}
                            onCheckedChange={() => toggleMutation.mutate(rec)}
                            aria-label={`切换 ${rec.title} 启停`}
                          />
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={
                              evaluateMutation.isPending &&
                              evaluateMutation.variables?.id === rec.id &&
                              evaluateMutation.variables?.preview === true
                            }
                            pendingLabel="预演中..."
                            onClick={() => evaluateMutation.mutate({ id: rec.id, preview: true })}
                          >
                            <FlaskConical className="h-3.5 w-3.5" />
                            规则预演
                          </AsyncActionButton>
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={
                              evaluateMutation.isPending &&
                              evaluateMutation.variables?.id === rec.id &&
                              evaluateMutation.variables?.preview === false
                            }
                            pendingLabel="执行中..."
                            onClick={() => evaluateMutation.mutate({ id: rec.id, preview: false })}
                          >
                            <Play className="h-3.5 w-3.5" />
                            立即执行
                          </AsyncActionButton>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setSelectedHistorySubId(rec.id)
                              setTab('history')
                            }}
                          >
                            <History className="h-3.5 w-3.5" />
                            记录
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => openEditDialog(rec)}>
                            <Pencil className="h-3.5 w-3.5" />
                            编辑
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                            onClick={() => setDeleteTarget(rec)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            删除
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    第 {page} / {totalPages} 页 · 共 {total} 条
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                      上一页
                    </Button>
                    <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. 执行记录 */}
        <TabsContent value="history" className="space-y-4">
          <Card>
            <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between space-y-0">
              <div>
                <CardTitle>订阅执行记录</CardTitle>
                <CardDescription className="mt-1">查看每次自动运行或规则预演的资源命中与决策明细</CardDescription>
              </div>
              {items.length > 0 && (
                <Select value={activeHistorySubId} onValueChange={setSelectedHistorySubId}>
                  <SelectTrigger aria-label="选择订阅查看记录" className="w-56 text-xs">
                    <SelectValue placeholder="选择订阅" />
                  </SelectTrigger>
                  <SelectContent>
                    {items.map((rec) => (
                      <SelectItem key={rec.id} value={rec.id}>
                        {rec.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </CardHeader>
            <CardContent>
              {!activeHistorySubId ? (
                <EmptyState
                  icon={History}
                  title="暂无可查看的订阅记录"
                  description="请先创建并执行订阅任务。"
                  actionLabel="前往订阅列表"
                  onAction={() => setTab('list')}
                />
              ) : historyQuery.isLoading ? (
                <LoadingSkeleton rows={4} cards={0} />
              ) : historyQuery.isError ? (
                <ErrorState title="执行记录加载失败" error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />
              ) : (historyQuery.data?.items?.length ?? 0) === 0 ? (
                <EmptyState
                  icon={History}
                  title="该订阅尚无执行记录"
                  description="点击订阅行的「立即执行」后，将在此展示详细运行结果。"
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(historyQuery.data?.items ?? []).map((run) => {
                    const st = runStateBadge(run.state)
                    return (
                      <div key={run.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-foreground">
                              {run.preview ? '规则预演' : '正式执行'}
                            </span>
                            <Badge variant={st.variant}>{st.label}</Badge>
                          </div>
                          <div className="text-muted-foreground tabular-nums">
                            {new Date(run.createdAt).toLocaleString('zh-CN')}
                          </div>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => setSelectedRunId(run.id)}>
                          查看决策明细
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )}
              {(historyQuery.data?.total ?? 0) > 25 && (
                <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    第 {historyPage} / {Math.max(1, Math.ceil((historyQuery.data?.total ?? 0) / 25))} 页 · 共{' '}
                    {historyQuery.data?.total ?? 0} 条
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={historyPage <= 1}
                      onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    >
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={historyPage * 25 >= (historyQuery.data?.total ?? 0)}
                      onClick={() => setHistoryPage((p) => p + 1)}
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 新建 / 编辑订阅弹窗 */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑订阅' : '新建订阅'}</DialogTitle>
            <DialogDescription>指定 TMDB 作品身份与资源筛选规则，自动跟进匹配的新资源。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {saveMutation.error && <ErrorState title="保存订阅失败" error={saveMutation.error} />}

            {!editing && (
              <div className="space-y-2.5 rounded-xl border border-border p-3.5">
                <div className="text-xs font-medium text-muted-foreground">1. 选择关注的电影或剧集</div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Select value={tmdbType} onValueChange={(v) => setTmdbType(v as 'movie' | 'series')}>
                    <SelectTrigger aria-label="订阅媒体类型" className="sm:w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="movie">电影</SelectItem>
                      <SelectItem value="series">剧集</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    aria-label="搜索作品名称"
                    value={tmdbQuery}
                    onChange={(e) => setTmdbQuery(e.target.value)}
                    placeholder="输入片名检索 TMDB"
                  />
                  <AsyncActionButton
                    type="button"
                    size="sm"
                    variant="outline"
                    pending={lookupTmdbMutation.isPending}
                    disabled={!tmdbQuery.trim()}
                    onClick={() => lookupTmdbMutation.mutate()}
                  >
                    <Search className="h-3.5 w-3.5" />
                    检索
                  </AsyncActionButton>
                </div>

                {tmdbCandidates.length > 0 && (
                  <div className="max-h-40 space-y-1.5 overflow-y-auto">
                    {tmdbCandidates.map((item) => {
                      const active = chosenMedia?.id === item.id && chosenMedia?.mediaType === item.mediaType
                      return (
                        <button
                          key={`${item.mediaType}-${item.id}`}
                          type="button"
                          onClick={() => {
                            setChosenMedia(item)
                            setTmdbIdInput(String(item.id))
                            if (!ruleKeyword) setRuleKeyword(item.title)
                          }}
                          className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs cursor-pointer ${
                            active ? 'border-primary bg-[var(--accent-soft)]' : 'border-border hover:bg-secondary/60'
                          }`}
                        >
                          <span className="truncate font-medium">
                            {item.title} · {item.year || '年份未知'} · {formatDownloadTmdbLabel(item)}
                          </span>
                          <Badge variant={active ? 'default' : 'outline'}>{active ? '已选' : '选择'}</Badge>
                        </button>
                      )
                    })}
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="sub-tmdb-id" className="text-xs font-medium text-muted-foreground">
                    或直接填写 TMDB ID
                  </label>
                  <Input
                    id="sub-tmdb-id"
                    inputMode="numeric"
                    value={tmdbIdInput}
                    onChange={(e) => {
                      setTmdbIdInput(e.target.value.replace(/\D/g, ''))
                      setChosenMedia(null)
                    }}
                    placeholder="如 693134"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="sub-keyword" className="text-xs font-medium text-muted-foreground">
                  资源匹配关键词
                </label>
                <Input
                  id="sub-keyword"
                  value={ruleKeyword}
                  onChange={(e) => setRuleKeyword(e.target.value)}
                  placeholder="默认使用作品标题"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">分辨率偏好</label>
                <Select value={ruleResolution} onValueChange={setRuleResolution}>
                  <SelectTrigger aria-label="分辨率偏好">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">不限分辨率</SelectItem>
                    <SelectItem value="4320p">4320p (8K)</SelectItem>
                    <SelectItem value="2160p">2160p (4K)</SelectItem>
                    <SelectItem value="1440p">1440p (2K)</SelectItem>
                    <SelectItem value="1080p">1080p</SelectItem>
                    <SelectItem value="1080i">1080i</SelectItem>
                    <SelectItem value="720p">720p</SelectItem>
                    <SelectItem value="576p">576p</SelectItem>
                    <SelectItem value="480p">480p</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">发现方式</label>
                <Select value={ruleSource} onValueChange={setRuleSource}>
                  <SelectTrigger aria-label="发现方式">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="search">周期站点搜索</SelectItem>
                    <SelectItem value="rss">RSS 订阅监控</SelectItem>
                    <SelectItem value="both">搜索 + RSS 双通道</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">资源来源偏好</label>
                <Select value={ruleReleaseSource} onValueChange={setRuleReleaseSource}>
                  <SelectTrigger aria-label="资源来源偏好">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">不限来源</SelectItem>
                    <SelectItem value="BluRay">BluRay</SelectItem>
                    <SelectItem value="Remux">Remux</SelectItem>
                    <SelectItem value="WEB-DL">WEB-DL</SelectItem>
                    <SelectItem value="WEBRip">WEBRip</SelectItem>
                    <SelectItem value="HDTV">HDTV</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">视频编码偏好</label>
                <Select value={ruleCodec} onValueChange={setRuleCodec}>
                  <SelectTrigger aria-label="视频编码偏好">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">不限编码</SelectItem>
                    <SelectItem value="H265">H.265 / HEVC</SelectItem>
                    <SelectItem value="H264">H.264 / AVC</SelectItem>
                    <SelectItem value="AV1">AV1</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {(chosenMedia?.mediaType || tmdbType) === 'series' && (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="sub-season" className="text-xs font-medium text-muted-foreground">
                      追更季数（0 表示特别篇）
                    </label>
                    <Input
                      id="sub-season"
                      type="number"
                      min={0}
                      value={ruleSeason}
                      onChange={(e) => setRuleSeason(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="sub-episodes" className="text-xs font-medium text-muted-foreground">
                      目标集数（留空表示整季）
                    </label>
                    <Input
                      id="sub-episodes"
                      value={ruleEpisodesText}
                      onChange={(e) => setRuleEpisodesText(e.target.value)}
                      placeholder="如 1-6, 8"
                    />
                  </div>
                </>
              )}
              <div className="space-y-1.5">
                <label htmlFor="sub-include" className="text-xs font-medium text-muted-foreground">
                  包含关键词（逗号或换行分隔）
                </label>
                <Input
                  id="sub-include"
                  value={ruleIncludeText}
                  onChange={(e) => setRuleIncludeText(e.target.value)}
                  placeholder="如 HDR, Atmos"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="sub-exclude" className="text-xs font-medium text-muted-foreground">
                  排除关键词（逗号或换行分隔）
                </label>
                <Input
                  id="sub-exclude"
                  value={ruleExcludeText}
                  onChange={(e) => setRuleExcludeText(e.target.value)}
                  placeholder="如 CAM, TC"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-secondary/30 px-3 py-2.5 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ruleRejectHR}
                  onChange={(e) => setRuleRejectHR(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--accent)]"
                />
                <span>自动拒绝 H&amp;R 种子</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ruleIncludeHistory}
                  onChange={(e) => setRuleIncludeHistory(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--accent)]"
                />
                <span>首次 RSS 允许补抓历史条目</span>
              </label>
            </div>

            <div className="space-y-2 rounded-xl border border-border p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">监控 PT 站点（{selectedAccountIds.length} / {ptSites.length}）</span>
                {ptSites.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="text-primary underline cursor-pointer"
                      onClick={() => setSelectedAccountIds(ptSites.map((s) => s.id))}
                    >
                      全选
                    </button>
                    <button
                      type="button"
                      className="text-muted-foreground underline cursor-pointer"
                      onClick={() => setSelectedAccountIds([])}
                    >
                      清空
                    </button>
                  </div>
                )}
              </div>
              {ptSites.length === 0 ? (
                <p className="text-muted-foreground">暂无已启用的 PT 站点，请先在「站点」页添加并启用站点。</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {ptSites.map((site) => {
                    const checked = selectedAccountIds.includes(site.id)
                    return (
                      <label
                        key={site.id}
                        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 cursor-pointer ${
                          checked ? 'border-primary bg-[var(--accent-soft)] text-foreground' : 'border-border text-muted-foreground'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAccountId(site.id)}
                          aria-label={`选择站点 ${site.name}`}
                          className="h-3.5 w-3.5 accent-primary"
                        />
                        <span>{site.name}</span>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="space-y-2 rounded-xl border border-border bg-secondary/40 px-3 py-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ruleFreeOnly}
                      onChange={(e) => setRuleFreeOnly(e.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                    <span>仅下载免费促销资源</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ruleRegexKeywords}
                      onChange={(e) => setRuleRegexKeywords(e.target.checked)}
                      aria-label="包含/排除词使用 RE2 正则模式"
                      className="h-4 w-4 accent-primary"
                    />
                    <span>RE2 正则模式</span>
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <span>启用该订阅</span>
                  <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="启用该订阅" />
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground" data-testid="subscription-re2-help">
                RE2 正则模式说明：勾选后，包含/排除关键词按 RE2 正则匹配资源标题，区分大小写，可在开头加{' '}
                <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[10px]">(?i)</code>{' '}
                忽略大小写；不勾选时按普通文字匹配，不区分大小写。
              </p>
            </div>

            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/20 px-3 py-2 text-xs text-muted-foreground"
              data-testid="subscription-global-schedule-hint"
            >
              <span>订阅检查间隔在 设置 → 搜索订阅 统一配置。</span>
              <Link
                to="/settings"
                search={{ tab: 'automation' } as never}
                onClick={() => setEditorOpen(false)}
                className="font-medium text-primary underline"
              >
                前往 设置 → 搜索订阅
              </Link>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setEditorOpen(false)}>
              取消
            </Button>
            <AsyncActionButton
              size="sm"
              pending={saveMutation.isPending}
              pendingLabel="保存中..."
              onClick={() => saveMutation.mutate()}
            >
              保存订阅
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 运行决策明细弹窗 */}
      <Dialog open={Boolean(selectedRunId)} onOpenChange={(o) => !o && setSelectedRunId(null)}>
        <DialogContent className="max-w-[600px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span>{runDetailQuery.data?.preview ? '规则预演结果' : '订阅运行决策明细'}</span>
              {runDetailQuery.data?.state && (
                <Badge variant={runStateBadge(runDetailQuery.data.state).variant}>
                  {runStateBadge(runDetailQuery.data.state).label}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>
              {runDetailQuery.data?.preview
                ? '规则预演仅校验站点检索与规则匹配结果，不会创建下载任务。'
                : '展示本次检索命中的资源及逐条规则筛选结论。'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {runDetailQuery.isLoading ? (
              <LoadingSkeleton rows={3} cards={0} />
            ) : runDetailQuery.isError ? (
              <ErrorState title="读取运行明细失败" error={runDetailQuery.error} />
            ) : (runDetailQuery.data?.decisions?.length ?? 0) === 0 ? (
              <div
                className="rounded-xl border border-border bg-secondary/40 p-4 text-center text-xs text-muted-foreground"
                data-testid="subscription-run-empty"
              >
                {runDetailQuery.data?.state === 'pending' || runDetailQuery.data?.state === 'running'
                  ? '规则预演正在后台执行，结果将自动刷新...'
                  : '本次运行已完成，未产生资源决策记录。'}
              </div>
            ) : (() => {
              const allDecisions = runDetailQuery.data?.decisions ?? []
              const filteredDecisions = allDecisions.filter((d) => {
                if (decisionFilter === 'all') return true
                if (decisionFilter === 'matched') {
                  return d.action === 'download_queued' || d.action === 'download' || d.action === 'would_download'
                }
                if (decisionFilter === 'confirm') return d.action === 'needs_confirmation'
                return d.action === 'skipped' || d.action === 'download_failed'
              })
              return (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['all', `全部 (${allDecisions.length})`],
                        ['matched', '命中/通过'],
                        ['confirm', '待确认'],
                        ['skipped', '已跳过/失败'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <Button
                        key={k}
                        size="sm"
                        variant={decisionFilter === k ? 'default' : 'outline'}
                        className="h-7 px-2.5 text-xs"
                        onClick={() => setDecisionFilter(k)}
                      >
                        {lbl}
                      </Button>
                    ))}
                  </div>
                  <div
                    className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border"
                    data-testid="subscription-run-decisions"
                  >
                    {filteredDecisions.map((d) => (
                      <div key={d.id} className="space-y-1 px-3.5 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-foreground break-words">{d.title}</span>
                          <Badge
                            variant={
                              d.action === 'download_queued' || d.action === 'download' || d.action === 'would_download'
                                ? 'success'
                                : d.action === 'download_failed'
                                  ? 'destructive'
                                  : d.action === 'needs_confirmation'
                                    ? 'warning'
                                    : 'secondary'
                            }
                          >
                            {d.action === 'download_queued' || d.action === 'download'
                              ? '已投递下载'
                              : d.action === 'would_download'
                                ? '命中（试运行）'
                                : d.action === 'skipped'
                                  ? '已跳过'
                                  : d.action === 'needs_confirmation'
                                    ? '待人工确认'
                                    : d.action === 'download_failed'
                                      ? '投递失败'
                                      : d.action}
                          </Badge>
                        </div>
                        {d.reasons && d.reasons.length > 0 && (
                          <div className="text-muted-foreground">{d.reasons.join('；')}</div>
                        )}
                        {Array.isArray(d.checks) && d.checks.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {d.checks.map((chk, cIdx) => {
                              const passed =
                                chk.state === 'passed' || chk.state === 'matched' || chk.state === 'ok'
                              return (
                                <span
                                  key={`${chk.key || cIdx}-${cIdx}`}
                                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                                    passed
                                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                                  }`}
                                >
                                  {chk.label || chk.key || '规则'}：{chk.expected || '—'} / {chk.actual || '—'}
                                </span>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setSelectedRunId(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认弹窗 */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="确认删除订阅？"
        description={`将删除订阅「${deleteTarget?.title ?? ''}」，此操作不可撤销。`}
        confirmLabel="确认删除"
        destructive
        pending={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </div>
  )
}
