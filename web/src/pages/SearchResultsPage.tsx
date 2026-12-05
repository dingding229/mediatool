import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams, useRouterState } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react'
import { formatDownloadTmdbLabel } from '@/api/downloads'
import { queryKeys } from '@/api/query-client'
import {
  classifySearchSubmitError,
  getSearchRun,
  parseRunMedia,
  searchTmdbMedia,
  startSearchRun,
  updateSearchRunMedia,
  type MetadataItem,
  type SearchResource,
  type SearchSubmitFailure,
} from '@/api/search'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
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
import { toast } from '@/components/ui/sonner'
import { DownloadConfirmDialog } from './search/DownloadConfirmDialog'
import { SearchWorkCard } from './search/SearchWorkCard'

const PAGE_SIZE = 20

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${v.toFixed(i >= 2 ? 2 : 0)} ${units[i]}`
}

export function SearchResultsPage() {
  const { runId } = useParams({ strict: false }) as { runId: string }
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const searchParams = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown>) ?? {},
  })
  const page = Math.max(1, Number(searchParams.page) || 1)

  const [filterKeyword, setFilterKeyword] = useState('')
  const [siteFilter, setSiteFilter] = useState('all')
  const [resolutionFilter, setResolutionFilter] = useState('all')
  const [sourceFilter, setSourceFilter] = useState('all')
  const [codecFilter, setCodecFilter] = useState('all')
  const [sort, setSort] = useState('seeders_desc')
  const [freeOnly, setFreeOnly] = useState(false)
  const [ignoreMediaIdentity, setIgnoreMediaIdentity] = useState(false)
  const [sitesExpanded, setSitesExpanded] = useState(false)
  const [reSearchFailure, setReSearchFailure] = useState<SearchSubmitFailure | null>(null)

  const [downloadResource, setDownloadResource] = useState<SearchResource | null>(null)
  const [identityOpen, setIdentityOpen] = useState(false)
  const [identityQuery, setIdentityQuery] = useState('')
  const [identityType, setIdentityType] = useState<'auto' | 'movie' | 'series'>('auto')
  const [identityCandidates, setIdentityCandidates] = useState<MetadataItem[]>([])

  const queryObj = useMemo(
    () => ({
      keyword: filterKeyword.trim() || undefined,
      accountId: siteFilter !== 'all' ? siteFilter : undefined,
      resolution: resolutionFilter !== 'all' ? resolutionFilter : undefined,
      source: sourceFilter !== 'all' ? sourceFilter : undefined,
      codec: codecFilter !== 'all' ? codecFilter : undefined,
      sort,
      freeOnly: freeOnly ? 'true' : undefined,
      ignoreMediaIdentity: ignoreMediaIdentity ? 'true' : undefined,
      page,
      limit: PAGE_SIZE,
    }),
    [filterKeyword, siteFilter, resolutionFilter, sourceFilter, codecFilter, sort, freeOnly, ignoreMediaIdentity, page],
  )

  const runQuery = useQuery({
    queryKey: queryKeys.search.run(runId, {
      keyword: queryObj.keyword,
      accountId: queryObj.accountId,
      resolution: queryObj.resolution,
      source: queryObj.source,
      codec: queryObj.codec,
      sort: queryObj.sort,
      freeOnly: queryObj.freeOnly,
      ignoreMediaIdentity: queryObj.ignoreMediaIdentity,
      page: String(page),
      limit: String(PAGE_SIZE),
    }),
    queryFn: () => getSearchRun(runId, queryObj),
    refetchInterval: (q) => {
      const state = q.state.data?.state
      return state === 'pending' || state === 'running' ? 2500 : false
    },
  })

  const run = runQuery.data
  const activeMedia = useMemo(() => parseRunMedia(run?.media), [run?.media])

  // S1-15: "重新搜索" always passes accountIds: [] (all enabled sites) and uses pure mutation state.
  // Returning to an old result page ALWAYS keeps the button enabled.
  const reSearchMutation = useMutation({
    mutationFn: () => {
      if (!run) throw new Error('尚未加载搜索记录')
      return startSearchRun({
        accountIds: [],
        keyword: run.keyword,
        media: activeMedia ? { id: activeMedia.id, mediaType: activeMedia.mediaType } : null,
        refresh: true,
      })
    },
    onMutate: () => setReSearchFailure(null),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.search.runs })
      toast.success('已发起重新搜索')
      void navigate({ to: '/search/results/$runId', params: { runId: data.id } })
    },
    onError: (err) => {
      setReSearchFailure(classifySearchSubmitError(err))
    },
  })

  const lookupIdentityMutation = useMutation({
    mutationFn: () => searchTmdbMedia({ q: identityQuery.trim(), mediaType: identityType }),
    onSuccess: (res) => setIdentityCandidates(res.items),
  })

  const saveIdentityMutation = useMutation({
    mutationFn: (item: MetadataItem) =>
      updateSearchRunMedia(runId, { id: item.id, mediaType: item.mediaType }),
    onSuccess: () => {
      setIdentityOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['search', 'run', runId] })
      toast.success('已更新媒体身份')
    },
  })

  const resources = run?.resources ?? []
  const totalCount = run?.total ?? resources.length
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedResources =
    resources.length > PAGE_SIZE
      ? resources.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
      : resources

  const setPage = (nextPage: number) => {
    void navigate({
      to: '/search/results/$runId',
      params: { runId },
      search: { page: nextPage } as never,
      replace: true,
    })
  }

  const sites = run?.sites ?? []
  const siteStats = useMemo(
    () => ({
      succeeded: sites.filter((s) => s.state === 'succeeded').length,
      failed: sites.filter((s) => s.state === 'failed' || s.state === 'partial').length,
      running: sites.filter((s) => s.state === 'pending' || s.state === 'running').length,
    }),
    [sites],
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title="搜索结果"
        description={run ? `“${run.keyword}” · 先核对站点覆盖与作品身份，再择优投递下载` : '正在加载搜索快照...'}
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void navigate({ to: '/search', search: { tab: 'query' } as never })}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回搜索
            </Button>
            <AsyncActionButton
              size="sm"
              pending={reSearchMutation.isPending}
              pendingLabel="重新搜索中..."
              disabled={!run}
              onClick={() => reSearchMutation.mutate()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重新搜索
            </AsyncActionButton>
          </>
        }
      />

      {reSearchFailure && (
        <div
          role="alert"
          className={`flex flex-col gap-3 rounded-xl border p-4 text-xs sm:flex-row sm:items-center sm:justify-between ${
            reSearchFailure.unknownOutcome
              ? 'border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200'
              : 'border-rose-500/35 bg-rose-500/[0.06] text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div className="font-semibold">{reSearchFailure.title}</div>
              <div className="mt-0.5 opacity-90">{reSearchFailure.description}</div>
            </div>
          </div>
          {reSearchFailure.unknownOutcome && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void navigate({ to: '/search', search: { tab: 'history' } as never })}
            >
              核对搜索历史
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      )}

      {runQuery.isLoading ? (
        <LoadingSkeleton rows={6} cards={0} />
      ) : runQuery.isError ? (
        <ErrorState title="搜索结果加载失败" error={runQuery.error} onRetry={() => void runQuery.refetch()} />
      ) : run ? (
        <>
          {/* 媒体身份卡片（含 TMDB 海报与可展开简介） */}
          <SearchWorkCard
            media={activeMedia}
            onEditIdentity={() => {
              setIdentityQuery(activeMedia?.title || run.keyword)
              setIdentityCandidates([])
              setIdentityOpen(true)
            }}
          />

          {/* 站点查询覆盖 */}
          <Card>
            <CardContent className="p-4">
              <button
                type="button"
                aria-expanded={sitesExpanded}
                onClick={() => setSitesExpanded((v) => !v)}
                className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium cursor-pointer"
              >
                <span className="tabular-nums">
                  站点查询状态 · 成功 {siteStats.succeeded} / 失败 {siteStats.failed} / 进行中 {siteStats.running}
                </span>
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  {sitesExpanded ? '收起' : '查看各站点'}
                  {sitesExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </span>
              </button>
              {sitesExpanded && (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {sites.map((s) => (
                    <div
                      key={s.accountId}
                      title={s.message || undefined}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {s.state === 'succeeded' ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : s.state === 'failed' || s.state === 'partial' ? (
                            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                          )}
                          <span className="truncate font-medium">{s.name}</span>
                        </div>
                        {s.message && (s.state === 'failed' || s.state === 'partial') && (
                          <div className="mt-0.5 truncate text-[11px] text-rose-600 dark:text-rose-400">
                            {s.message}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 text-muted-foreground tabular-nums">{s.count} 条</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* 筛选栏 + 结果列表 */}
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <span>资源结果</span>
                    <Badge variant="secondary" className="tabular-nums">
                      共 {run.total} 条
                    </Badge>
                  </CardTitle>
                  {run.excluded > 0 && (
                    <CardDescription className="mt-1">
                      已按身份过滤排除 {run.excluded} 条不匹配资源
                      <button
                        type="button"
                        onClick={() => setIgnoreMediaIdentity((v) => !v)}
                        className="ml-2 text-primary underline cursor-pointer"
                      >
                        {ignoreMediaIdentity ? '恢复身份过滤' : '显示全部资源'}
                      </button>
                    </CardDescription>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label="关键字筛选"
                    value={filterKeyword}
                    onChange={(e) => {
                      setFilterKeyword(e.target.value)
                      setPage(1)
                    }}
                    placeholder="按标题关键字过滤"
                    className="h-8 w-44 text-xs"
                  />
                  <Select
                    value={siteFilter}
                    onValueChange={(v) => {
                      setSiteFilter(v)
                      setPage(1)
                    }}
                  >
                    <SelectTrigger aria-label="站点筛选" className="h-8 w-36 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部站点</SelectItem>
                      {sites.map((s) => (
                        <SelectItem key={s.accountId} value={s.accountId}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={resolutionFilter}
                    onValueChange={(v) => {
                      setResolutionFilter(v)
                      setPage(1)
                    }}
                  >
                    <SelectTrigger aria-label="分辨率筛选" className="h-8 w-28 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部分辨率</SelectItem>
                      <SelectItem value="2160p">2160p</SelectItem>
                      <SelectItem value="1080p">1080p</SelectItem>
                      <SelectItem value="720p">720p</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select
                    value={sourceFilter}
                    onValueChange={(v) => {
                      setSourceFilter(v)
                      setPage(1)
                    }}
                  >
                    <SelectTrigger aria-label="来源筛选" className="h-8 w-28 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部来源</SelectItem>
                      <SelectItem value="BluRay">BluRay</SelectItem>
                      <SelectItem value="Remux">Remux</SelectItem>
                      <SelectItem value="WEB-DL">WEB-DL</SelectItem>
                      <SelectItem value="HDTV">HDTV</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select
                    value={codecFilter}
                    onValueChange={(v) => {
                      setCodecFilter(v)
                      setPage(1)
                    }}
                  >
                    <SelectTrigger aria-label="编码筛选" className="h-8 w-28 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部编码</SelectItem>
                      <SelectItem value="H265">H.265</SelectItem>
                      <SelectItem value="H264">H.264</SelectItem>
                      <SelectItem value="AV1">AV1</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={sort} onValueChange={setSort}>
                    <SelectTrigger aria-label="结果排序" className="h-8 w-36 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="seeders_desc">做种人数降序</SelectItem>
                      <SelectItem value="seeders_asc">做种人数升序</SelectItem>
                      <SelectItem value="promotion_asc">促销优先</SelectItem>
                      <SelectItem value="size_desc">体积从大到小</SelectItem>
                      <SelectItem value="size_asc">体积从小到大</SelectItem>
                    </SelectContent>
                  </Select>
                  <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={freeOnly}
                      onChange={(e) => {
                        setFreeOnly(e.target.checked)
                        setPage(1)
                      }}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    仅免费
                  </label>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              {pagedResources.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title="当前条件下暂无可展示资源"
                  description="可放宽关键字/免费筛选、切换站点，或点击右上角「重新搜索」刷新全部已启用站点。"
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {pagedResources.map((res) => (
                    <div
                      key={res.id}
                      className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="text-sm font-medium leading-snug text-foreground break-words">
                          {res.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                          <Badge variant="outline">{res.siteName}</Badge>
                          <span>{formatBytes(res.size)}</span>
                          <span>做种 {res.seeders}</span>
                          <span>下载 {res.leechers}</span>
                          {res.downloadFactor === 0 && <Badge variant="success">免费</Badge>}
                          {res.downloadFactor !== null && res.downloadFactor > 0 && res.downloadFactor < 1 && (
                            <Badge variant="info">{Math.round(res.downloadFactor * 100)}%</Badge>
                          )}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        className="shrink-0"
                        onClick={() => setDownloadResource(res)}
                      >
                        <Download className="h-3.5 w-3.5" />
                        下载
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    第 {safePage} / {totalPages} 页 · 共 {totalCount} 条
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage(safePage + 1)}
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <DownloadConfirmDialog
            open={Boolean(downloadResource)}
            onOpenChange={(open) => {
              if (!open) setDownloadResource(null)
            }}
            runId={run.id}
            resource={downloadResource}
            initialMedia={activeMedia}
            defaultKeyword={run.keyword}
          />

          {/* 修正媒体身份弹窗 */}
          <Dialog open={identityOpen} onOpenChange={setIdentityOpen}>
            <DialogContent className="max-w-[540px]">
              <DialogHeader>
                <DialogTitle>修正搜索结果媒体身份</DialogTitle>
                <DialogDescription>重新关联准确的 TMDB 电影或剧集后，将刷新身份匹配结果。</DialogDescription>
              </DialogHeader>
              <DialogBody className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Select value={identityType} onValueChange={(v) => setIdentityType(v as 'auto' | 'movie' | 'series')}>
                    <SelectTrigger aria-label="修正媒体类型" className="sm:w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">自动识别</SelectItem>
                      <SelectItem value="movie">电影</SelectItem>
                      <SelectItem value="series">剧集</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    aria-label="修正 TMDB 关键词"
                    value={identityQuery}
                    onChange={(e) => setIdentityQuery(e.target.value)}
                    placeholder="输入片名检索 TMDB"
                  />
                  <AsyncActionButton
                    size="sm"
                    variant="outline"
                    pending={lookupIdentityMutation.isPending}
                    disabled={!identityQuery.trim()}
                    onClick={() => lookupIdentityMutation.mutate()}
                  >
                    查询
                  </AsyncActionButton>
                </div>
                {lookupIdentityMutation.error && <ErrorState title="TMDB 查询失败" error={lookupIdentityMutation.error} />}
                {saveIdentityMutation.error && <ErrorState title="更新媒体身份失败" error={saveIdentityMutation.error} />}
                <div className="max-h-60 space-y-2 overflow-y-auto">
                  {identityCandidates.map((item) => (
                    <button
                      key={`${item.mediaType}-${item.id}`}
                      type="button"
                      disabled={saveIdentityMutation.isPending}
                      onClick={() => saveIdentityMutation.mutate(item)}
                      className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-2 text-left text-xs hover:bg-secondary/60 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{item.title}</div>
                        <div className="text-muted-foreground">
                          {[item.mediaType === 'series' ? '剧集' : '电影', item.year || '年份未知', formatDownloadTmdbLabel(item)].join(' · ')}
                        </div>
                      </div>
                      <Badge variant="outline">关联</Badge>
                    </button>
                  ))}
                </div>
              </DialogBody>
              <DialogFooter>
                <Button size="sm" variant="outline" onClick={() => setIdentityOpen(false)}>
                  关闭
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  )
}
