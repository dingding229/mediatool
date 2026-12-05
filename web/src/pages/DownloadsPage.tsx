import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  ArrowRight,
  CloudUpload,
  Download,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import {
  cleanupDownloadTask,
  controlTransferTask,
  createManualDownloadUrl,
  formatBackendTotalLabel,
  formatCleanupStatus,
  formatDownloadTmdbLabel,
  getDownloadCleanupEligibility,
  getDownloadSourcePreview,
  getTransferOutputPreview,
  importManualDownload,
  inspectManualDownload,
  listDownloadTasks,
  listManualDownloads,
  listTransferTasks,
  reconcileDownloadCleanup,
  reconfirmDownloadSource,
  retryManualDownload,
  retryPipelineItem,
  syncDownloads,
  uploadManualTorrentFile,
  type DownloadTask,
  type ManualDownloadTask,
  type TransferTask,
} from '@/api/downloads'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/sonner'
import { useTabSearch } from '@/router/use-tab-search'

type DownloadTab = 'tasks' | 'uploads' | 'manual'
const VALID_TABS: readonly DownloadTab[] = ['tasks', 'uploads', 'manual']
const PAGE_SIZE = 25

function formatBytes(bytes?: number | null): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${v.toFixed(i >= 2 ? 2 : 0)} ${units[i]}`
}

function downloadStateBadge(state: string): { label: string; variant: 'success' | 'warning' | 'destructive' | 'info' | 'secondary' } {
  switch (state) {
    case 'imported':
    case 'strm_ready':
    case 'completed':
      return { label: state === 'imported' ? '已入库' : state === 'strm_ready' ? 'STRM 就绪' : '已完成', variant: 'success' }
    case 'verified':
      return { label: '已校验待入库', variant: 'info' }
    case 'artifacts_pending':
    case 'refresh_requested':
      return { label: state === 'artifacts_pending' ? '待生成元数据' : '待刷新媒体库', variant: 'info' }
    case 'pending':
    case 'starting':
    case 'submitting':
      return { label: state === 'starting' ? '启动中' : state === 'submitting' ? '提交中' : '排队中', variant: 'secondary' }
    case 'downloading':
    case 'local_complete':
    case 'added':
    case 'uploading':
    case 'running':
      return { label: state === 'local_complete' ? '下载完成' : state === 'uploading' ? '上传中' : '进行中', variant: 'info' }
    case 'needs_output_reconciliation':
    case 'output_resume_approved':
    case 'uncertain':
    case 'absent_confirmed':
      return {
        label:
          state === 'needs_output_reconciliation'
            ? '待核对输出'
            : state === 'output_resume_approved'
              ? '已批准续传'
              : state === 'absent_confirmed'
                ? '目标不存在'
                : '状态待核对',
        variant: 'warning',
      }
    case 'failed':
    case 'blocked':
      return { label: state === 'blocked' ? '已阻塞' : '失败', variant: 'destructive' }
    case 'cancelled':
      return { label: '已取消', variant: 'secondary' }
    case 'paused':
      return { label: '已暂停', variant: 'warning' }
    default:
      return { label: state || '待处理', variant: 'secondary' }
  }
}

export function DownloadsPage() {
  const { activeTab: tab, setTab } = useTabSearch('tasks', VALID_TABS)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const searchParams = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown>) ?? {},
  })
  const page = Math.max(1, Number(searchParams.page) || 1)

  const [manualUrl, setManualUrl] = useState('')
  const [importManualTarget, setImportManualTarget] = useState<ManualDownloadTask | null>(null)
  const [importTmdbId, setImportTmdbId] = useState('')
  const [importMediaType, setImportMediaType] = useState<'movie' | 'series'>('movie')
  const [cleanupTarget, setCleanupTarget] = useState<DownloadTask | null>(null)
  const [cleanupHrSatisfied, setCleanupHrSatisfied] = useState(false)
  const [transferAction, setTransferAction] = useState<{
    task: TransferTask
    action: 'pause' | 'resume' | 'retry' | 'cancel'
  } | null>(null)
  const [retryManualTarget, setRetryManualTarget] = useState<ManualDownloadTask | null>(null)

  const tasksQuery = useQuery({
    queryKey: queryKeys.downloads.tasks(tab === 'tasks' ? page : 1, PAGE_SIZE),
    queryFn: () => listDownloadTasks({ page: tab === 'tasks' ? page : 1, pageSize: PAGE_SIZE }),
  })

  const transfersQuery = useQuery({
    queryKey: queryKeys.downloads.transfers(tab === 'uploads' ? page : 1, PAGE_SIZE),
    queryFn: () => listTransferTasks({ page: tab === 'uploads' ? page : 1, pageSize: PAGE_SIZE }),
  })

  const manualQuery = useQuery({
    queryKey: queryKeys.downloads.manual(tab === 'manual' ? page : 1, PAGE_SIZE),
    queryFn: () => listManualDownloads({ page: tab === 'manual' ? page : 1, pageSize: PAGE_SIZE }),
  })

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['downloads'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.summary })
  }

  const syncMutation = useMutation({
    mutationFn: syncDownloads,
    onSuccess: (res) => {
      invalidateAll()
      toast.success(res.message || '下载任务状态已同步')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '同步下载任务失败')
    },
  })

  const cleanupMutation = useMutation({
    mutationFn: ({ id, hrSatisfied }: { id: string; hrSatisfied: boolean }) =>
      cleanupDownloadTask(id, { confirm: true, hrSatisfied }),
    onSuccess: () => {
      setCleanupTarget(null)
      setCleanupHrSatisfied(false)
      invalidateAll()
      toast.success('已提交清理请求，后台核对云端文件与安全条件后执行')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '提交清理请求失败')
    },
  })

  const reconcileCleanupMutation = useMutation({
    mutationFn: (id: string) => reconcileDownloadCleanup(id),
    onSuccess: (res) => {
      invalidateAll()
      toast.success(res.message || '已完成清理状态核对')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '核对清理状态失败')
    },
  })

  const transferControlMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'pause' | 'resume' | 'retry' | 'cancel' }) =>
      action === 'retry'
        ? controlTransferTask(id, { action: 'reconcile', allowRestartIfAbsent: true })
        : controlTransferTask(id, { action }),
    onSuccess: () => {
      setTransferAction(null)
      invalidateAll()
      toast.success('上传控制指令已受理')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '上传控制失败')
    },
  })

  const addManualMutation = useMutation({
    mutationFn: (url: string) => createManualDownloadUrl(url.trim()),
    onSuccess: () => {
      setManualUrl('')
      invalidateAll()
      toast.success('手动下载任务已提交')
    },
  })

  const uploadTorrentMutation = useMutation({
    mutationFn: (file: File) => uploadManualTorrentFile(file),
    onSuccess: () => {
      invalidateAll()
      toast.success('种子文件已上传并提交至下载器')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '上传种子文件失败')
    },
  })

  const importManualMutation = useMutation({
    mutationFn: () => {
      if (!importManualTarget) throw new Error('未选择手动下载任务')
      const tmdbId = Number.parseInt(importTmdbId.trim(), 10)
      if (!Number.isFinite(tmdbId) || tmdbId <= 0) throw new Error('请填写有效的 TMDB ID')
      return importManualDownload(importManualTarget.id, { tmdbId, mediaType: importMediaType, confirm: true })
    },
    onSuccess: () => {
      setImportManualTarget(null)
      setImportTmdbId('')
      invalidateAll()
      toast.success('已按所选 TMDB 身份提交入库')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '选择身份入库失败')
    },
  })

  const retryManualMutation = useMutation({
    mutationFn: (id: string) => retryManualDownload(id, { confirm: true, acceptDuplicateRisk: true }),
    onSuccess: () => {
      setRetryManualTarget(null)
      invalidateAll()
      toast.success('已重新排队手动下载')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '重试手动下载失败')
    },
  })

  const tasks = tasksQuery.data?.items ?? []
  const tasksTotal = tasksQuery.data?.total
  const tasksTotalPages = Math.max(1, Math.ceil((tasksTotal ?? 0) / PAGE_SIZE))

  const transfers = transfersQuery.data?.items ?? []
  const transfersTotal = transfersQuery.data?.total
  const transfersTotalPages = Math.max(1, Math.ceil((transfersTotal ?? 0) / PAGE_SIZE))

  const [sourcePreviewData, setSourcePreviewData] = useState<{ id: string; payload: Record<string, unknown> } | null>(null)
  const [transferPreviewData, setTransferPreviewData] = useState<{ id: string; payload: Record<string, unknown> } | null>(null)

  const sourcePreviewMutation = useMutation({
    mutationFn: async (id: string) => ({ id, payload: await getDownloadSourcePreview(id) }),
    onSuccess: (res) => setSourcePreviewData(res),
  })

  const reconfirmSourceMutation = useMutation({
    mutationFn: (id: string) =>
      reconfirmDownloadSource(id, { confirmInitialIdentity: true, confirmSourceBinding: true }),
    onSuccess: () => {
      toast.success('已重新确认下载来源绑定')
      setSourcePreviewData(null)
      void queryClient.invalidateQueries({ queryKey: ['downloads'] })
    },
  })

  const retryPipelineMutation = useMutation({
    mutationFn: (p: { kind: 'downloads' | 'transfers'; id: string }) => retryPipelineItem(p.kind, p.id),
    onSuccess: () => {
      toast.success('已提交流水线重试')
      void queryClient.invalidateQueries({ queryKey: ['downloads'] })
    },
  })

  const transferOutputPreviewMutation = useMutation({
    mutationFn: async (id: string) => ({ id, payload: await getTransferOutputPreview(id) }),
    onSuccess: (res) => setTransferPreviewData(res),
  })

  const inspectManualMutation = useMutation({
    mutationFn: (id: string) => inspectManualDownload(id),
    onSuccess: () => {
      toast.success('已完成手动下载内容识别探测')
      void queryClient.invalidateQueries({ queryKey: ['downloads', 'manual'] })
    },
  })

  const manualTasks = manualQuery.data?.items ?? []
  const manualTotal = manualQuery.data?.total
  const manualTotalPages = Math.max(1, Math.ceil((manualTotal ?? 0) / PAGE_SIZE))

  const setPage = (nextTab: DownloadTab, nextPage: number) => {
    void navigate({
      to: '/downloads',
      search: { tab: nextTab, page: nextPage } as never,
      replace: true,
    })
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="下载"
        description="下载、做种、115 上传入库与手动添加分开跟进；100% 传输不代表文件校验或播放就绪"
        actions={
          <>
            <AsyncActionButton
              size="sm"
              pending={syncMutation.isPending}
              pendingLabel="同步中..."
              onClick={() => syncMutation.mutate()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              同步下载任务
            </AsyncActionButton>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void navigate({ to: '/search', search: { tab: 'query' } as never })}
            >
              搜索资源
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as DownloadTab)}>
        <TabsList>
          <TabsTrigger value="tasks">
            <Download className="mr-1.5 h-3.5 w-3.5" />
            下载任务
            {tasksTotal !== undefined && (
              <Badge variant="secondary" className="ml-1.5 tabular-nums">
                {tasksTotal}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="uploads">
            <CloudUpload className="mr-1.5 h-3.5 w-3.5" />
            上传入库
            {transfersTotal !== undefined && (
              <Badge variant="secondary" className="ml-1.5 tabular-nums">
                {transfersTotal}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="manual">
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            手动添加
            {manualTotal !== undefined && (
              <Badge variant="secondary" className="ml-1.5 tabular-nums">
                {manualTotal}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        {/* 1. 下载任务 */}
        <TabsContent value="tasks" className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>下载任务</CardTitle>
                <CardDescription className="mt-1 tabular-nums">
                  {formatBackendTotalLabel(tasksTotal, tasksQuery.isLoading)} · 下载进度与做种状态独立，原文件保留在下载器中
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {tasksQuery.isLoading ? (
                <LoadingSkeleton rows={5} cards={0} />
              ) : tasksQuery.isError ? (
                <ErrorState title="下载任务加载失败" error={tasksQuery.error} onRetry={() => void tasksQuery.refetch()} />
              ) : tasks.length === 0 ? (
                <EmptyState
                  icon={Download}
                  title="尚无下载任务"
                  description="配置下载器与站点后，可在「搜索」页投递资源，或通过「手动添加」提交磁力链接。"
                  actionLabel="前往搜索资源"
                  onAction={() => void navigate({ to: '/search', search: { tab: 'query' } as never })}
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {tasks.map((task) => {
                    const st = downloadStateBadge(task.state)
                    const pct = task.progress === null || task.progress === undefined ? null : Math.round(task.progress * 100)
                    const cleanupStatus = formatCleanupStatus(task.cleanupState, task.cleanupMessage)
                    const eligibility = getDownloadCleanupEligibility(task)
                    return (
                      <div
                        key={task.id}
                        data-testid="download-task-row"
                        className="flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-foreground">
                              {task.media?.title || task.title || task.resourceId || task.id}
                            </span>
                            <Badge variant={st.variant}>{st.label}</Badge>
                            {cleanupStatus && (
                              <Badge variant={cleanupStatus.variant} data-testid="download-cleanup-badge">
                                {cleanupStatus.label}
                              </Badge>
                            )}
                            {task.media?.id > 0 && (
                              <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                                {formatDownloadTmdbLabel(task.media)}
                              </Badge>
                            )}
                            {task.siteName && <Badge variant="secondary">{task.siteName}</Badge>}
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground tabular-nums">
                            <span>体积 {formatBytes(task.resourceSize)}</span>
                            <span>速度 ↓ {formatBytes(task.downloadSpeed)}/s</span>
                            <span>做种 {task.seeds} · 连接 {task.peers}</span>
                            {pct !== null && <span>进度 {pct}%</span>}
                          </div>
                          {pct !== null && (
                            <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-primary transition-all"
                                style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                              />
                            </div>
                          )}
                          {cleanupStatus?.detail && (
                            <div
                              data-testid="download-cleanup-detail"
                              className={`text-xs ${
                                cleanupStatus.variant === 'destructive'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : cleanupStatus.variant === 'warning'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-muted-foreground'
                              }`}
                            >
                              清理状态：{cleanupStatus.detail}
                            </div>
                          )}
                          {task.message && <div className="text-xs text-muted-foreground">{task.message}</div>}
                        </div>

                        <div className="flex shrink-0 flex-col items-start gap-1 lg:items-end">
                          <div className="flex flex-wrap items-center gap-2">
                            {eligibility.needsReconcile && (
                              <AsyncActionButton
                                size="sm"
                                variant="outline"
                                pending={
                                  reconcileCleanupMutation.isPending &&
                                  reconcileCleanupMutation.variables === task.id
                                }
                                onClick={() => reconcileCleanupMutation.mutate(task.id)}
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                核对清理状态
                              </AsyncActionButton>
                            )}
                            <AsyncActionButton
                              size="sm"
                              variant="outline"
                              pending={sourcePreviewMutation.isPending && sourcePreviewMutation.variables === task.id}
                              onClick={() => sourcePreviewMutation.mutate(task.id)}
                            >
                              来源预览
                            </AsyncActionButton>
                            <AsyncActionButton
                              size="sm"
                              variant="outline"
                              pending={
                                retryPipelineMutation.isPending &&
                                retryPipelineMutation.variables?.kind === 'downloads' &&
                                retryPipelineMutation.variables?.id === task.id
                              }
                              onClick={() => retryPipelineMutation.mutate({ kind: 'downloads', id: task.id })}
                            >
                              重试流水线
                            </AsyncActionButton>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                              disabled={!eligibility.eligible}
                              title={eligibility.reason || '已入库后清理本地文件与下载器种子（保留云端媒体与 STRM）'}
                              onClick={() => {
                                setCleanupHrSatisfied(false)
                                setCleanupTarget(task)
                              }}
                            >
                              {eligibility.isRetry ? (
                                <RotateCcw className="h-3.5 w-3.5" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                              {eligibility.isRetry ? '重试清理' : '清理本地与种子'}
                            </Button>
                          </div>
                          {!eligibility.eligible && eligibility.reason && !cleanupStatus && (
                            <span className="text-[11px] text-muted-foreground">{eligibility.reason}</span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {tasksTotalPages > 1 && (
                <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    第 {page} / {tasksTotalPages} 页 · {formatBackendTotalLabel(tasksTotal)}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage('tasks', page - 1)}>
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page >= tasksTotalPages}
                      onClick={() => setPage('tasks', page + 1)}
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. 上传入库 */}
        <TabsContent value="uploads" className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>115 上传入库</CardTitle>
                <CardDescription className="mt-1 tabular-nums">
                  {formatBackendTotalLabel(transfersTotal, transfersQuery.isLoading)} · 先核对远端会话、文件与哈希，再确认入库并保留本地做种源
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {transfersQuery.isLoading ? (
                <LoadingSkeleton rows={4} cards={0} />
              ) : transfersQuery.isError ? (
                <ErrorState title="上传入库任务加载失败" error={transfersQuery.error} onRetry={() => void transfersQuery.refetch()} />
              ) : transfers.length === 0 ? (
                <EmptyState
                  icon={CloudUpload}
                  title="尚无上传入库任务"
                  description="下载完成且 115 存储就绪后，系统会自动准备上传并生成 STRM。"
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {transfers.map((tr) => {
                    const st = downloadStateBadge(tr.state)
                    const pct = tr.total > 0 ? Math.min(100, Math.round((tr.bytes / tr.total) * 100)) : 0
                    return (
                      <div
                        key={tr.id}
                        className="flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-mono text-xs font-medium text-foreground">
                              {tr.destination || tr.id}
                            </span>
                            <Badge variant={st.variant}>{st.label}</Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground tabular-nums">
                            <span>
                              已传 {formatBytes(tr.bytes)} / {formatBytes(tr.total)} ({pct}%)
                            </span>
                            {tr.processingStage && <span>阶段：{tr.processingStage}</span>}
                          </div>
                          {tr.message && <div className="text-xs text-muted-foreground">{tr.message}</div>}
                        </div>

                        <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={transferOutputPreviewMutation.isPending && transferOutputPreviewMutation.variables === tr.id}
                            onClick={() => transferOutputPreviewMutation.mutate(tr.id)}
                          >
                            输出预览
                          </AsyncActionButton>
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={
                              retryPipelineMutation.isPending &&
                              retryPipelineMutation.variables?.kind === 'transfers' &&
                              retryPipelineMutation.variables?.id === tr.id
                            }
                            onClick={() => retryPipelineMutation.mutate({ kind: 'transfers', id: tr.id })}
                          >
                            重试流水线
                          </AsyncActionButton>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setTransferAction({ task: tr, action: 'pause' })}
                          >
                            <Pause className="h-3.5 w-3.5" />
                            暂停
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setTransferAction({ task: tr, action: 'resume' })}
                          >
                            <Play className="h-3.5 w-3.5" />
                            恢复
                          </Button>
                          {tr.flow?.retryable && (
                            <AsyncActionButton
                              size="sm"
                              variant="outline"
                              pending={sourcePreviewMutation.isPending && sourcePreviewMutation.variables === task.id}
                              onClick={() => sourcePreviewMutation.mutate(task.id)}
                            >
                              来源预览
                            </AsyncActionButton>
                            <AsyncActionButton
                              size="sm"
                              variant="outline"
                              pending={
                                retryPipelineMutation.isPending &&
                                retryPipelineMutation.variables?.kind === 'downloads' &&
                                retryPipelineMutation.variables?.id === task.id
                              }
                              onClick={() => retryPipelineMutation.mutate({ kind: 'downloads', id: task.id })}
                            >
                              重试流水线
                            </AsyncActionButton>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setTransferAction({ task: tr, action: 'retry' })}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              重试
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                            onClick={() => setTransferAction({ task: tr, action: 'cancel' })}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            取消
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {transfersTotalPages > 1 && (
                <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    第 {page} / {transfersTotalPages} 页 · {formatBackendTotalLabel(transfersTotal)}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage('uploads', page - 1)}>
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page >= transfersTotalPages}
                      onClick={() => setPage('uploads', page + 1)}
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. 手动添加 */}
        <TabsContent value="manual" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>手动提交磁力或种子链接</CardTitle>
              <CardDescription>
                {formatBackendTotalLabel(manualTotal, manualQuery.isLoading)} · 直接向下载器提交磁力链或 HTTP 种子地址
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {addManualMutation.error && <ErrorState title="提交手动下载失败" error={addManualMutation.error} />}
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (manualUrl.trim()) addManualMutation.mutate(manualUrl)
                }}
              >
                <Input
                  aria-label="磁力或种子链接"
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                  placeholder="输入 magnet:?xt=... 或种子链接"
                />
                <AsyncActionButton
                  type="submit"
                  size="sm"
                  className="shrink-0"
                  pending={addManualMutation.isPending}
                  pendingLabel="提交中..."
                  disabled={!manualUrl.trim()}
                >
                  <Plus className="h-3.5 w-3.5" />
                  提交下载
                </AsyncActionButton>
                <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary/60">
                  <CloudUpload className="h-3.5 w-3.5" />
                  <span>{uploadTorrentMutation.isPending ? '上传中...' : '上传 .torrent'}</span>
                  <input
                    type="file"
                    accept=".torrent"
                    className="hidden"
                    disabled={uploadTorrentMutation.isPending}
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) uploadTorrentMutation.mutate(f)
                      e.target.value = ''
                    }}
                  />
                </label>
              </form>

              {manualQuery.isLoading ? (
                <LoadingSkeleton rows={3} cards={0} />
              ) : manualQuery.isError ? (
                <ErrorState title="手动下载列表加载失败" error={manualQuery.error} />
              ) : manualTasks.length === 0 ? (
                <EmptyState
                  icon={Download}
                  title="暂无手动下载任务"
                  description="在上方粘贴磁力链接即可直接投递到已启用的下载器。"
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {manualTasks.map((m) => {
                    const st = downloadStateBadge(m.state)
                    return (
                      <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium text-foreground">{m.title || m.source || m.id}</span>
                            <Badge variant={st.variant}>{st.label}</Badge>
                          </div>
                          {m.message && <div className="text-muted-foreground">{m.message}</div>}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={inspectManualMutation.isPending && inspectManualMutation.variables === m.id}
                            onClick={() => inspectManualMutation.mutate(m.id)}
                          >
                            识别探测
                          </AsyncActionButton>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setImportManualTarget(m)
                              setImportTmdbId('')
                              setImportMediaType('movie')
                            }}
                          >
                            选择身份入库
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setRetryManualTarget(m)}>
                            <RotateCcw className="h-3.5 w-3.5" />
                            重试
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {manualTotalPages > 1 && (
                <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    第 {page} / {manualTotalPages} 页 · {formatBackendTotalLabel(manualTotal)}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage('manual', page - 1)}>
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page >= manualTotalPages}
                      onClick={() => setPage('manual', page + 1)}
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

      {/* 清理本地下载与种子确认弹窗（仅已入库任务；H&R 须用户显式勾选，绝不默认 true） */}
      <Dialog
        open={Boolean(cleanupTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setCleanupTarget(null)
            setCleanupHrSatisfied(false)
          }
        }}
      >
        <DialogContent className="max-w-[480px]">
          <DialogHeader>
            <DialogTitle>确认清理本地下载与种子？</DialogTitle>
            <DialogDescription>
              此操作仅在云端媒体已入库且复核通过后，从下载器移除「
              {cleanupTarget?.media?.title || cleanupTarget?.title || cleanupTarget?.id || ''}
              」的种子并删除本地源文件；云端媒体与 STRM 链接将保留。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3 text-xs">
            {cleanupTarget?.cleanupState === 'blocked' && cleanupTarget.cleanupMessage && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300">
                上次被阻止原因：{cleanupTarget.cleanupMessage}
              </div>
            )}
            <label className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary/35 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={cleanupHrSatisfied}
                onChange={(e) => setCleanupHrSatisfied(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
              />
              <span className="leading-relaxed text-foreground">
                我已确认满足站点 H&amp;R / 做种要求（未勾选时，若原种子有 H&amp;R 或 H&amp;R 状态未知，后台将自动阻止清理）
              </span>
            </label>
          </DialogBody>
          <DialogFooter>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setCleanupTarget(null)
                setCleanupHrSatisfied(false)
              }}
            >
              取消
            </Button>
            <AsyncActionButton
              size="sm"
              variant="destructive"
              pending={cleanupMutation.isPending}
              onClick={() => {
                if (cleanupTarget) {
                  cleanupMutation.mutate({ id: cleanupTarget.id, hrSatisfied: cleanupHrSatisfied })
                }
              }}
            >
              确认提交清理
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 上传控制确认弹窗 */}
      <ConfirmDialog
        open={Boolean(transferAction)}
        onOpenChange={(o) => !o && setTransferAction(null)}
        title={
          transferAction?.action === 'cancel'
            ? '确认取消上传任务？'
            : transferAction?.action === 'pause'
              ? '确认暂停上传？'
              : transferAction?.action === 'resume'
                ? '确认恢复上传？'
                : '确认重试上传？'
        }
        description={`目标路径：${transferAction?.task.destination || transferAction?.task.id || ''}`}
        confirmLabel="确认执行"
        destructive={transferAction?.action === 'cancel'}
        pending={transferControlMutation.isPending}
        onConfirm={() => {
          if (transferAction) {
            transferControlMutation.mutate({ id: transferAction.task.id, action: transferAction.action })
          }
        }}
      />

      {/* 来源预览与重新确认弹窗 */}
      <Dialog open={Boolean(sourcePreviewData)} onOpenChange={(o) => !o && setSourcePreviewData(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>下载来源预览与恢复</DialogTitle>
            <DialogDescription>核对当前下载任务对应的来源文件后可重新确认来源绑定。</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-secondary/40 p-3 font-mono text-[11px]">
              {sourcePreviewData ? JSON.stringify(sourcePreviewData.payload, null, 2) : ''}
            </pre>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setSourcePreviewData(null)}>
              关闭
            </Button>
            {sourcePreviewData && (
              <AsyncActionButton
                size="sm"
                pending={reconfirmSourceMutation.isPending}
                onClick={() => reconfirmSourceMutation.mutate(sourcePreviewData.id)}
              >
                重新确认来源
              </AsyncActionButton>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 转存输出预览弹窗 */}
      <Dialog open={Boolean(transferPreviewData)} onOpenChange={(o) => !o && setTransferPreviewData(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>上传入库输出预览</DialogTitle>
            <DialogDescription>查看该任务目标入库路径与输出映射。</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-secondary/40 p-3 font-mono text-[11px]">
              {transferPreviewData ? JSON.stringify(transferPreviewData.payload, null, 2) : ''}
            </pre>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" onClick={() => setTransferPreviewData(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 手动下载选择身份入库弹窗 */}
      <Dialog open={Boolean(importManualTarget)} onOpenChange={(o) => !o && setImportManualTarget(null)}>
        <DialogContent className="max-w-[440px]">
          <DialogHeader>
            <DialogTitle>选择身份后入库</DialogTitle>
            <DialogDescription>为「{importManualTarget?.title || importManualTarget?.id}」指定 TMDB 作品身份并触发入库。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="text-muted-foreground">媒体类型</label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={importMediaType === 'movie' ? 'default' : 'outline'}
                  onClick={() => setImportMediaType('movie')}
                >
                  电影
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={importMediaType === 'series' ? 'default' : 'outline'}
                  onClick={() => setImportMediaType('series')}
                >
                  剧集
                </Button>
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="manual-import-tmdb" className="text-muted-foreground">
                TMDB ID
              </label>
              <Input
                id="manual-import-tmdb"
                inputMode="numeric"
                value={importTmdbId}
                onChange={(e) => setImportTmdbId(e.target.value.replace(/\D/g, ''))}
                placeholder="如 693134"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setImportManualTarget(null)}>
              取消
            </Button>
            <AsyncActionButton
              size="sm"
              pending={importManualMutation.isPending}
              disabled={!importTmdbId.trim()}
              onClick={() => importManualMutation.mutate()}
            >
              确认入库
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 手动下载重试确认弹窗 */}
      <ConfirmDialog
        open={Boolean(retryManualTarget)}
        onOpenChange={(o) => !o && setRetryManualTarget(null)}
        title="确认重试手动下载？"
        description={`将重新提交「${retryManualTarget?.title || retryManualTarget?.source || ''}」至下载器。`}
        confirmLabel="确认重试"
        pending={retryManualMutation.isPending}
        onConfirm={() => {
          if (retryManualTarget) retryManualMutation.mutate(retryManualTarget.id)
        }}
      />
    </div>
  )
}
