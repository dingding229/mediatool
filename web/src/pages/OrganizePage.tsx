import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  FolderSearch,
  History,
  KeyRound,
  Layers,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react'
import { previewAssetIdentity, updateAssetIdentity, type AssetIdentityInput } from '@/api/library'
import { searchTmdbMedia, type MetadataItem } from '@/api/search'
import { APIError } from '@/api/client'
import { reconcileDownloadCleanup } from '@/api/downloads'
import { getStrmRepair, reconcileFileBatch, reconcileFileOperation, retryStrmRepair } from '@/api/files'
import {
  batchConfirmCandidates,
  buildBatchConfirmPlan,
  canRemoveHistory,
  classifyScanSubmitError,
  confirmCandidate,
  controlLibraryScan,
  formatWatchState,
  historyAction,
  listCandidates,
  listLibraryActivity,
  listLibraryScans,
  listMediaAssets,
  listScanSchedules,
  parseSeriesNumbering,
  recognizeCandidate,
  recognizedNumbering,
  removeLibraryActivity,
  retryArtifactRepair,
  revokeAssetGrant,
  rotateAssetGrant,
  saveScanSchedule,
  scheduleUpdateInput,
  startLibraryScan,
  type HistoryActionType,
  type LibraryCandidate,
  type LibraryHistoryEntry,
  type LibraryRecognition,
  type MediaAssetRow,
  type ScanScheduleInput,
  type ScanScheduleItem,
  type ScanSubmitFailure,
} from '@/api/organize'
import { queryKeys } from '@/api/query-client'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/sonner'
import { useTabSearch } from '@/router/use-tab-search'

type OrganizeTab = 'candidates' | 'assets' | 'history' | 'scans'
const VALID_TABS: readonly OrganizeTab[] = ['candidates', 'assets', 'history', 'scans']
const PAGE_SIZE = 25

type IdentityTarget =
  | { kind: 'candidate'; item: LibraryCandidate }
  | { kind: 'asset'; item: MediaAssetRow }

function formatOrganizeState(state: string): string {
  switch (state) {
    case 'pending':
      return '待处理'
    case 'needs_confirmation':
      return '待确认'
    case 'needs_output_reconciliation':
      return '待核对输出'
    case 'needs_reconcile':
      return '结果待核对'
    case 'confirmed':
      return '已确认'
    case 'artifacts_pending':
      return '待生成元数据'
    case 'present':
      return '在线'
    case 'missing':
      return '已缺失'
    case 'running':
      return '进行中'
    case 'paused':
      return '已暂停'
    case 'succeeded':
    case 'completed':
      return '已完成'
    case 'imported':
      return '已入库'
    case 'verified':
      return '已校验'
    case 'failed':
      return '失败'
    case 'blocked':
      return '已阻塞'
    case 'cancelled':
      return '已取消'
    case 'uncertain':
      return '状态待核对'
    case 'applied':
      return '已写入'
    case 'conflict':
      return '文件冲突'
    case 'partial':
      return '部分完成'
    case 'expired':
      return '已过期'
    default:
      return state || '待处理'
  }
}

export function OrganizePage() {
  const { activeTab: tab, setTab } = useTabSearch('candidates', VALID_TABS)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const searchParams = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown>) ?? {},
  })
  const page = Math.max(1, Number(searchParams.page) || 1)

  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([])
  const [recognizedById, setRecognizedById] = useState<Record<string, LibraryRecognition>>({})
  const [batchConfirmOpen, setBatchConfirmOpen] = useState(false)

  // S1-03: Pure mutation IdentityEditor state (zero localStorage/sessionStorage locks)
  const [identityTarget, setIdentityTarget] = useState<IdentityTarget | null>(null)
  const [idMediaType, setIdMediaType] = useState<'movie' | 'series'>('movie')
  const [idTmdbId, setIdTmdbId] = useState('')
  const [idSeason, setIdSeason] = useState('')
  const [idEpisodes, setIdEpisodes] = useState('')
  const [idSearchQuery, setIdSearchQuery] = useState('')
  const [idSearchMatches, setIdSearchMatches] = useState<MetadataItem[]>([])

  const idTmdbSearchMutation = useMutation({
    mutationFn: () => searchTmdbMedia({ q: idSearchQuery.trim(), mediaType: idMediaType }),
    onSuccess: (res) => setIdSearchMatches(res.items ?? []),
    onError: (err) => toast.error(err instanceof Error ? err.message : '检索 TMDB 失败'),
  })

  // S1-04: Pure mutation ScanPanel state (zero storage locks)
  const [scanRoot, setScanRoot] = useState('/115/Media')
  const [scanFailure, setScanFailure] = useState<ScanSubmitFailure | null>(null)
  const [lastScanId, setLastScanId] = useState<string | null>(null)
  const [scheduleRoot, setScheduleRoot] = useState('/115/Media')
  const [scheduleCron, setScheduleCron] = useState('0 */6 * * *')
  const [scheduleWatchChanges, setScheduleWatchChanges] = useState(false)
  const [editingSchedule, setEditingSchedule] = useState<ScanScheduleItem | null>(null)
  const [scheduleConflict, setScheduleConflict] = useState(false)
  const [detailAsset, setDetailAsset] = useState<(typeof assets)[number] | null>(null)

  const [historyQueryText, setHistoryQueryText] = useState('')

  const candidatesQuery = useQuery({
    // The server treats this state as "everything still needing the user" (pending,
    // needs_confirmation, needs_output_reconciliation), same as the dashboard count.
    queryKey: queryKeys.organize.candidates(tab === 'candidates' ? page : 1, 'needs_confirmation'),
    queryFn: () =>
      listCandidates({ page: tab === 'candidates' ? page : 1, pageSize: PAGE_SIZE, state: 'needs_confirmation' }),
  })

  const assetsQuery = useQuery({
    queryKey: queryKeys.organize.assets(tab === 'assets' ? page : 1),
    queryFn: () => listMediaAssets({ page: tab === 'assets' ? page : 1, pageSize: PAGE_SIZE }),
    enabled: tab === 'assets',
  })

  const activityQuery = useQuery({
    queryKey: queryKeys.organize.activity({ page: tab === 'history' ? page : 1, q: historyQueryText }),
    queryFn: () =>
      listLibraryActivity({
        page: tab === 'history' ? page : 1,
        pageSize: PAGE_SIZE,
        q: historyQueryText || undefined,
      }),
    enabled: tab === 'history',
  })

  const scansQuery = useQuery({
    queryKey: queryKeys.organize.scans(tab === 'scans' ? page : 1),
    queryFn: () => listLibraryScans({ page: tab === 'scans' ? page : 1, pageSize: PAGE_SIZE }),
    enabled: tab === 'scans',
  })

  const scanSchedulesQuery = useQuery({
    queryKey: ['organize', 'scan-schedules'],
    queryFn: listScanSchedules,
    enabled: tab === 'scans',
  })

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['organize'] })
    void queryClient.invalidateQueries({ queryKey: ['library'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.summary })
  }

  const openIdentityEditor = (target: IdentityTarget) => {
    setIdentityTarget(target)
    setIdSearchMatches([])
    if (target.kind === 'asset') {
      setIdMediaType(target.item.mediaType === 'series' ? 'series' : 'movie')
      setIdTmdbId(target.item.tmdbId ? String(target.item.tmdbId) : '')
      setIdSeason(target.item.season === null ? '' : String(target.item.season))
      setIdEpisodes((target.item.episodes ?? []).join(','))
      setIdSearchQuery(target.item.title || '')
    } else {
      const rec = recognizedById[target.item.id]
      const match = rec?.selected ?? rec?.matches?.[0]
      const numbering = recognizedNumbering(rec)
      setIdMediaType(match?.mediaType === 'series' ? 'series' : 'movie')
      setIdTmdbId(match?.id && match.id > 0 ? String(match.id) : '')
      // Unknown numbering stays blank: the user fills it in, we never guess.
      setIdSeason(numbering ? String(numbering.season) : '')
      setIdEpisodes(numbering ? numbering.episodes.join(',') : '')
      setIdSearchQuery(match?.title || target.item.name || '')
    }
    identityMutation.reset()
    identityPreviewMutation.reset()
  }

  const buildIdentityInput = () => {
    if (!identityTarget) throw new Error('未选择目标对象')
    const tmdbId = Number.parseInt(idTmdbId.trim(), 10)
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
      throw new Error('请填写有效的 TMDB ID')
    }
    const { season, episodes } =
      idMediaType === 'series' ? parseSeriesNumbering(idSeason, idEpisodes) : { season: 0, episodes: [] }
    return { tmdbId, mediaType: idMediaType, season, episodes, migrateOutputs: false, revision: identityTarget.item.revision }
  }

  const identityMutation = useMutation({
    mutationFn: async (approved?: AssetIdentityInput) => {
      if (!identityTarget) throw new Error('未选择目标对象')
      if (identityTarget.kind === 'candidate') {
        return confirmCandidate(identityTarget.item.id, buildIdentityInput())
      }
      return updateAssetIdentity(identityTarget.item.id, approved ?? buildIdentityInput())
    },
    onSuccess: () => {
      setIdentityTarget(null)
      invalidateAll()
      toast.success('身份修正已保存，可随时继续修正')
    },
    // A refused plan is stale; require a fresh preview instead of resubmitting it.
    onError: () => {
      identityPreviewMutation.reset()
    },
  })

  const identityPreviewMutation = useMutation({
    mutationFn: async () => {
      const input = { ...buildIdentityInput(), migrateOutputs: true }
      const preview = await previewAssetIdentity(identityTarget!.item.id, input)
      return { preview, input: { ...input, planDigest: preview.planDigest } }
    },
    onMutate: () => {
      identityMutation.reset()
    },
  })

  // Output names carry the media type, season and episodes, so changing any of
  // them has to go through the server's preview before files are migrated.
  const identityNeedsPreview =
    identityTarget?.kind === 'asset' &&
    (idMediaType !== (identityTarget.item.mediaType === 'series' ? 'series' : 'movie') ||
      (idMediaType === 'series' &&
        (idSeason.trim() !== String(identityTarget.item.season ?? '') ||
          idEpisodes.trim() !== (identityTarget.item.episodes ?? []).join(','))) ||
      (identityMutation.error instanceof APIError && identityMutation.error.code === 'identity_correction_failed'))
  const identityPreview = identityPreviewMutation.data
  // Any edit after a preview invalidates it.
  const editIdentity = (apply: () => void) => {
    apply()
    identityMutation.reset()
    identityPreviewMutation.reset()
  }

  const recognizeMutation = useMutation({
    mutationFn: (id: string) => recognizeCandidate(id),
    onSuccess: (rec, id) => {
      setRecognizedById((prev) => ({ ...prev, [id]: rec }))
      const match = rec.selected ?? rec.matches?.[0]
      if (match?.id && match.id > 0) {
        toast.success(`已识别：${match.title || '作品'}（TMDB ${match.id}）`)
      } else {
        toast.warning('未能自动匹配到 TMDB 作品，请点击「修正并确认」手动指定')
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '候选识别失败')
    },
  })

  const selectedCandidates = (candidatesQuery.data?.items ?? []).filter((c) => selectedCandidateIds.includes(c.id))
  const batchPlan = buildBatchConfirmPlan(selectedCandidates, recognizedById)

  const batchConfirmMutation = useMutation({
    mutationFn: async () => {
      if (!batchPlan.canSubmit) {
        throw new Error(batchPlan.blockedReason || '请选择已识别出 TMDB 身份的候选后再批量入库')
      }
      return batchConfirmCandidates(batchPlan.readyItems)
    },
    onSuccess: (res) => {
      setBatchConfirmOpen(false)
      setSelectedCandidateIds([])
      invalidateAll()
      const okCount = res.filter((r) => r.succeeded).length
      toast.success(`批量入库完成：成功 ${okCount} / ${res.length} 项`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '批量确认入库失败')
    },
  })

  const scanControlMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'pause' | 'resume' | 'cancel' }) =>
      controlLibraryScan(id, action),
    onSuccess: (_data, vars) => {
      invalidateAll()
      toast.success(vars.action === 'pause' ? '已暂停扫描' : vars.action === 'resume' ? '已恢复扫描' : '已取消扫描')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '控制扫描任务失败')
    },
  })

  const startEditSchedule = (item: ScanScheduleItem | null) => {
    setEditingSchedule(item)
    setScheduleConflict(false)
    setScheduleRoot(item?.root ?? '/115/Media')
    setScheduleCron(item?.cron ?? '0 */6 * * *')
    setScheduleWatchChanges(item?.watchChanges ?? false)
  }

  const saveScheduleMutation = useMutation({
    mutationFn: () => {
      const cron = scheduleCron.trim()
      return saveScanSchedule(
        editingSchedule
          ? scheduleUpdateInput(editingSchedule, { cron, watchChanges: scheduleWatchChanges })
          : { root: scheduleRoot.trim(), cron, enabled: true, watchChanges: scheduleWatchChanges },
      )
    },
    onSuccess: () => {
      startEditSchedule(null)
      void queryClient.invalidateQueries({ queryKey: ['organize', 'scan-schedules'] })
      toast.success('定时扫描计划已保存')
    },
    onError: async (err) => {
      if (editingSchedule && err instanceof APIError && err.code === 'schedule_changed') {
        // Keep the draft; adopt the latest revision only so the user can compare and save again.
        const latest = (await scanSchedulesQuery.refetch()).data?.find((item) => item.id === editingSchedule.id)
        if (latest) {
          setEditingSchedule(latest)
          setScheduleConflict(true)
          return
        }
      }
      void scanSchedulesQuery.refetch()
      toast.error(err instanceof Error ? err.message : '保存定时扫描计划失败')
    },
  })

  const toggleScheduleMutation = useMutation({
    mutationFn: (input: ScanScheduleInput) => saveScanSchedule(input),
    onSuccess: (_data, input) => {
      if (editingSchedule?.id === input.id) startEditSchedule(null)
      toast.success(input.enabled ? '扫描计划已启用' : '扫描计划已停用')
    },
    onError: (err) => {
      toast.error(
        err instanceof APIError && err.code === 'schedule_changed'
          ? '扫描计划已被修改，列表已刷新，请核对后再操作'
          : err instanceof Error
            ? err.message
            : '更新扫描计划失败',
      )
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['organize', 'scan-schedules'] }),
  })

  const grantMutation = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: 'rotate' | 'revoke' }): Promise<void> => {
      if (action === 'rotate') {
        await rotateAssetGrant(id)
      } else {
        await revokeAssetGrant(id)
      }
    },
    onSuccess: (_data, vars) => {
      invalidateAll()
      toast.success(vars.action === 'rotate' ? '已轮换播放授权令牌' : '已撤销该资产播放授权')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '更新播放授权失败')
    },
  })

  const historyActionMutation = useMutation({
    mutationFn: async ({ type, item }: { type: HistoryActionType; item: LibraryHistoryEntry }): Promise<string> => {
      switch (type) {
        case 'retryOutput':
          await retryArtifactRepair(item.id)
          return '输出文件已修复'
        case 'reconcileFile':
          await reconcileFileOperation(item.id)
          return '已核对文件操作结果'
        case 'reconcileBatch':
          await reconcileFileBatch(item.id)
          return '已核对批量操作结果'
        case 'reconcileCleanup':
          await reconcileDownloadCleanup(item.id)
          return '已核对清理结果'
        case 'resumeStrmRepair': {
          const batch = await getStrmRepair(item.id)
          await retryStrmRepair(item.id, batch.digest)
          return '已继续 STRM 修复'
        }
        case 'resumeScan':
          await controlLibraryScan(item.id, 'resume')
          return '已恢复扫描'
        case 'rescan':
          await startLibraryScan(item.source)
          return '已重新发起扫描，可在「目录扫描」查看进度'
        case 'openUploads':
          await navigate({ to: '/downloads', search: { tab: 'uploads' } as never })
          return ''
      }
    },
    onSuccess: (message) => {
      if (!message) return
      invalidateAll()
      toast.success(message)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '操作失败')
    },
  })

  const removeHistoryMutation = useMutation({
    mutationFn: (item: { id: string; kind: string; updatedAt: string }) => removeLibraryActivity([item]),
    onSuccess: () => {
      invalidateAll()
      toast.success('已移除该条历史记录')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '移除历史记录失败')
    },
  })

  const scanMutation = useMutation({
    mutationFn: () => startLibraryScan(scanRoot),
    onMutate: () => {
      setScanFailure(null)
      setLastScanId(null)
    },
    onSuccess: (res) => {
      setLastScanId(res.id)
      invalidateAll()
      toast.success('扫描任务已受理，完成后可直接发起下一次扫描')
    },
    onError: (err) => {
      setScanFailure(classifyScanSubmitError(err))
    },
  })

  const candidates = candidatesQuery.data?.items ?? []
  const candidatesTotal = candidatesQuery.data?.total ?? 0
  const assets = assetsQuery.data?.items ?? []
  const assetsTotal = assetsQuery.data?.total ?? 0
  const historyItems = activityQuery.data?.items ?? []
  const historyTotal = activityQuery.data?.total ?? 0
  const scans = scansQuery.data?.items ?? []
  const scansTotal = scansQuery.data?.total ?? 0

  const toggleSelectCandidate = (id: string) => {
    setSelectedCandidateIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const setPage = (nextTab: OrganizeTab, nextPage: number) => {
    void navigate({
      to: '/organize',
      search: { tab: nextTab, page: nextPage } as never,
      replace: true,
    })
  }

  // Confirmed candidates leave the list, so the current page can become empty.
  const candidateLastPage = Math.max(1, Math.ceil(candidatesTotal / PAGE_SIZE))
  const candidatePageGone =
    tab === 'candidates' && candidatesQuery.isSuccess && !candidatesQuery.isFetching && page > candidateLastPage
  useEffect(() => {
    if (candidatePageGone) setPage('candidates', candidateLastPage)
  }, [candidatePageGone, candidateLastPage])

  return (
    <div className="space-y-5">
      <PageHeader
        title="入库整理"
        description="核对扫描发现的待确认候选、修正已入库资产身份、追踪入库历史与发起目录扫描"
        actions={
          <Button variant="outline" size="sm" onClick={invalidateAll}>
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as OrganizeTab)}>
        <TabsList>
          <TabsTrigger value="candidates">
            <FolderSearch className="mr-1.5 h-3.5 w-3.5" />
            待确认候选
            <Badge variant="secondary" className="ml-1.5 tabular-nums">
              {candidatesTotal}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="assets">
            <Layers className="mr-1.5 h-3.5 w-3.5" />
            已入库资产
          </TabsTrigger>
          <TabsTrigger value="history">
            <History className="mr-1.5 h-3.5 w-3.5" />
            入库历史
          </TabsTrigger>
          <TabsTrigger value="scans">
            <ScanSearch className="mr-1.5 h-3.5 w-3.5" />
            目录扫描
          </TabsTrigger>
        </TabsList>

        {/* 1. 待确认候选 */}
        <TabsContent value="candidates" className="space-y-4">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>待确认媒体候选</CardTitle>
                <CardDescription className="mt-1 tabular-nums">共 {candidatesTotal} 条候选等待确认或修正身份</CardDescription>
              </div>
              {selectedCandidates.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    disabled={!batchPlan.canSubmit}
                    title={batchPlan.blockedReason || '使用已识别的真实 TMDB 身份批量确认入库'}
                    onClick={() => setBatchConfirmOpen(true)}
                  >
                    批量确认入库（{selectedCandidates.length}）
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {selectedCandidates.length > 0 && batchPlan.blockedReason && (
                <div
                  role="alert"
                  data-testid="batch-confirm-blocked-reason"
                  className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
                >
                  {batchPlan.blockedReason}
                </div>
              )}
              {candidatesQuery.isLoading ? (
                <LoadingSkeleton rows={4} cards={0} />
              ) : candidatesQuery.isError ? (
                <ErrorState title="候选列表加载失败" error={candidatesQuery.error} onRetry={() => void candidatesQuery.refetch()} />
              ) : candidates.length === 0 ? (
                <EmptyState
                  icon={FolderSearch}
                  title="当前没有待确认候选"
                  description="在「目录扫描」发起云盘目录扫描后，新发现的媒体文件将出现在这里。"
                  actionLabel="前往目录扫描"
                  onAction={() => setTab('scans')}
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {candidates.map((c) => {
                    const rec = recognizedById[c.id]
                    const match = rec?.selected ?? rec?.matches?.[0]
                    return (
                      <div
                        key={c.id}
                        data-testid="organize-candidate-row"
                        className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <label className="flex min-w-0 flex-1 items-start gap-3 cursor-pointer">
                          <input
                            type="checkbox"
                            aria-label={`选择 ${c.name || c.path}`}
                            checked={selectedCandidateIds.includes(c.id)}
                            onChange={() => toggleSelectCandidate(c.id)}
                            className="mt-1 h-4 w-4 accent-primary"
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-medium text-foreground">{c.name}</span>
                              <Badge variant="secondary">{formatOrganizeState(c.state)}</Badge>
                              {match?.id && match.id > 0 ? (
                                <Badge variant="success" className="font-mono text-[11px]">
                                  TMDB {match.id} · {match.title || (match.mediaType === 'series' ? '剧集' : '电影')}
                                </Badge>
                              ) : (
                                <Badge variant="outline">未识别身份</Badge>
                              )}
                            </div>
                            <div className="truncate font-mono text-[11px] text-muted-foreground">{c.path}</div>
                          </div>
                        </label>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={recognizeMutation.isPending && recognizeMutation.variables === c.id}
                            onClick={() => recognizeMutation.mutate(c.id)}
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            重新识别
                          </AsyncActionButton>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openIdentityEditor({ kind: 'candidate', item: c })}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            修正并确认
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
              {(candidatesQuery.data?.total ?? 0) > PAGE_SIZE && (
                <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    第 {page} / {Math.max(1, Math.ceil((candidatesQuery.data?.total ?? 0) / PAGE_SIZE))} 页 · 共{' '}
                    {candidatesQuery.data?.total ?? 0} 项
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage('candidates', page - 1)}>
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page * PAGE_SIZE >= (candidatesQuery.data?.total ?? 0)}
                      onClick={() => setPage('candidates', page + 1)}
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. 已入库资产（S1-03 连续修正身份） */}
        <TabsContent value="assets" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>已入库资产</CardTitle>
              <CardDescription className="tabular-nums">共 {assetsTotal} 条资产 · 支持随时连续修正 TMDB 作品身份</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {assetsQuery.isLoading ? (
                <LoadingSkeleton rows={4} cards={0} />
              ) : assetsQuery.isError ? (
                <ErrorState title="资产列表加载失败" error={assetsQuery.error} onRetry={() => void assetsQuery.refetch()} />
              ) : assets.length === 0 ? (
                <EmptyState
                  icon={Layers}
                  title="暂无已入库资产"
                  description="确认候选入库后，关联资产与 STRM 路径将在此管理。"
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {assets.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailAsset(a)}
                            className="truncate text-left text-sm font-medium text-foreground hover:text-primary hover:underline cursor-pointer"
                          >
                            {a.title || a.id}
                          </button>
                          <Badge variant="secondary">{a.mediaType === 'series' ? '剧集' : '电影'}</Badge>
                          <Badge variant="outline">{formatOrganizeState(a.state)}</Badge>
                        </div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">{a.path}</div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openIdentityEditor({ kind: 'asset', item: a })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          修正身份
                        </Button>
                        <AsyncActionButton
                          size="sm"
                          variant="outline"
                          pending={
                            grantMutation.isPending &&
                            grantMutation.variables?.id === a.id &&
                            grantMutation.variables?.action === 'rotate'
                          }
                          onClick={() => grantMutation.mutate({ id: a.id, action: 'rotate' })}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          轮换授权
                        </AsyncActionButton>
                        <AsyncActionButton
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 dark:text-rose-400"
                          pending={
                            grantMutation.isPending &&
                            grantMutation.variables?.id === a.id &&
                            grantMutation.variables?.action === 'revoke'
                          }
                          onClick={() => grantMutation.mutate({ id: a.id, action: 'revoke' })}
                        >
                          撤销授权
                        </AsyncActionButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {(assetsQuery.data?.total ?? 0) > PAGE_SIZE && (
                <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    第 {page} / {Math.max(1, Math.ceil((assetsQuery.data?.total ?? 0) / PAGE_SIZE))} 页 · 共{' '}
                    {assetsQuery.data?.total ?? 0} 项
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage('assets', page - 1)}>
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page * PAGE_SIZE >= (assetsQuery.data?.total ?? 0)}
                      onClick={() => setPage('assets', page + 1)}
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. 入库历史 */}
        <TabsContent value="history" className="space-y-4">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>入库整理历史</CardTitle>
                <CardDescription className="mt-1 tabular-nums">共 {historyTotal} 条记录</CardDescription>
              </div>
              <Input
                aria-label="搜索入库历史"
                value={historyQueryText}
                onChange={(e) => setHistoryQueryText(e.target.value)}
                placeholder="按片名或路径筛选"
                className="h-8 w-52 text-xs"
              />
            </CardHeader>
            <CardContent className="space-y-3">
              {activityQuery.isLoading ? (
                <LoadingSkeleton rows={4} cards={0} />
              ) : activityQuery.isError ? (
                <ErrorState title="入库历史加载失败" error={activityQuery.error} />
              ) : historyItems.length === 0 ? (
                <EmptyState icon={History} title="暂无入库历史记录" description="整理、上传或入库完成后的操作轨迹会记录于此。" />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {historyItems.map((h) => {
                    const action = historyAction(h.kind, h.state)
                    return (
                      <div key={`${h.kind}:${h.id}`} data-testid="history-row" className="space-y-1 px-4 py-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-foreground">{h.media?.title || h.destination || h.id}</span>
                          <div className="flex items-center gap-1.5">
                            <Badge
                              variant={
                                h.state === 'succeeded' || h.state === 'applied' || h.state === 'imported'
                                  ? 'success'
                                  : h.state === 'failed' || h.state === 'conflict'
                                    ? 'destructive'
                                    : 'secondary'
                              }
                            >
                              {formatOrganizeState(h.state)}
                            </Badge>
                            {action && (
                              <AsyncActionButton
                                size="sm"
                                variant="outline"
                                pending={
                                  historyActionMutation.isPending && historyActionMutation.variables?.item.id === h.id
                                }
                                onClick={() => historyActionMutation.mutate({ type: action.type, item: h })}
                              >
                                <RotateCcw className="h-3 w-3" />
                                {action.label}
                              </AsyncActionButton>
                            )}
                            {canRemoveHistory(h.kind, h.state) && (
                              <AsyncActionButton
                                size="sm"
                                variant="ghost"
                                className="text-rose-600 dark:text-rose-400"
                                pending={removeHistoryMutation.isPending && removeHistoryMutation.variables?.id === h.id}
                                onClick={() => removeHistoryMutation.mutate({ id: h.id, kind: h.kind, updatedAt: h.updatedAt || '' })}
                              >
                                <Trash2 className="h-3 w-3" />
                                移除
                              </AsyncActionButton>
                            )}
                          </div>
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground break-all">{h.destination || h.source}</div>
                        {h.message && <div className="text-muted-foreground">{h.message}</div>}
                      </div>
                    )
                  })}
                </div>
              )}
              {historyTotal > PAGE_SIZE && (
                <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">第 {page} 页 · 共 {historyTotal} 条</span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage('history', page - 1)}>
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page * PAGE_SIZE >= historyTotal}
                      onClick={() => setPage('history', page + 1)}
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 4. 目录扫描（S1-04 无持久锁，5xx 表单立即可用） */}
        <TabsContent value="scans" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>发起云端目录扫描</CardTitle>
              <CardDescription>扫描指定目录并发现新媒体文件；提交失败或结果未知时表单保持可用，不会锁定页面</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {scanFailure && (
                <div
                  role="alert"
                  className={`flex flex-col gap-3 rounded-xl border p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
                    scanFailure.unknownOutcome
                      ? 'border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                      : 'border-rose-500/35 bg-rose-500/[0.06] text-rose-800 dark:text-rose-200'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-semibold">{scanFailure.title}</div>
                      <div className="mt-0.5 opacity-90">{scanFailure.description}</div>
                    </div>
                  </div>
                  {scanFailure.unknownOutcome && (
                    <Button size="sm" variant="outline" onClick={() => void scansQuery.refetch()}>
                      核对扫描记录
                    </Button>
                  )}
                </div>
              )}

              {lastScanId && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>扫描任务已受理（编号 {lastScanId}），可直接调整目录并随时发起下一次扫描。</span>
                </div>
              )}

              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (scanRoot.trim()) scanMutation.mutate()
                }}
              >
                <Input
                  aria-label="扫描目录路径"
                  value={scanRoot}
                  onChange={(e) => setScanRoot(e.target.value)}
                  placeholder="输入云端目录路径，如 /115/Movies"
                />
                <AsyncActionButton
                  type="submit"
                  size="sm"
                  className="shrink-0"
                  pending={scanMutation.isPending}
                  pendingLabel="提交扫描..."
                  disabled={!scanRoot.trim()}
                >
                  <Play className="h-3.5 w-3.5" />
                  发起扫描
                </AsyncActionButton>
              </form>

              <div className="space-y-2 pt-2">
                <div className="text-xs font-medium text-muted-foreground tabular-nums">
                  最近扫描记录（共 {scansTotal} 条）
                </div>
                {scansQuery.isLoading ? (
                  <LoadingSkeleton rows={3} cards={0} />
                ) : scans.length === 0 ? (
                  <div className="rounded-xl border border-border bg-secondary/40 px-4 py-5 text-center text-xs text-muted-foreground">
                    暂无扫描记录
                  </div>
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border">
                    {scans.map((s) => (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                        <div className="space-y-0.5">
                          <div className="font-mono font-medium text-foreground">{s.root}</div>
                          <div className="text-muted-foreground tabular-nums">
                            文件 {s.files} · 目录 {s.completedDirectories}/{s.directories} · {new Date(s.createdAt).toLocaleString('zh-CN')}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={s.state === 'succeeded' ? 'success' : s.state === 'failed' ? 'destructive' : 'info'}>
                            {formatOrganizeState(s.state)}
                          </Badge>
                          {(s.state === 'running' || s.state === 'pending') && (
                            <AsyncActionButton
                              size="sm"
                              variant="outline"
                              pending={scanControlMutation.isPending && scanControlMutation.variables?.id === s.id}
                              onClick={() => scanControlMutation.mutate({ id: s.id, action: 'pause' })}
                            >
                              <Pause className="h-3 w-3" />
                              暂停
                            </AsyncActionButton>
                          )}
                          {s.state === 'paused' && (
                            <AsyncActionButton
                              size="sm"
                              variant="outline"
                              pending={scanControlMutation.isPending && scanControlMutation.variables?.id === s.id}
                              onClick={() => scanControlMutation.mutate({ id: s.id, action: 'resume' })}
                            >
                              <Play className="h-3 w-3" />
                              恢复
                            </AsyncActionButton>
                          )}
                          {(s.state === 'running' || s.state === 'pending' || s.state === 'paused') && (
                            <AsyncActionButton
                              size="sm"
                              variant="ghost"
                              className="text-rose-600 dark:text-rose-400"
                              pending={scanControlMutation.isPending && scanControlMutation.variables?.id === s.id}
                              onClick={() => scanControlMutation.mutate({ id: s.id, action: 'cancel' })}
                            >
                              <Square className="h-3 w-3" />
                              取消
                            </AsyncActionButton>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {(scansQuery.data?.total ?? 0) > PAGE_SIZE && (
                  <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      第 {page} / {Math.max(1, Math.ceil((scansQuery.data?.total ?? 0) / PAGE_SIZE))} 页 · 共{' '}
                      {scansQuery.data?.total ?? 0} 条
                    </span>
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage('scans', page - 1)}>
                        上一页
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={page * PAGE_SIZE >= (scansQuery.data?.total ?? 0)}
                        onClick={() => setPage('scans', page + 1)}
                      >
                        下一页
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-primary" />
                定时扫描计划
              </CardTitle>
              <CardDescription>按 Cron 周期自动扫描指定云盘目录，发现新增媒体并生成待确认候选。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {editingSchedule && (
                <div className="font-medium text-foreground">
                  正在编辑：<span className="font-mono">{editingSchedule.root}</span>（目录不可修改，如需更换请新建计划）
                </div>
              )}
              {editingSchedule && scheduleConflict && (
                <div
                  role="alert"
                  data-testid="schedule-conflict"
                  className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-amber-900 dark:text-amber-200"
                >
                  该计划已在别处被修改，你的内容尚未保存。最新设置为：Cron {editingSchedule.cron}，变化推送
                  {editingSchedule.watchChanges ? '开启' : '关闭'}，{editingSchedule.enabled ? '已启用' : '已停用'}
                  。你填写的内容已保留，核对后再次点击「保存修改」会覆盖最新设置。
                </div>
              )}
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (scheduleRoot.trim() && scheduleCron.trim()) saveScheduleMutation.mutate()
                }}
              >
                <Input
                  aria-label="定时扫描目录"
                  value={scheduleRoot}
                  readOnly={Boolean(editingSchedule)}
                  onChange={(e) => setScheduleRoot(e.target.value)}
                  placeholder="/115/Media"
                />
                <Input
                  aria-label="定时扫描 Cron"
                  value={scheduleCron}
                  onChange={(e) => setScheduleCron(e.target.value)}
                  placeholder="0 */6 * * *"
                  className="font-mono sm:w-44"
                />
                <label className="inline-flex shrink-0 items-center gap-1.5 px-2 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scheduleWatchChanges}
                    onChange={(e) => setScheduleWatchChanges(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--accent)]"
                  />
                  <span>CD2 变化推送</span>
                </label>
                <AsyncActionButton
                  type="submit"
                  size="sm"
                  className="shrink-0"
                  pending={saveScheduleMutation.isPending}
                  disabled={!scheduleRoot.trim() || !scheduleCron.trim()}
                >
                  {editingSchedule ? '保存修改' : '保存扫描计划'}
                </AsyncActionButton>
                {editingSchedule && (
                  <Button type="button" size="sm" variant="outline" onClick={() => startEditSchedule(null)}>
                    取消编辑
                  </Button>
                )}
              </form>
              <p className="text-muted-foreground">
                变化推送：CloudDrive2 报告文件变化后约 10 秒开始扫描该目录。推送连接约每 75
                秒重连一次，重连后会补扫整个目录以防遗漏，与该目录上次扫描结束至少间隔 15
                分钟。目录较大时会明显增加 CloudDrive2 和数据库负载，建议先对较小的目录开启；关闭后仍按 Cron 定期扫描。
              </p>
              {(scanSchedulesQuery.data ?? []).length > 0 && (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(scanSchedulesQuery.data ?? []).map((sch) => (
                    <div key={sch.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                      <div>
                        <div className="font-mono font-medium text-foreground">{sch.root}</div>
                        <div className="text-[11px] text-muted-foreground">
                          Cron：{sch.cron} · 变化推送：{formatWatchState(sch)}
                          {sch.enabled && sch.nextRunAt ? ` · 下次 ${new Date(sch.nextRunAt).toLocaleString('zh-CN')}` : ''}
                        </div>
                        {sch.lastError && <div className="text-[11px] text-rose-600 dark:text-rose-400">{sch.lastError}</div>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge variant={sch.enabled ? 'success' : 'secondary'}>
                          {sch.enabled ? '已启用' : '已停用'}
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`编辑 ${sch.root}`}
                          onClick={() => startEditSchedule(sch)}
                        >
                          <Pencil className="h-3 w-3" />
                          编辑
                        </Button>
                        <AsyncActionButton
                          size="sm"
                          variant="outline"
                          aria-label={`${sch.enabled ? '停用' : '启用'} ${sch.root}`}
                          pending={toggleScheduleMutation.isPending && toggleScheduleMutation.variables?.id === sch.id}
                          onClick={() => toggleScheduleMutation.mutate(scheduleUpdateInput(sch, { enabled: !sch.enabled }))}
                        >
                          {sch.enabled ? '停用' : '启用'}
                        </AsyncActionButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* S1-03: 身份修正弹窗（纯 mutation，保存成功后立即可二次修正） */}
      <Dialog open={Boolean(identityTarget)} onOpenChange={(o) => !o && setIdentityTarget(null)}>
        <DialogContent className="max-w-[520px]">
          <DialogHeader>
            <DialogTitle>修正媒体身份</DialogTitle>
            <DialogDescription>
              目标：{identityTarget?.kind === 'candidate' ? identityTarget.item.name : identityTarget?.item.title || identityTarget?.item.path}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="max-h-[65vh] space-y-3.5 overflow-y-auto">
            {(identityMutation.error || identityPreviewMutation.error) && (
              <ErrorState title="身份修正失败" error={identityMutation.error ?? identityPreviewMutation.error} />
            )}
            <div className="space-y-2 rounded-xl border border-border bg-secondary/30 p-3">
              <div className="text-xs font-medium text-foreground">按片名搜索 TMDB 作品（点击一键填入）</div>
              <div className="flex gap-2">
                <Input
                  aria-label="搜索 TMDB 作品"
                  value={idSearchQuery}
                  onChange={(e) => setIdSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && idSearchQuery.trim()) {
                      e.preventDefault()
                      idTmdbSearchMutation.mutate()
                    }
                  }}
                  placeholder="输入电影或剧集名称..."
                  className="h-8 text-xs"
                />
                <AsyncActionButton
                  type="button"
                  size="sm"
                  variant="outline"
                  pending={idTmdbSearchMutation.isPending}
                  disabled={!idSearchQuery.trim()}
                  onClick={() => idTmdbSearchMutation.mutate()}
                >
                  搜索 TMDB
                </AsyncActionButton>
              </div>
              {idSearchMatches.length > 0 && (
                <div className="max-h-36 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-card">
                  {idSearchMatches.slice(0, 8).map((m) => (
                    <button
                      key={`${m.mediaType}-${m.id}`}
                      type="button"
                      onClick={() =>
                        editIdentity(() => {
                          setIdTmdbId(String(m.id))
                          setIdMediaType(m.mediaType === 'series' ? 'series' : 'movie')
                        })
                      }
                      className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-secondary/60 cursor-pointer"
                    >
                      <span className="truncate font-medium text-foreground">
                        {m.title}
                        {m.year ? ` (${m.year})` : ''}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        {m.mediaType === 'series' ? '剧集' : '电影'} #{m.id}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">媒体类型</label>
                <Select value={idMediaType} onValueChange={(v) => editIdentity(() => setIdMediaType(v as 'movie' | 'series'))}>
                  <SelectTrigger aria-label="身份媒体类型">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="movie">电影</SelectItem>
                    <SelectItem value="series">剧集</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="identity-tmdb-id" className="text-xs font-medium text-muted-foreground">
                  TMDB ID
                </label>
                <Input
                  id="identity-tmdb-id"
                  inputMode="numeric"
                  value={idTmdbId}
                  onChange={(e) => editIdentity(() => setIdTmdbId(e.target.value.replace(/\D/g, '')))}
                  placeholder="如 693134"
                />
              </div>
            </div>
            {idMediaType === 'series' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="identity-season" className="text-xs font-medium text-muted-foreground">
                    季数（0 表示特别篇）
                  </label>
                  <Input
                    id="identity-season"
                    type="number"
                    min={0}
                    value={idSeason}
                    onChange={(e) => editIdentity(() => setIdSeason(e.target.value))}
                    placeholder="请核对后填写"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="identity-episodes" className="text-xs font-medium text-muted-foreground">
                    集数（逗号分隔）
                  </label>
                  <Input
                    id="identity-episodes"
                    value={idEpisodes}
                    onChange={(e) => editIdentity(() => setIdEpisodes(e.target.value))}
                    placeholder="如 1 或 1,2"
                  />
                </div>
              </div>
            )}
            {identityNeedsPreview && !identityPreview && (
              <p className="text-xs text-muted-foreground">
                本次修改会影响 STRM 与资料文件的位置，请先预览影响，确认后再保存；云端媒体文件和播放链接不变。
              </p>
            )}
            {identityPreview && (
              <div className="space-y-2 rounded-xl border border-border bg-secondary/30 p-3 text-xs">
                <div className="font-medium text-foreground">将处理以下输出文件（云端媒体文件和播放链接不变）</div>
                <ul className="max-h-40 space-y-1 overflow-y-auto">
                  {(identityPreview.preview.operations ?? []).map((op) => (
                    <li key={`${op.operation}:${op.path}`} className="flex items-start gap-2">
                      <Badge variant={op.operation === 'write' ? 'info' : 'secondary'} className="shrink-0">
                        {op.operation === 'write' ? '写入' : '归档旧文件'}
                      </Badge>
                      <span className="break-all font-mono text-[11px]">{op.path}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setIdentityTarget(null)}>
              取消
            </Button>
            {identityNeedsPreview && !identityPreview ? (
              <AsyncActionButton
                size="sm"
                pending={identityPreviewMutation.isPending}
                pendingLabel="预览中..."
                disabled={!idTmdbId.trim()}
                onClick={() => identityPreviewMutation.mutate()}
              >
                预览影响
              </AsyncActionButton>
            ) : (
              <AsyncActionButton
                size="sm"
                pending={identityMutation.isPending}
                pendingLabel="保存中..."
                disabled={!idTmdbId.trim()}
                onClick={() => identityMutation.mutate(identityPreview?.input)}
              >
                {identityPreview ? '确认迁移并保存' : '保存身份'}
              </AsyncActionButton>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 资产详情弹窗 */}
      <Dialog open={Boolean(detailAsset)} onOpenChange={(o) => !o && setDetailAsset(null)}>
        <DialogContent className="max-w-[500px]">
          <DialogHeader>
            <DialogTitle>已入库资产详情</DialogTitle>
            <DialogDescription>{detailAsset?.title || detailAsset?.id}</DialogDescription>
          </DialogHeader>
          {detailAsset && (
            <DialogBody className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{detailAsset.mediaType === 'series' ? '剧集' : '电影'}</Badge>
                <Badge variant="outline">{formatOrganizeState(detailAsset.state)}</Badge>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">源路径</div>
                <div className="mt-0.5 break-all rounded-lg border border-border bg-secondary/40 p-2 font-mono text-[11px]">
                  {detailAsset.path || '—'}
                </div>
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            {detailAsset && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const target = detailAsset
                  setDetailAsset(null)
                  openIdentityEditor({ kind: 'asset', item: target })
                }}
              >
                修正身份
              </Button>
            )}
            <Button size="sm" onClick={() => setDetailAsset(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 批量确认入库弹窗 */}
      <ConfirmDialog
        open={batchConfirmOpen}
        onOpenChange={setBatchConfirmOpen}
        title="确认批量入库？"
        description={`将按已识别结果批量确认 ${selectedCandidates.length} 个媒体候选入库。`}
        confirmLabel="确认批量入库"
        pending={batchConfirmMutation.isPending}
        onConfirm={() => batchConfirmMutation.mutate()}
      />
    </div>
  )
}
