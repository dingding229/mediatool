import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  LayoutGrid,
  List,
  Pencil,
  RefreshCw,
  ScanSearch,
  Trash2,
  Wrench,
} from 'lucide-react'
import {
  approveFileBatch,
  approveStrmRepair,
  buildFileBatchPreviewItems,
  diagnoseCloudStorageFile,
  executeFileOperation,
  getLibraryOutputContent,
  getPlaybackPreflight,
  getStrmRepair,
  identifyFile,
  listFileOperations,
  listFileRoots,
  listFiles,
  listManagedStrmOutputs,
  previewFileBatch,
  previewFileOperation,
  previewStrm,
  previewStrmRepair,
  reconcileFileBatch,
  reconcileFileOperation,
  retryStrmRepair,
  type FileBatchRecord,
  type FileEntry,
  type FileIdentifyResult,
  type StrmPreviewResult,
  type StrmRepairBatch,
} from '@/api/files'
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

type FilesTab = 'browser' | 'strm' | 'tools'
const VALID_TABS: readonly FilesTab[] = ['browser', 'strm', 'tools']
const PAGE_SIZE = 50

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

export function FilesPage() {
  const { activeTab: tab, setTab } = useTabSearch('browser', VALID_TABS)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const searchParams = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown>) ?? {},
  })
  const page = Math.max(1, Number(searchParams.page) || 1)

  const [selectedRootId, setSelectedRootId] = useState('')
  const [currentPath, setCurrentPath] = useState('')
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list')
  const [selectedPaths, setSelectedPaths] = useState<string[]>([])
  const [renameTarget, setRenameTarget] = useState<FileEntry | null>(null)
  const [renameDest, setRenameDest] = useState('')
  const [diagInput, setDiagInput] = useState('')
  const [diagResult, setDiagResult] = useState<Record<string, unknown> | null>(null)
  const [repairAssetIdsText, setRepairAssetIdsText] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<FileEntry | null>(null)

  const [strmPath, setStrmPath] = useState('/115/Movies/Dune.Part.Two.2024.mkv')
  const [strmBodyPreview, setStrmBodyPreview] = useState<{ title: string; content: string } | null>(null)
  const [strmPreview, setStrmPreview] = useState<StrmPreviewResult | null>(null)
  const [strmQueryText, setStrmQueryText] = useState('')

  // S11: Batch file operations, identify, and STRM batch repair state
  const [batchOp, setBatchOp] = useState<'delete' | 'move' | 'import'>('delete')
  const [batchDestDir, setBatchDestDir] = useState('')
  const [batchTmdbId, setBatchTmdbId] = useState('')
  const [batchMediaType, setBatchMediaType] = useState<'movie' | 'series'>('movie')
  const [activeBatch, setActiveBatch] = useState<FileBatchRecord | null>(null)
  const [identifyResult, setIdentifyResult] = useState<{ name: string; data: FileIdentifyResult } | null>(null)
  const [activeRepair, setActiveRepair] = useState<StrmRepairBatch | null>(null)

  const rootsQuery = useQuery({
    queryKey: queryKeys.files.roots,
    queryFn: listFileRoots,
  })

  const roots = rootsQuery.data ?? []
  const activeRoot = useMemo(
    () => roots.find((r) => r.id === selectedRootId) ?? roots[0],
    [roots, selectedRootId],
  )
  const activeConnId = activeRoot?.id ?? ''
  const effectivePath = currentPath

  const filesQuery = useQuery({
    queryKey: queryKeys.files.list(activeConnId, effectivePath, page),
    queryFn: () => listFiles({ connectionId: activeConnId, path: effectivePath, page, pageSize: PAGE_SIZE }),
    enabled: tab === 'browser' && Boolean(activeRoot),
  })

  const preflightQuery = useQuery({
    queryKey: queryKeys.files.preflight,
    queryFn: getPlaybackPreflight,
    enabled: tab === 'tools',
  })

  const managedStrmQuery = useQuery({
    queryKey: ['files', 'managed-strm', strmQueryText.trim()],
    queryFn: () => listManagedStrmOutputs({ page: 1, pageSize: 25, q: strmQueryText.trim() || undefined }),
    enabled: tab === 'strm',
  })

  const batchPreviewMutation = useMutation({
    mutationFn: () => {
      const built = buildFileBatchPreviewItems({
        connectionId: activeConnId,
        operation: batchOp,
        paths: selectedPaths,
        destinationDir: batchDestDir,
        tmdbId: Number.parseInt(batchTmdbId.trim(), 10) || undefined,
        mediaType: batchMediaType,
      })
      if (built.error) throw new Error(built.error)
      return previewFileBatch({ items: built.items })
    },
    onSuccess: (res) => {
      setActiveBatch(res)
      toast.success('批量操作预检已生成，请核对后批准执行')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '批量操作预检失败')
    },
  })

  const batchApproveMutation = useMutation({
    mutationFn: () => {
      if (!activeBatch) throw new Error('无待批准批次')
      return approveFileBatch(activeBatch.id, activeBatch.digest)
    },
    onSuccess: (res) => {
      setActiveBatch(res)
      setSelectedPaths([])
      void queryClient.invalidateQueries({ queryKey: ['files'] })
      toast.success('批量操作已批准执行')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '批准批量操作失败')
    },
  })

  const batchReconcileMutation = useMutation({
    mutationFn: (id: string) => reconcileFileBatch(id),
    onSuccess: (res) => {
      setActiveBatch(res)
      void queryClient.invalidateQueries({ queryKey: ['files'] })
      toast.success('已核对批量任务状态')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '核对批量任务失败')
    },
  })

  const identifyMutation = useMutation({
    mutationFn: async (entry: FileEntry) => {
      const data = await identifyFile({ name: entry.name })
      return { name: entry.name, data }
    },
    onSuccess: (res) => {
      setIdentifyResult(res)
      toast.success(`已完成「${res.name}」媒体识别`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '文件媒体识别失败')
    },
  })

  const diagnoseFileMutation = useMutation({
    mutationFn: () => {
      const val = diagInput.trim()
      return diagnoseCloudStorageFile(val.startsWith('/') ? { path: val } : { pickCode: val })
    },
    onSuccess: (res) => {
      setDiagResult(res)
      toast.success('单文件 302 链路诊断完成')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '单文件诊断失败')
    },
  })

  const repairPreviewMutation = useMutation({
    mutationFn: () => {
      const ids = repairAssetIdsText
        .split(/[\s,，]+/)
        .map((s) => s.trim())
        .filter(Boolean)
      return previewStrmRepair(ids)
    },
    onSuccess: (res) => {
      setActiveRepair(res)
      toast.success('STRM 批量修复预检已生成')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '生成 STRM 修复预检失败')
    },
  })

  const repairApproveMutation = useMutation({
    mutationFn: () => {
      if (!activeRepair) throw new Error('无待批准修复批次')
      return approveStrmRepair(activeRepair.id, activeRepair.digest)
    },
    onSuccess: (res) => {
      setActiveRepair(res)
      toast.success('已批准 STRM 批量修复')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '批准 STRM 修复失败')
    },
  })

  const repairRetryMutation = useMutation({
    mutationFn: async (id: string) => {
      let digest = activeRepair?.id === id ? activeRepair.digest : ''
      if (!digest) {
        const latest = await getStrmRepair(id)
        digest = latest.digest
      }
      if (!digest) {
        throw new Error('未能获取 STRM 修复批次摘要，请刷新后重试')
      }
      return retryStrmRepair(id, digest)
    },
    onSuccess: (res) => {
      setActiveRepair(res)
      toast.success('已重试失败的 STRM 修复项')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '重试 STRM 修复失败')
    },
  })

  const repairRefreshMutation = useMutation({
    mutationFn: (id: string) => getStrmRepair(id),
    onSuccess: (res) => setActiveRepair(res),
  })

  const renameMutation = useMutation({
    mutationFn: async () => {
      if (!renameTarget || !renameDest.trim()) throw new Error('请填写目标路径')
      const plan = await previewFileOperation({
        connectionId: activeConnId,
        operation: 'move',
        source: renameTarget.path,
        destination: renameDest.trim(),
      })
      return executeFileOperation(plan.id, plan.digest)
    },
    onSuccess: () => {
      setRenameTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['files'] })
      toast.success('重命名 / 移动操作已执行')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (entry: FileEntry) => {
      const plan = await previewFileOperation({
        connectionId: activeConnId,
        operation: 'delete',
        source: entry.path,
      })
      return executeFileOperation(plan.id, plan.digest)
    },
    onSuccess: () => {
      setDeleteTarget(null)
      setSelectedPaths([])
      void queryClient.invalidateQueries({ queryKey: ['files'] })
      toast.success('文件已安全删除（移入回收站或清理）')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '删除文件失败')
    },
  })

  const fileOpsQuery = useQuery({
    queryKey: ['files', 'operations'],
    queryFn: listFileOperations,
    enabled: tab === 'tools',
  })

  const reconcileFileOpMutation = useMutation({
    mutationFn: (id: string) => reconcileFileOperation(id),
    onSuccess: () => {
      toast.success('已完成文件操作对账')
      void queryClient.invalidateQueries({ queryKey: ['files', 'operations'] })
    },
  })

  const readStrmBodyMutation = useMutation({
    mutationFn: async (item: { id: string; title: string; strmPath: string }) => {
      const content = await getLibraryOutputContent(item.id, item.strmPath)
      return { title: item.title, content }
    },
    onSuccess: (res) => {
      setStrmBodyPreview(res)
    },
  })

  const strmPreviewMutation = useMutation({
    mutationFn: () => previewStrm({ path: strmPath.trim() }),
    onSuccess: (res) => setStrmPreview(res),
  })

  const entries = filesQuery.data?.items ?? []
  const total = filesQuery.data?.total ?? 0
  const pathSegments = currentPath.split('/').filter(Boolean)

  const toggleSelect = (p: string) => {
    setSelectedPaths((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]))
  }

  const navigatePath = (nextPath: string) => {
    setCurrentPath(nextPath)
    setSelectedPaths([])
    void navigate({
      to: '/files',
      search: { tab: 'browser', page: 1 } as never,
      replace: true,
    })
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="文件"
        description="浏览 115 / CloudDrive2 / 本地目录，预览原始 STRM 解析地址并诊断 302 播放链路"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void queryClient.invalidateQueries({ queryKey: ['files'] })}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as FilesTab)}>
        <TabsList>
          <TabsTrigger value="browser">
            <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
            目录浏览
          </TabsTrigger>
          <TabsTrigger value="strm">
            <FileText className="mr-1.5 h-3.5 w-3.5" />
            STRM 生成预览
          </TabsTrigger>
          <TabsTrigger value="tools">
            <Wrench className="mr-1.5 h-3.5 w-3.5" />
            STRM 工具与诊断
          </TabsTrigger>
        </TabsList>

        {/* 1. 目录浏览 */}
        <TabsContent value="browser" className="space-y-4">
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {roots.length > 0 && (
                    <Select
                      value={activeConnId}
                      onValueChange={(v) => {
                        setSelectedRootId(v)
                        navigatePath('')
                      }}
                    >
                      <SelectTrigger aria-label="存储根目录" className="h-8 w-52 text-xs">
                        <SelectValue placeholder="选择存储源" />
                      </SelectTrigger>
                      <SelectContent>
                        {roots.map((r) => (
                          <SelectItem key={r.id} value={r.id}>
                            {r.name}（{r.kind === 'clouddrive2' ? 'CloudDrive2' : r.kind === 'open115' ? '115 网盘' : r.kind === 'local' ? '本地目录' : r.kind}）
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <div className="inline-flex rounded-lg border border-border bg-secondary/60 p-0.5">
                    <button
                      type="button"
                      aria-label="列表视图"
                      aria-pressed={viewMode === 'list'}
                      onClick={() => setViewMode('list')}
                      className={`rounded-md p-1.5 cursor-pointer ${viewMode === 'list' ? 'bg-card shadow-xs' : 'text-muted-foreground'}`}
                    >
                      <List className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="网格视图"
                      aria-pressed={viewMode === 'grid'}
                      onClick={() => setViewMode('grid')}
                      className={`rounded-md p-1.5 cursor-pointer ${viewMode === 'grid' ? 'bg-card shadow-xs' : 'text-muted-foreground'}`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {selectedPaths.length > 0 ? `已选 ${selectedPaths.length} 项 · ` : ''}共 {total} 项
                </span>
              </div>

              {/* 面包屑 */}
              <nav aria-label="目录面包屑" className="flex flex-wrap items-center gap-1 text-xs">
                <button
                  type="button"
                  onClick={() => navigatePath('')}
                  className="font-medium text-primary hover:underline cursor-pointer"
                >
                  {activeRoot?.path || '根目录'}
                </button>
                {pathSegments.map((seg, idx) => {
                  const segPath = pathSegments.slice(0, idx + 1).join('/')
                  return (
                    <span key={segPath} className="inline-flex items-center gap-1">
                      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                      <button
                        type="button"
                        onClick={() => navigatePath(segPath)}
                        className="text-foreground hover:text-primary hover:underline cursor-pointer"
                      >
                        {seg}
                      </button>
                    </span>
                  )
                })}
              </nav>
            </CardHeader>

            <CardContent className="space-y-3">
              {rootsQuery.isLoading || filesQuery.isLoading ? (
                <LoadingSkeleton rows={5} cards={0} />
              ) : rootsQuery.isError ? (
                <ErrorState title="存储根目录加载失败" error={rootsQuery.error} />
              ) : roots.length === 0 ? (
                <EmptyState
                  icon={FolderOpen}
                  title="尚未配置可用存储源"
                  description="前往「连接 › 存储」完成 115 授权或 CloudDrive2 配置后，即可浏览目录。"
                  actionLabel="前往存储连接"
                  onAction={() => void navigate({ to: '/connections', search: { tab: 'storage' } as never })}
                />
              ) : filesQuery.isError ? (
                <ErrorState title="目录读取失败" error={filesQuery.error} onRetry={() => void filesQuery.refetch()} />
              ) : entries.length === 0 ? (
                <EmptyState icon={Folder} title="当前目录为空" description="没有可展示的子目录或文件。" />
              ) : viewMode === 'list' ? (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {entries.map((entry) => (
                    <div
                      key={entry.path || entry.id}
                      className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <input
                          type="checkbox"
                          aria-label={`选择 ${entry.name}`}
                          checked={selectedPaths.includes(entry.path)}
                          onChange={() => toggleSelect(entry.path)}
                          className="h-4 w-4 accent-primary"
                        />
                        {entry.isDir ? (
                          <button
                            type="button"
                            onClick={() => navigatePath(entry.path)}
                            className="flex min-w-0 items-center gap-2 text-left text-sm font-medium text-foreground hover:text-primary cursor-pointer"
                          >
                            <Folder className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            <span className="truncate">{entry.name}</span>
                          </button>
                        ) : (
                          <div className="flex min-w-0 items-center gap-2 text-sm text-foreground">
                            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="truncate">{entry.name}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
                        <span>{entry.isDir ? '目录' : formatBytes(entry.size)}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={identifyMutation.isPending}
                          onClick={() => identifyMutation.mutate(entry)}
                        >
                          <ScanSearch className="h-3.5 w-3.5" />
                          识别
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setRenameTarget(entry)
                            setRenameDest(entry.path)
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          移动
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                          onClick={() => setDeleteTarget(entry)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          删除
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {entries.map((entry) => (
                    <div
                      key={entry.path || entry.id}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-secondary/35 p-3 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (entry.isDir) navigatePath(entry.path)
                        }}
                        className="flex flex-col items-start gap-1.5 text-left cursor-pointer"
                      >
                        {entry.isDir ? (
                          <Folder className="h-6 w-6 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <FileText className="h-6 w-6 text-muted-foreground" />
                        )}
                        <span className="line-clamp-2 font-medium text-foreground break-all">{entry.name}</span>
                      </button>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>{entry.isDir ? '目录' : formatBytes(entry.size)}</span>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(entry)}
                          className="text-rose-600 hover:underline cursor-pointer"
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {selectedPaths.length > 0 && (
                <div
                  data-testid="files-batch-toolbar"
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-[var(--accent-soft)] p-3 text-xs"
                >
                  <Badge variant="default">已选 {selectedPaths.length} 项</Badge>
                  <Select value={batchOp} onValueChange={(v) => setBatchOp(v as 'delete' | 'move' | 'import')}>
                    <SelectTrigger aria-label="批量文件操作类型" className="h-8 w-32 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="delete">批量删除</SelectItem>
                      <SelectItem value="move">批量移动</SelectItem>
                      <SelectItem value="import">选中入库</SelectItem>
                    </SelectContent>
                  </Select>
                  {batchOp === 'move' && (
                    <Input
                      aria-label="批量移动目标目录"
                      value={batchDestDir}
                      onChange={(e) => setBatchDestDir(e.target.value)}
                      placeholder="目标目录相对路径"
                      className="h-8 w-48 text-xs"
                    />
                  )}
                  {batchOp === 'import' && (
                    <>
                      <Select value={batchMediaType} onValueChange={(v) => setBatchMediaType(v as 'movie' | 'series')}>
                        <SelectTrigger aria-label="入库媒体类型" className="h-8 w-24 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="movie">电影</SelectItem>
                          <SelectItem value="series">剧集</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        aria-label="入库 TMDB ID"
                        inputMode="numeric"
                        value={batchTmdbId}
                        onChange={(e) => setBatchTmdbId(e.target.value.replace(/\D/g, ''))}
                        placeholder="TMDB ID"
                        className="h-8 w-28 text-xs"
                      />
                    </>
                  )}
                  <AsyncActionButton
                    size="sm"
                    pending={batchPreviewMutation.isPending}
                    onClick={() => batchPreviewMutation.mutate()}
                  >
                    预检批量操作
                  </AsyncActionButton>
                  <Button size="sm" variant="ghost" onClick={() => setSelectedPaths([])}>
                    清空选择
                  </Button>
                </div>
              )}

              {activeBatch && (
                <div
                  data-testid="files-batch-preview"
                  className="space-y-2 rounded-xl border border-border bg-secondary/40 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-foreground">批量操作预检</span>
                      <span className="font-mono text-[11px] text-muted-foreground">{activeBatch.id}</span>
                      <Badge variant="info">
                        {activeBatch.state === 'preview'
                          ? '待确认'
                          : activeBatch.state === 'running'
                            ? '执行中'
                            : activeBatch.state === 'succeeded'
                              ? '已完成'
                              : activeBatch.state === 'partial'
                                ? '部分完成'
                                : activeBatch.state === 'expired'
                                  ? '已过期'
                                  : activeBatch.state === 'needs_reconcile'
                                    ? '待对账'
                                    : activeBatch.state}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {activeBatch.state === 'preview' && (
                        <AsyncActionButton
                          size="sm"
                          pending={batchApproveMutation.isPending}
                          onClick={() => batchApproveMutation.mutate()}
                        >
                          批准执行
                        </AsyncActionButton>
                      )}
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        pending={batchReconcileMutation.isPending}
                        onClick={() => batchReconcileMutation.mutate(activeBatch.id)}
                      >
                        核对状态
                      </AsyncActionButton>
                      <Button size="sm" variant="ghost" onClick={() => setActiveBatch(null)}>
                        关闭
                      </Button>
                    </div>
                  </div>
                  <div className="text-muted-foreground tabular-nums">
                    共 {(activeBatch.items ?? []).length} 项 · 摘要 {activeBatch.digest.slice(0, 12)}…
                  </div>
                </div>
              )}

              {identifyResult && (
                <div
                  data-testid="files-identify-result"
                  className="space-y-1.5 rounded-xl border border-border bg-secondary/35 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">文件识别结果：{identifyResult.name}</span>
                    <Button size="sm" variant="ghost" onClick={() => setIdentifyResult(null)}>
                      关闭
                    </Button>
                  </div>
                  <pre className="max-h-32 overflow-auto rounded bg-card p-2 font-mono text-[11px]">
                    {JSON.stringify(identifyResult.data, null, 2)}
                  </pre>
                </div>
              )}

              {total > PAGE_SIZE && (
                <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">第 {page} 页 · 共 {total} 项</span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page <= 1}
                      onClick={() =>
                        void navigate({ to: '/files', search: { tab: 'browser', page: page - 1 } as never, replace: true })
                      }
                    >
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page * PAGE_SIZE >= total}
                      onClick={() =>
                        void navigate({ to: '/files', search: { tab: 'browser', page: page + 1 } as never, replace: true })
                      }
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

        </TabsContent>

        {/* 2. STRM 目录与生成预览 */}
        <TabsContent value="strm" className="space-y-4">
          <Card data-testid="managed-strm-card">
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>受管 STRM 目录浏览</CardTitle>
                <CardDescription>查看已入库资产生成的受管 STRM 输出文件（只读浏览，不改写原始 STRM 正文格式）</CardDescription>
              </div>
              <Input
                aria-label="筛选受管 STRM"
                value={strmQueryText}
                onChange={(e) => setStrmQueryText(e.target.value)}
                placeholder="按标题或路径筛选"
                className="h-8 w-52 text-xs"
              />
            </CardHeader>
            <CardContent>
              {managedStrmQuery.isLoading ? (
                <LoadingSkeleton rows={3} cards={0} />
              ) : managedStrmQuery.isError ? (
                <ErrorState title="受管 STRM 列表加载失败" error={managedStrmQuery.error} />
              ) : (managedStrmQuery.data ?? []).length === 0 ? (
                <EmptyState icon={FileText} title="暂无受管 STRM 输出" description="完成媒体入库后，受管 STRM 文件将展示在此处。" />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(managedStrmQuery.data ?? []).map((item) => (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-medium text-foreground">{item.title}</div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">
                          {item.strmPath || '—'}
                        </div>
                      </div>
                      {item.strmPath && (
                        <div className="flex items-center gap-1.5">
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={readStrmBodyMutation.isPending && readStrmBodyMutation.variables?.id === item.id}
                            onClick={() => readStrmBodyMutation.mutate(item)}
                          >
                            查看正文
                          </AsyncActionButton>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setStrmPath(item.strmPath)
                              strmPreviewMutation.mutate()
                            }}
                          >
                            预览 STRM
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {strmBodyPreview && (
                <div className="mt-3 space-y-1.5 rounded-xl border border-border bg-secondary/30 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">STRM 正文：{strmBodyPreview.title}</span>
                    <Button size="sm" variant="ghost" onClick={() => setStrmBodyPreview(null)}>
                      关闭
                    </Button>
                  </div>
                  <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-[11px] text-foreground">
                    {strmBodyPreview.content}
                  </pre>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>原始 STRM 地址预览</CardTitle>
              <CardDescription>
                STRM 文件严格保留稳定解析入口地址，播放时按播放器实际 UA 获取官方临时链接并 302 跳转至 CDN（不做中转或转码）。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {strmPreviewMutation.error && <ErrorState title="STRM 预览失败" error={strmPreviewMutation.error} />}
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (strmPath.trim()) strmPreviewMutation.mutate()
                }}
              >
                <Input
                  aria-label="云端文件路径"
                  value={strmPath}
                  onChange={(e) => setStrmPath(e.target.value)}
                  placeholder="输入云端媒体路径，如 /115/Movies/Dune.mkv"
                />
                <AsyncActionButton
                  type="submit"
                  size="sm"
                  className="shrink-0"
                  pending={strmPreviewMutation.isPending}
                  pendingLabel="生成预览..."
                  disabled={!strmPath.trim()}
                >
                  预览 STRM 内容
                </AsyncActionButton>
              </form>

              {strmPreview && (
                <div className="space-y-2 rounded-xl border border-border bg-secondary/45 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">生成结果</span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        onClick={() => {
                          const text = strmPreview.content || strmPreview.url || ''
                          void navigator.clipboard?.writeText(text)
                          toast.success('已复制 STRM 链接内容')
                        }}
                      >
                        复制完整链接
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        onClick={() => {
                          const text = strmPreview.content || strmPreview.url || ''
                          const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
                          const href = URL.createObjectURL(blob)
                          const a = document.createElement('a')
                          a.href = href
                          const base = (strmPath.split('/').pop() || 'preview').replace(/\.[^.]+$/, '')
                          a.download = `${base}.strm`
                          a.click()
                          URL.revokeObjectURL(href)
                        }}
                      >
                        下载 .strm
                      </Button>
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-card p-3 font-mono text-[11px] break-all">
                    {strmPreview.content || strmPreview.url}
                  </div>
                  {strmPreview.warning && (
                    <div className="text-amber-700 dark:text-amber-300">{strmPreview.warning}</div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

        </TabsContent>

        {/* 3. STRM 工具与 302 诊断 */}
        <TabsContent value="tools" className="space-y-4">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>302 播放链路预检</CardTitle>
                <CardDescription className="mt-1">检查云端存储授权、解析超时配置与真实播放器校验状态</CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void navigate({ to: '/settings', search: { tab: 'general' } as never })}
              >
                前往通用与访问设置
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </CardHeader>
            <CardContent>
              {preflightQuery.isLoading ? (
                <LoadingSkeleton rows={3} cards={0} />
              ) : preflightQuery.isError ? (
                <ErrorState title="预检读取失败" error={preflightQuery.error} />
              ) : preflightQuery.data ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl bg-secondary/60 p-3.5 text-xs">
                    <div className="text-muted-foreground">云端存储就绪</div>
                    <div className="mt-1 flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      {preflightQuery.data.cloudConfigured ? '已配置' : '未配置'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-secondary/60 p-3.5 text-xs">
                    <div className="text-muted-foreground">当前存储来源</div>
                    <div className="mt-1 font-semibold">
                      {preflightQuery.data.cloudSource === 'open115'
                        ? '115 官方网盘'
                        : preflightQuery.data.cloudSource === 'clouddrive2'
                          ? 'CloudDrive2'
                          : preflightQuery.data.cloudSource || '未指定'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-secondary/60 p-3.5 text-xs">
                    <div className="text-muted-foreground">302 解析超时</div>
                    <div className="mt-1 font-mono font-semibold tabular-nums">
                      {preflightQuery.data.playbackResolveTimeoutMs} ms
                    </div>
                  </div>
                  <div className="rounded-xl bg-secondary/60 p-3.5 text-xs">
                    <div className="text-muted-foreground">真实播放器验证</div>
                    <div className="mt-1 font-semibold">
                      {preflightQuery.data.realPlayerVerified ? '已通过' : '待验证'}
                    </div>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card data-testid="file-operations-card">
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>文件操作记录与对账</CardTitle>
                <CardDescription>查看近期文件移动/删除/导入操作记录，并对不确定状态执行对账核验。</CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => void fileOpsQuery.refetch()}>
                <RefreshCw className="h-3.5 w-3.5" />
                刷新记录
              </Button>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {fileOpsQuery.isLoading ? (
                <LoadingSkeleton rows={2} cards={0} />
              ) : (fileOpsQuery.data?.length ?? 0) === 0 ? (
                <div className="rounded-xl border border-border bg-secondary/35 p-3 text-muted-foreground">
                  暂无文件操作记录。
                </div>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(fileOpsQuery.data ?? []).slice(0, 15).map((op) => (
                    <div key={op.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-foreground">{op.operation || op.id}</span>
                          <Badge variant="secondary">{op.state || 'unknown'}</Badge>
                        </div>
                        {(op.source || op.message) && (
                          <div className="truncate text-[11px] text-muted-foreground">{op.source || op.message}</div>
                        )}
                      </div>
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        pending={reconcileFileOpMutation.isPending && reconcileFileOpMutation.variables === op.id}
                        onClick={() => reconcileFileOpMutation.mutate(op.id)}
                      >
                        对账
                      </AsyncActionButton>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card data-testid="strm-diagnose-card">
            <CardHeader>
              <CardTitle>单文件 302 链路诊断</CardTitle>
              <CardDescription>输入云盘文件路径（如 /115/Media/movie.mkv）或 115 pickCode，验证 302 直链解析状态。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (diagInput.trim()) diagnoseFileMutation.mutate()
                }}
              >
                <Input
                  aria-label="诊断文件路径或 pickCode"
                  value={diagInput}
                  onChange={(e) => setDiagInput(e.target.value)}
                  placeholder="/115/Media/movie.mkv 或 pickCode"
                />
                <AsyncActionButton
                  type="submit"
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  pending={diagnoseFileMutation.isPending}
                  disabled={!diagInput.trim()}
                >
                  诊断此文件
                </AsyncActionButton>
              </form>
              {diagResult && (
                <pre className="max-h-48 overflow-auto rounded-lg border border-border bg-secondary/40 p-3 font-mono text-[11px] text-foreground">
                  {JSON.stringify(diagResult, null, 2)}
                </pre>
              )}
            </CardContent>
          </Card>

          <Card data-testid="strm-repair-card">
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>STRM 批量修复</CardTitle>
                <CardDescription>
                  仅校验并修复缺失或异常的受管 STRM 文件，严格保留稳定解析入口与 302 直链语义（绝不引入中转、HLS 或转码）。
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="指定修复资产 ID"
                  value={repairAssetIdsText}
                  onChange={(e) => setRepairAssetIdsText(e.target.value)}
                  placeholder="可选：指定资产 ID（逗号分隔，留空扫描全部）"
                  className="h-8 w-64 text-xs"
                />
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  pending={repairPreviewMutation.isPending}
                  onClick={() => repairPreviewMutation.mutate()}
                >
                  <Wrench className="h-3.5 w-3.5" />
                  扫描并预检 STRM 修复
                </AsyncActionButton>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {!activeRepair ? (
                <div className="rounded-xl border border-border bg-secondary/35 p-4 text-muted-foreground">
                  点击右上角「扫描并预检 STRM 修复」检查待修复的受管 STRM 条目。
                </div>
              ) : (
                <div className="space-y-2.5 rounded-xl border border-border p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-medium">{activeRepair.id}</span>
                      <Badge variant="info">
                        {activeRepair.state === 'preview'
                          ? '待确认'
                          : activeRepair.state === 'pending'
                            ? '排队中'
                            : activeRepair.state === 'running'
                              ? '执行中'
                              : activeRepair.state === 'succeeded'
                                ? '已完成'
                                : activeRepair.state === 'failed'
                                  ? '执行失败'
                                  : activeRepair.state === 'partial'
                                    ? '部分完成'
                                    : activeRepair.state === 'needs_reconcile'
                                      ? '待对账'
                                      : activeRepair.state}
                      </Badge>
                      <span className="text-muted-foreground tabular-nums">
                        共 {(activeRepair.items ?? []).length} 项
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {activeRepair.state === 'preview' && (
                        <AsyncActionButton
                          size="sm"
                          pending={repairApproveMutation.isPending}
                          onClick={() => repairApproveMutation.mutate()}
                        >
                          批准修复
                        </AsyncActionButton>
                      )}
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        pending={repairRetryMutation.isPending}
                        onClick={() => repairRetryMutation.mutate(activeRepair.id)}
                      >
                        重试失败项
                      </AsyncActionButton>
                      <AsyncActionButton
                        size="sm"
                        variant="ghost"
                        pending={repairRefreshMutation.isPending}
                        onClick={() => repairRefreshMutation.mutate(activeRepair.id)}
                      >
                        刷新状态
                      </AsyncActionButton>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 重命名 / 移动弹窗 */}
      <Dialog open={Boolean(renameTarget)} onOpenChange={(o) => !o && setRenameTarget(null)}>
        <DialogContent className="max-w-[520px]">
          <DialogHeader>
            <DialogTitle>重命名 / 移动文件</DialogTitle>
            <DialogDescription>原路径：{renameTarget?.path}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {renameMutation.error && <ErrorState title="移动操作失败" error={renameMutation.error} />}
            <div className="space-y-1.5">
              <label htmlFor="file-move-dest" className="text-xs font-medium text-muted-foreground">
                目标路径
              </label>
              <Input id="file-move-dest" value={renameDest} onChange={(e) => setRenameDest(e.target.value)} />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setRenameTarget(null)}>
              取消
            </Button>
            <AsyncActionButton
              size="sm"
              pending={renameMutation.isPending}
              pendingLabel="执行中..."
              disabled={!renameDest.trim()}
              onClick={() => renameMutation.mutate()}
            >
              确认移动
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除文件确认弹窗 */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="确认删除文件？"
        description={`将删除「${deleteTarget?.name ?? ''}」（${deleteTarget?.path ?? ''}），请确认后再执行。`}
        confirmLabel="确认删除"
        destructive
        pending={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget)
        }}
      />
    </div>
  )
}
