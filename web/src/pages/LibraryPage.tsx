import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  ArrowLeft,
  ChevronRight,
  Edit3,
  FileVideo,
  Film,
  FolderOpen,
  RefreshCw,
  Search,
  Star,
  Tv,
} from 'lucide-react'
import {
  getManagedMediaDetail,
  getManagedMetadata,
  getManagedSubtitles,
  listLibraryItems,
  patchManagedMetadata,
  POSTER_WALL_GRID_CLASS,
  type CatalogItem,
  type HierarchyCrumb,
} from '@/api/library'
import { queryKeys } from '@/api/query-client'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/StateViews'
import { MediaSubtitlesAndImages } from '@/components/library/MediaSubtitlesAndImages'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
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

const PAGE_SIZE = 24
const GRADIENTS = [
  'from-amber-700/80 via-stone-800 to-stone-950',
  'from-sky-800/80 via-slate-800 to-slate-950',
  'from-emerald-800/80 via-zinc-800 to-zinc-950',
  'from-rose-800/80 via-stone-800 to-stone-950',
]

function formatBytes(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${v.toFixed(i >= 2 ? 2 : 0)} ${units[i]}`
}

export function isDrillableSeries(item: Pick<CatalogItem, 'mediaType' | 'type' | 'season' | 'episode'>): boolean {
  if (item.type === 'season') return true
  if (item.type === 'episode') return false
  if (item.episode !== null && item.episode !== undefined) return false
  return item.mediaType === 'series' || item.type === 'series'
}

export function LibraryPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const searchParams = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown>) ?? {},
  })
  const page = Math.max(1, Number(searchParams.page) || 1)

  const [categoryId, setCategoryId] = useState('')
  const [mediaType, setMediaType] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [crumbs, setCrumbs] = useState<HierarchyCrumb[]>([])
  const [detailId, setDetailId] = useState<string | null>(null)
  const [metaEditOpen, setMetaEditOpen] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editYear, setEditYear] = useState('')
  const [editOverview, setEditOverview] = useState('')

  const activeParent = crumbs.length > 0 ? crumbs[crumbs.length - 1] : null

  const queryParams = useMemo(
    () => ({
      source: 'managed',
      categoryId: !activeParent && categoryId ? categoryId : undefined,
      mediaType: !activeParent && mediaType !== 'all' ? mediaType : undefined,
      parentId: activeParent?.id,
      q: !activeParent && keyword.trim() ? keyword.trim() : undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    [activeParent, categoryId, mediaType, keyword, page],
  )

  const listQuery = useQuery({
    queryKey: queryKeys.library.list(queryParams),
    queryFn: () => listLibraryItems(queryParams),
  })

  const detailQuery = useQuery({
    queryKey: queryKeys.library.detail(detailId ?? ''),
    queryFn: () => getManagedMediaDetail(detailId!),
    enabled: Boolean(detailId),
  })

  const subtitlesQuery = useQuery({
    queryKey: ['library', 'subtitles', detailId ?? ''],
    queryFn: () => getManagedSubtitles(detailId!),
    enabled: Boolean(detailId),
    retry: false,
  })

  const metadataQuery = useQuery({
    queryKey: queryKeys.library.metadata(detailId ?? ''),
    queryFn: () => getManagedMetadata(detailId!),
    enabled: Boolean(detailId) && metaEditOpen,
  })

  const saveMetaMutation = useMutation({
    mutationFn: async () => {
      if (!detailId) throw new Error('未选择媒体项')
      const current = metadataQuery.data ?? (await getManagedMetadata(detailId))
      return patchManagedMetadata(detailId, {
        revision: current.revision,
        targetKey: current.targetKey,
        set: {
          title: editTitle.trim() || undefined,
          year: editYear.trim() ? Number.parseInt(editYear.trim(), 10) : undefined,
          overview: editOverview.trim() || undefined,
        },
      })
    },
    onSuccess: () => {
      setMetaEditOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['library'] })
      toast.success('元数据已保存')
    },
  })

  const items = listQuery.data?.items ?? []
  const categories = listQuery.data?.categories ?? []
  const total = listQuery.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const setPage = (nextPage: number) => {
    void navigate({
      to: '/library',
      search: { page: nextPage } as never,
      replace: true,
    })
  }

  const handleCardClick = (item: CatalogItem) => {
    if (isDrillableSeries(item)) {
      const nextLevel: HierarchyCrumb['level'] = item.type === 'season' ? 'season' : 'series'
      setCrumbs((prev) => [...prev, { id: item.id, title: item.title, level: nextLevel }])
      setPage(1)
      return
    }
    setDetailId(item.id)
  }

  const resetMetaMutation = useMutation({
    mutationFn: async () => {
      if (!detailId) throw new Error('未选择媒体项')
      const current = metadataQuery.data ?? (await getManagedMetadata(detailId))
      return patchManagedMetadata(detailId, {
        revision: current.revision,
        targetKey: current.targetKey,
        restore: ['title', 'overview', 'year'],
      })
    },
    onSuccess: () => {
      setMetaEditOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['library'] })
      toast.success('已恢复为刮削元数据')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '恢复元数据失败')
    },
  })

  const openMetadataEditor = () => {
    const d = detailQuery.data
    setEditTitle(d?.title ?? '')
    setEditYear(d?.year ?? '')
    setEditOverview(d?.overview ?? '')
    setMetaEditOpen(true)
  }

  const seriesCrumb = crumbs.find((c) => c.level === 'series')

  return (
    <div className="space-y-5">
      <PageHeader
        title="媒体库"
        description="按目录分类浏览已入库电影与剧集，支持剧集 → 季 → 单集文件路径逐级查看与元数据维护"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void queryClient.invalidateQueries({ queryKey: ['library'] })}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新媒体库
          </Button>
        }
      />

      {/* S1-14: 剧集 / 季层级面包屑与返回入口 */}
      {crumbs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-[var(--accent-soft)] px-4 py-2.5 text-xs">
          <nav aria-label="媒体层级路径" className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCrumbs([])
                setPage(1)
              }}
              className="font-medium text-primary hover:underline cursor-pointer"
            >
              全部媒体库
            </button>
            {crumbs.map((c, idx) => (
              <span key={c.id} className="inline-flex items-center gap-1.5">
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                <button
                  type="button"
                  onClick={() => {
                    setCrumbs(crumbs.slice(0, idx + 1))
                    setPage(1)
                  }}
                  className={
                    idx === crumbs.length - 1
                      ? 'font-semibold text-foreground'
                      : 'text-primary hover:underline cursor-pointer'
                  }
                >
                  {c.title}
                </button>
              </span>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            {crumbs.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const cur = crumbs[crumbs.length - 1]
                  if (cur) setActiveDetailId(cur.id)
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
                编辑当前{crumbs.length === 1 ? '剧集' : '季'}元数据
              </Button>
            )}
            {crumbs.length >= 2 && seriesCrumb && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setCrumbs([seriesCrumb])
                  setPage(1)
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                返回剧集
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setCrumbs((prev) => prev.slice(0, -1))
                setPage(1)
              }}
            >
              返回上一级
            </Button>
          </div>
        </div>
      )}

      {/* 目录分类 + 搜索筛选栏（顶层） */}
      {crumbs.length === 0 && (
        <Card>
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    aria-label="搜索媒体库"
                    value={keyword}
                    onChange={(e) => {
                      setKeyword(e.target.value)
                      setPage(1)
                    }}
                    placeholder="按片名筛选"
                    className="h-8 w-52 pl-8 text-xs"
                  />
                </div>
                <Select
                  value={mediaType}
                  onValueChange={(v) => {
                    setMediaType(v)
                    setPage(1)
                  }}
                >
                  <SelectTrigger aria-label="媒体类型筛选" className="h-8 w-28 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部类型</SelectItem>
                    <SelectItem value="movie">电影</SelectItem>
                    <SelectItem value="series">剧集</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                共 {total} 项 · 作品 {listQuery.data?.workTotal ?? total} 部
              </span>
            </div>

            {categories.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="目录分类">
                <button
                  type="button"
                  onClick={() => {
                    setCategoryId('')
                    setPage(1)
                  }}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    categoryId === ''
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary text-muted-foreground hover:text-foreground'
                  }`}
                >
                  全部目录
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setCategoryId(cat.id)
                      setPage(1)
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      categoryId === cat.id
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-secondary text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 海报墙 / 分季 / 分集网格 */}
      {listQuery.isLoading ? (
        <LoadingSkeleton rows={4} cards={4} />
      ) : listQuery.isError ? (
        <ErrorState title="媒体库加载失败" error={listQuery.error} onRetry={() => void listQuery.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Film}
          title={crumbs.length > 0 ? '该层级暂无内容' : '媒体库尚无已入库作品'}
          description="完成 115 存储连接与入库整理后，已识别的电影与剧集海报将自动呈现于此。"
          actionLabel="前往入库整理"
          onAction={() => void navigate({ to: '/organize', search: { tab: 'candidates' } as never })}
        />
      ) : (
        <>
          <div data-testid="library-poster-grid" className={POSTER_WALL_GRID_CLASS}>
            {items.map((item, idx) => {
              const isSeries = isDrillableSeries(item)
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleCardClick(item)}
                  className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card text-left transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md cursor-pointer"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden bg-stone-900">
                    {item.poster ? (
                      <img
                        src={item.poster}
                        alt={item.title}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div
                        className={`flex h-full w-full flex-col items-center justify-center bg-gradient-to-br p-3 text-center text-white ${GRADIENTS[idx % GRADIENTS.length]}`}
                      >
                        {item.mediaType === 'series' ? (
                          <Tv className="h-8 w-8 opacity-75" />
                        ) : (
                          <Film className="h-8 w-8 opacity-75" />
                        )}
                        <span className="mt-2 line-clamp-2 text-xs font-medium opacity-90">{item.title}</span>
                      </div>
                    )}

                    <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                      <Badge variant="secondary" className="bg-black/65 text-[10px] text-white border-0">
                        {item.type === 'season'
                          ? `第 ${item.season ?? 1} 季`
                          : item.type === 'episode'
                            ? `第 ${item.episode ?? 1} 集`
                            : item.mediaType === 'series'
                              ? '剧集'
                              : '电影'}
                      </Badge>
                    </div>

                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-2.5 opacity-0 transition-opacity group-hover:opacity-100">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300">
                        {isSeries ? '查看分季 / 分集' : '查看详情与文件'}
                        <ChevronRight className="h-3 w-3" />
                      </span>
                    </div>
                  </div>

                  <div className="space-y-0.5 px-2 py-1.5">
                    <div className="truncate text-xs font-medium leading-snug text-foreground" title={item.title}>
                      {item.title}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px] leading-tight text-muted-foreground tabular-nums">
                      <span className="truncate">
                        {[item.year, item.resolution].filter(Boolean).join(' · ') || item.category || '已入库'}
                      </span>
                      {item.episodeCount ? <span className="shrink-0">{item.episodeCount} 集</span> : null}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                第 {page} / {totalPages} 页 · 共 {total} 项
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
        </>
      )}

      {/* 电影 / 单集详情弹窗（展示精确文件路径 + 返回剧集 + 元数据编辑） */}
      <Dialog
        open={Boolean(detailId)}
        onOpenChange={(o) => {
          if (!o) {
            setDetailId(null)
            setMetaEditOpen(false)
          }
        }}
      >
        <DialogContent className="max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{detailQuery.data?.title || '媒体详情'}</DialogTitle>
            <DialogDescription>查看入库媒体信息、物理文件路径与元数据。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {detailQuery.isLoading ? (
              <LoadingSkeleton rows={3} cards={0} />
            ) : detailQuery.isError ? (
              <ErrorState title="读取媒体详情失败" error={detailQuery.error} />
            ) : detailQuery.data ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="secondary">
                    {detailQuery.data.mediaType === 'series' ? '剧集' : '电影'}
                  </Badge>
                  {detailQuery.data.year && <span className="text-muted-foreground tabular-nums">{detailQuery.data.year}</span>}
                  {detailQuery.data.resolution && <Badge variant="outline">{detailQuery.data.resolution}</Badge>}
                  {detailQuery.data.rating ? (
                    <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400 tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-current" />
                      {detailQuery.data.rating.toFixed(1)}
                    </span>
                  ) : null}
                  {detailQuery.data.season !== null && detailQuery.data.season !== undefined && (
                    <Badge variant="outline">
                      S{String(detailQuery.data.season).padStart(2, '0')}
                      {detailQuery.data.episode !== null && detailQuery.data.episode !== undefined
                        ? `E${String(detailQuery.data.episode).padStart(2, '0')}`
                        : ''}
                    </Badge>
                  )}
                </div>

                {detailQuery.data.overview && (
                  <p className="text-xs leading-relaxed text-muted-foreground">{detailQuery.data.overview}</p>
                )}

                <div className="space-y-1.5 rounded-xl border border-border bg-secondary/45 p-3.5 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <FileVideo className="h-4 w-4 text-primary" />
                    <span>文件路径与版本</span>
                  </div>
                  <div className="font-mono text-[11px] text-foreground break-all">
                    {detailQuery.data.filePath || '暂无关联物理文件路径'}
                  </div>
                  <div className="flex flex-wrap gap-3 text-muted-foreground tabular-nums">
                    <span>体积：{formatBytes(detailQuery.data.fileSize ?? detailQuery.data.size)}</span>
                    <span>资产数：{detailQuery.data.assetCount}</span>
                    {detailQuery.data.versionCount ? <span>版本数：{detailQuery.data.versionCount}</span> : null}
                  </div>
                </div>

                {/* 字幕管理（上传/自动识别/编辑/删除）与海报/背景图编辑（ImageEditor） */}
                {detailId && (
                  <MediaSubtitlesAndImages
                    mediaId={detailId}
                    subtitlesPage={subtitlesQuery.data}
                    onRefresh={() => {
                      void queryClient.invalidateQueries({ queryKey: ['library'] })
                      void subtitlesQuery.refetch()
                    }}
                  />
                )}

                {metaEditOpen && (
                  <div className="space-y-3 rounded-xl border border-amber-500/25 bg-[var(--accent-soft)] p-3.5">
                    <div className="text-xs font-semibold">编辑元数据</div>
                    {saveMetaMutation.error && <ErrorState title="保存元数据失败" error={saveMetaMutation.error} />}
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div className="space-y-1 sm:col-span-2">
                        <label htmlFor="meta-title" className="text-xs text-muted-foreground">
                          标题
                        </label>
                        <Input id="meta-title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="meta-year" className="text-xs text-muted-foreground">
                          年份
                        </label>
                        <Input
                          id="meta-year"
                          value={editYear}
                          onChange={(e) => setEditYear(e.target.value.replace(/\D/g, ''))}
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="meta-overview" className="text-xs text-muted-foreground">
                        简介
                      </label>
                      <Input id="meta-overview" value={editOverview} onChange={(e) => setEditOverview(e.target.value)} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <AsyncActionButton
                        size="sm"
                        pending={saveMetaMutation.isPending}
                        pendingLabel="保存中..."
                        onClick={() => saveMetaMutation.mutate()}
                      >
                        保存元数据
                      </AsyncActionButton>
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        pending={resetMetaMutation.isPending}
                        onClick={() => resetMetaMutation.mutate()}
                      >
                        恢复为刮削值
                      </AsyncActionButton>
                      <Button size="sm" variant="ghost" onClick={() => setMetaEditOpen(false)}>
                        取消编辑
                      </Button>
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </DialogBody>
          <DialogFooter>
            {seriesCrumb && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setDetailId(null)
                  setCrumbs([seriesCrumb])
                  setPage(1)
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                返回剧集
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setDetailId(null)
                void navigate({ to: '/organize', search: { tab: 'assets' } as never })
              }}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              资产与身份管理
            </Button>
            {!metaEditOpen && (
              <Button size="sm" variant="outline" onClick={openMetadataEditor}>
                <Edit3 className="h-3.5 w-3.5" />
                编辑元数据
              </Button>
            )}
            <Button size="sm" onClick={() => setDetailId(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
