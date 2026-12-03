import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Activity,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  ExternalLink,
  FileText,
  HardDrive,
  RefreshCw,
  Settings,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import {
  acknowledgeOpsAlert,
  clearCacheKind,
  clearLogs,
  controlTask,
  createOpsBackup,
  deleteCacheItem,
  describeRestoreState,
  getCacheItemDetail,
  getJobDetail,
  getLogsSummary,
  getOpsOverview,
  getOpsTrends,
  getSystemHealthStatus,
  listCache,
  listJobs,
  listOpsRestores,
  mapLogEntry,
  queryLogs,
  setLogLevel,
} from '@/api/ops'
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

type OpsTab = 'jobs' | 'health' | 'trends' | 'maintenance' | 'logs' | 'cache'
type MaintenanceSub = 'backups' | 'restore' | 'alerts'

const OPS_TABS: readonly OpsTab[] = ['jobs', 'health', 'trends', 'maintenance', 'logs', 'cache']

function formatBytes(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${v.toFixed(i >= 2 ? 2 : 0)} ${units[i]}`
}

export function OpsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { activeTab: tab, setTab } = useTabSearch('jobs', OPS_TABS)

  // S1-24: 备份与恢复子分区持久化到 URL (?sub=backups|restore|alerts)
  const searchObj = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown>) ?? {},
  })
  const rawSub = typeof searchObj.sub === 'string' ? searchObj.sub : 'backups'
  const maintenanceSub: MaintenanceSub =
    rawSub === 'restore' || rawSub === 'alerts' ? rawSub : 'backups'

  const setMaintenanceSub = (next: MaintenanceSub) => {
    void navigate({
      to: '/ops',
      search: { tab: 'maintenance', sub: next } as never,
      replace: true,
    })
  }

  // Jobs state (S1-26)
  const [jobStateFilter, setJobStateFilter] = useState('all')
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)

  // Trends state
  const [trendHours, setTrendHours] = useState('24')

  // Logs state (A3 / S1-25)
  const [logLevelFilter, setLogLevelFilter] = useState('all')
  const [logKeyword, setLogKeyword] = useState('')
  const [logSettingsOpen, setLogSettingsOpen] = useState(false)
  const [targetLogLevel, setTargetLogLevel] = useState('info')
  const [clearLogsConfirm, setClearLogsConfirm] = useState(false)

  // Cache state (S1-26)
  const [cacheKind, setCacheKind] = useState('tmdb')
  const [cacheQ, setCacheQ] = useState('')
  const [selectedCacheId, setSelectedCacheId] = useState<string | null>(null)
  const [clearCacheConfirm, setClearCacheConfirm] = useState(false)

  // Queries
  const jobsQuery = useQuery({
    queryKey: queryKeys.ops.jobs({ state: jobStateFilter }),
    queryFn: () => listJobs({ state: jobStateFilter === 'all' ? undefined : jobStateFilter, pageSize: 25 }),
    enabled: tab === 'jobs',
  })

  const jobDetailQuery = useQuery({
    queryKey: queryKeys.ops.jobDetail(selectedJobId ?? ''),
    queryFn: () => getJobDetail(selectedJobId!),
    enabled: Boolean(selectedJobId),
  })

  const healthQuery = useQuery({
    queryKey: queryKeys.system.status,
    queryFn: getSystemHealthStatus,
    enabled: tab === 'health',
  })

  const trendsQuery = useQuery({
    queryKey: queryKeys.ops.trends(Number(trendHours) || 24),
    queryFn: () => getOpsTrends(Number(trendHours) || 24),
    enabled: tab === 'trends',
  })

  const overviewQuery = useQuery({
    queryKey: queryKeys.ops.overview,
    queryFn: getOpsOverview,
    enabled: tab === 'maintenance',
  })

  const restoresQuery = useQuery({
    queryKey: queryKeys.ops.restores,
    queryFn: listOpsRestores,
    enabled: tab === 'maintenance',
  })

  const logsQuery = useQuery({
    queryKey: queryKeys.ops.logs({ level: logLevelFilter, keyword: logKeyword.trim() }),
    queryFn: () =>
      queryLogs({
        level: logLevelFilter === 'all' ? undefined : logLevelFilter,
        keyword: logKeyword.trim() || undefined,
      }),
    enabled: tab === 'logs',
  })

  const logsSummaryQuery = useQuery({
    queryKey: queryKeys.ops.logsSummary,
    queryFn: getLogsSummary,
    enabled: tab === 'logs',
  })

  const cacheQuery = useQuery({
    queryKey: queryKeys.ops.cache(cacheKind, 1, cacheQ.trim()),
    queryFn: () => listCache(cacheKind, { page: 1, pageSize: 25, q: cacheQ.trim() || undefined }),
    enabled: tab === 'cache',
  })

  const cacheDetailQuery = useQuery({
    queryKey: queryKeys.ops.cacheDetail(cacheKind, selectedCacheId ?? ''),
    queryFn: () => getCacheItemDetail(cacheKind, selectedCacheId!),
    enabled: Boolean(selectedCacheId),
  })

  // Mutations
  const backupMutation = useMutation({
    mutationFn: () => createOpsBackup(),
    onSuccess: () => {
      toast.success('已发起数据库备份任务')
      void queryClient.invalidateQueries({ queryKey: queryKeys.ops.overview })
    },
  })

  const ackAlertMutation = useMutation({
    mutationFn: (code: string) => acknowledgeOpsAlert(code),
    onSuccess: () => {
      toast.success('告警已确认')
      void queryClient.invalidateQueries({ queryKey: queryKeys.ops.overview })
    },
  })

  const setLogLevelMutation = useMutation({
    mutationFn: () => setLogLevel(targetLogLevel),
    onSuccess: () => {
      toast.success(`日志级别已更新为 ${targetLogLevel.toUpperCase()}`)
      setLogSettingsOpen(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.ops.logsSummary })
    },
  })

  const clearLogsMutation = useMutation({
    mutationFn: clearLogs,
    onSuccess: () => {
      toast.success('运行日志已清理')
      setClearLogsConfirm(false)
      void queryClient.invalidateQueries({ queryKey: ['ops', 'logs'] })
    },
  })

  const clearCacheMutation = useMutation({
    mutationFn: () => clearCacheKind(cacheKind),
    onSuccess: () => {
      toast.success(`已清理 ${cacheKind} 缓存`)
      setClearCacheConfirm(false)
      void queryClient.invalidateQueries({ queryKey: ['ops', 'cache'] })
    },
  })

  const deleteCacheItemMutation = useMutation({
    mutationFn: ({ kind, id }: { kind: string; id: string }) => deleteCacheItem(kind, id),
    onSuccess: () => {
      toast.success('已删除该条缓存')
      void queryClient.invalidateQueries({ queryKey: ['ops', 'cache'] })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '删除缓存失败')
    },
  })

  const retryJobMutation = useMutation({
    mutationFn: (id: string) => controlTask('job', id, 'retry'),
    onSuccess: () => {
      toast.success('已重新排队该后台任务')
      void queryClient.invalidateQueries({ queryKey: ['ops', 'jobs'] })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '重试任务失败')
    },
  })

  const jobsItems = jobsQuery.data?.items ?? []
  const backups = overviewQuery.data?.backups ?? []
  const alerts = overviewQuery.data?.alerts ?? []
  const restores = restoresQuery.data ?? []
  const logEntries = (logsQuery.data?.items ?? []).map((item) => mapLogEntry(item))
  const cacheItems = cacheQuery.data?.items ?? []
  const trendPoints = trendsQuery.data ?? []

  return (
    <div className="space-y-5">
      <PageHeader
        title="运维"
        description="后台任务队列、系统运行检查、趋势监控、备份恢复、管理员日志与缓存管理"
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as OpsTab)}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="jobs">任务列表</TabsTrigger>
          <TabsTrigger value="health">运行检查</TabsTrigger>
          <TabsTrigger value="trends">运行趋势</TabsTrigger>
          <TabsTrigger value="maintenance">备份与恢复</TabsTrigger>
          <TabsTrigger value="logs">日志</TabsTrigger>
          <TabsTrigger value="cache">缓存</TabsTrigger>
        </TabsList>

        {/* 1. 任务列表（S1-26） */}
        <TabsContent value="jobs" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Select value={jobStateFilter} onValueChange={setJobStateFilter}>
              <SelectTrigger aria-label="任务状态筛选" className="h-8 w-36 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部状态</SelectItem>
                <SelectItem value="queued">排队中</SelectItem>
                <SelectItem value="running">执行中</SelectItem>
                <SelectItem value="succeeded">已完成</SelectItem>
                <SelectItem value="failed">执行失败</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" onClick={() => void jobsQuery.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
              刷新队列
            </Button>
          </div>

          {jobsQuery.isLoading ? (
            <LoadingSkeleton rows={4} cards={0} />
          ) : jobsQuery.isError ? (
            <ErrorState title="任务列表加载失败" error={jobsQuery.error} onRetry={() => void jobsQuery.refetch()} />
          ) : jobsItems.length === 0 ? (
            <EmptyState icon={Activity} title="当前无后台任务" description="系统后台队列空闲。" />
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {jobsItems.map((job) => (
                <div key={job.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-medium text-foreground">{job.kind}</span>
                      <Badge
                        variant={
                          job.state === 'failed'
                            ? 'destructive'
                            : job.state === 'succeeded'
                              ? 'success'
                              : 'secondary'
                        }
                      >
                        {job.state || 'queued'}
                      </Badge>
                    </div>
                    {job.lastError && (
                      <div className="truncate text-[11px] text-rose-600 dark:text-rose-400">
                        {job.lastError}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {job.state === 'failed' && (
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        pending={retryJobMutation.isPending && retryJobMutation.variables === job.id}
                        onClick={() => retryJobMutation.mutate(job.id)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        重试
                      </AsyncActionButton>
                    )}
                    <Button size="sm" variant="outline" onClick={() => setSelectedJobId(job.id)}>
                      排错详情
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* 2. 运行检查 */}
        <TabsContent value="health" className="space-y-4">
          {healthQuery.isLoading ? (
            <LoadingSkeleton rows={3} cards={2} />
          ) : healthQuery.isError ? (
            <ErrorState title="运行检查加载失败" error={healthQuery.error} onRetry={() => void healthQuery.refetch()} />
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {(healthQuery.data?.dependencies ?? []).length > 0 ? (
                (healthQuery.data?.dependencies ?? []).map((dep) => {
                  const ok = dep.state === 'ok' || dep.state === 'healthy' || dep.state === 'ready'
                  const warn = dep.state === 'degraded' || dep.state === 'warning'
                  return (
                    <Card key={dep.id}>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-sm">
                          {dep.id === 'postgres' ? (
                            <Database className="h-4 w-4 text-primary" />
                          ) : dep.id === 'redis' ? (
                            <HardDrive className="h-4 w-4 text-primary" />
                          ) : (
                            <ShieldCheck className="h-4 w-4 text-primary" />
                          )}
                          {dep.name || dep.id}
                        </CardTitle>
                        <CardDescription>{dep.message || '核心依赖健康状态'}</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <Badge variant={ok ? 'success' : warn ? 'warning' : 'destructive'}>
                          {ok ? '正常' : warn ? '降级' : dep.state || '异常'}
                        </Badge>
                      </CardContent>
                    </Card>
                  )
                })
              ) : (
                <>
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <Database className="h-4 w-4 text-primary" />
                        PostgreSQL 持久化
                      </CardTitle>
                      <CardDescription>业务与元数据主库连接状态</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <Badge variant={healthQuery.data?.databaseConfigured ? 'success' : 'destructive'}>
                        {healthQuery.data?.databaseConfigured ? '已配置' : '未配置'}
                      </Badge>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <HardDrive className="h-4 w-4 text-primary" />
                        媒体存储目录
                      </CardTitle>
                      <CardDescription>STRM 与本地存储配置状态</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <Badge variant={healthQuery.data?.storageConfigured ? 'success' : 'warning'}>
                        {healthQuery.data?.storageConfigured ? '已配置' : '待配置'}
                      </Badge>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <ShieldCheck className="h-4 w-4 text-primary" />
                        服务运行阶段
                      </CardTitle>
                      <CardDescription>版本 {healthQuery.data?.version || '—'}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <Badge variant={healthQuery.data?.phase ? 'success' : 'secondary'}>
                        {healthQuery.data?.phase || '未知'}
                      </Badge>
                    </CardContent>
                  </Card>
                </>
              )}
            </div>
          )}
        </TabsContent>

        {/* 3. 运行趋势 */}
        <TabsContent value="trends" className="space-y-4">
          <div className="flex items-center justify-between">
            <Select value={trendHours} onValueChange={setTrendHours}>
              <SelectTrigger aria-label="趋势时间窗口" className="h-8 w-36 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="6">近 6 小时</SelectItem>
                <SelectItem value="24">近 24 小时</SelectItem>
                <SelectItem value="72">近 72 小时</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {trendsQuery.isLoading ? (
            <LoadingSkeleton rows={4} cards={0} />
          ) : trendsQuery.isError ? (
            <ErrorState title="运行趋势加载失败" error={trendsQuery.error} />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>系统运行采样趋势</CardTitle>
                <CardDescription>近 {trendHours} 小时宿主机资源与请求延迟采样汇总</CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                采样点总数：{trendPoints.length} 个
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* 4. 备份与恢复（S1-24: 子分区同步 URL，网页恢复为主，CLI 折叠进高级区） */}
        <TabsContent value="maintenance" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="备份与恢复子分区">
            {(
              [
                ['backups', '备份管理'],
                ['restore', '恢复与回滚'],
                ['alerts', `运维告警（${alerts.filter((a) => !a.acknowledged_at).length}）`],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={maintenanceSub === key ? 'default' : 'outline'}
                onClick={() => setMaintenanceSub(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          {maintenanceSub === 'backups' && (
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>数据库快照备份</CardTitle>
                  <CardDescription>备份所有加密业务数据（不含磁盘媒体/STRM 正文与主密钥）</CardDescription>
                </div>
                <AsyncActionButton
                  size="sm"
                  pending={backupMutation.isPending}
                  onClick={() => backupMutation.mutate()}
                >
                  <Archive className="h-3.5 w-3.5" />
                  立即创建备份
                </AsyncActionButton>
              </CardHeader>
              <CardContent>
                {overviewQuery.isLoading ? (
                  <LoadingSkeleton rows={3} cards={0} />
                ) : overviewQuery.isError ? (
                  <ErrorState title="备份列表加载失败" error={overviewQuery.error} />
                ) : backups.length === 0 ? (
                  <EmptyState icon={Archive} title="尚无数据库备份" description="建议在重大配置变更前创建一份验证备份。" />
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border">
                    {backups.map((b) => (
                      <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                        <div className="space-y-0.5">
                          <div className="font-mono font-medium text-foreground">{b.id}</div>
                          <div className="text-muted-foreground tabular-nums">
                            {formatBytes(b.bytes)} · {b.createdAt}
                          </div>
                        </div>
                        <Badge variant={b.completedAt ? 'success' : 'warning'}>
                          {b.completedAt ? '已校验归档' : '生成中'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {maintenanceSub === 'restore' && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>网页备份恢复状态</CardTitle>
                  <CardDescription>
                    按安全恢复流程执行：恢复前自动创建预快照、以当前独立主密钥校验密文、原子导入并在失败时自动补偿回滚；不改动磁盘媒体/STRM 文件。
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {restoresQuery.isLoading ? (
                    <LoadingSkeleton rows={3} cards={0} />
                  ) : restoresQuery.isError ? (
                    <ErrorState title="恢复记录加载失败" error={restoresQuery.error} />
                  ) : restores.length === 0 ? (
                    <div className="rounded-xl border border-border bg-secondary/40 px-4 py-4 text-xs text-muted-foreground">
                      当前无进行中或历史网页恢复记录。全部业务表处于正常读写状态。
                    </div>
                  ) : (
                    <div className="divide-y divide-border rounded-xl border border-border">
                      {restores.map((r) => {
                        const st = describeRestoreState(r.state)
                        return (
                          <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-medium">{r.id}</span>
                                <Badge variant={st.variant}>{st.label}</Badge>
                              </div>
                              <div className="text-muted-foreground">
                                目标备份：{r.backupId || '—'}
                                {r.snapshotId ? ` · 恢复前快照：${r.snapshotId}` : ''}
                              </div>
                              {r.message && <div className="text-foreground">{r.message}</div>}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {/* S1-24: 命令行维护折叠进高级区，避免与网页恢复同屏混淆 */}
                  <details className="rounded-xl border border-border bg-secondary/30 p-3 text-xs">
                    <summary className="cursor-pointer font-medium text-muted-foreground">
                      高级：离线命令行维护指引
                    </summary>
                    <p className="mt-2 leading-relaxed text-muted-foreground">
                      仅在 Web 管理界面无法访问时，在宿主机通过官方镜像执行受控命令行恢复；请务必先保留恢复前数据库快照与独立主密钥。
                    </p>
                  </details>
                </CardContent>
              </Card>
            </div>
          )}

          {maintenanceSub === 'alerts' && (
            <Card>
              <CardHeader>
                <CardTitle>系统运维告警</CardTitle>
                <CardDescription>异常探针、磁盘空间与备份校验告警收件箱</CardDescription>
              </CardHeader>
              <CardContent>
                {alerts.length === 0 ? (
                  <EmptyState icon={CheckCircle2} title="暂无未处理告警" description="系统当前运行平稳。" />
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border">
                    {alerts.map((a) => (
                      <div key={a.code} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 text-amber-500" />
                          <span className="font-medium text-foreground">{a.code}</span>
                          {a.acknowledged_at && <Badge variant="secondary">已确认</Badge>}
                        </div>
                        {!a.acknowledged_at && (
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={ackAlertMutation.isPending && ackAlertMutation.variables === a.code}
                            onClick={() => ackAlertMutation.mutate(a.code)}
                          >
                            确认已知悉
                          </AsyncActionButton>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* 5. 日志（2026-10-12 管理员日志显示原值；A3/S1-25 日志设置不再出现播放统计保留天数输入） */}
        <TabsContent value="logs" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Select value={logLevelFilter} onValueChange={setLogLevelFilter}>
                <SelectTrigger aria-label="日志级别筛选" className="h-8 w-32 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部级别</SelectItem>
                  <SelectItem value="debug">DEBUG</SelectItem>
                  <SelectItem value="info">INFO</SelectItem>
                  <SelectItem value="warn">WARN</SelectItem>
                  <SelectItem value="error">ERROR</SelectItem>
                </SelectContent>
              </Select>
              <Input
                aria-label="筛选日志关键词"
                value={logKeyword}
                onChange={(e) => setLogKeyword(e.target.value)}
                placeholder="按关键词或 URL 筛选（显示原值）"
                className="h-8 w-64 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setLogSettingsOpen(true)}>
                <Settings className="h-3.5 w-3.5" />
                日志设置
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-rose-600 dark:text-rose-400"
                onClick={() => setClearLogsConfirm(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空日志
              </Button>
            </div>
          </div>

          {logsQuery.isLoading ? (
            <LoadingSkeleton rows={5} cards={0} />
          ) : logsQuery.isError ? (
            <ErrorState title="日志加载失败" error={logsQuery.error} />
          ) : logEntries.length === 0 ? (
            <EmptyState icon={FileText} title="暂无匹配日志" description="当前筛选条件下没有日志记录。" />
          ) : (
            <div
              data-testid="ops-logs-list"
              className="max-h-[540px] divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card font-mono text-[11px]"
            >
              {logEntries.map((entry, idx) => (
                <div
                  key={`${entry.time || idx}-${idx}`}
                  data-testid="ops-log-row"
                  className="space-y-1 px-3.5 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    <span className="shrink-0 tabular-nums text-foreground/80">{entry.displayTime}</span>
                    <Badge
                      variant={
                        entry.level === 'ERROR'
                          ? 'destructive'
                          : entry.level === 'WARN'
                            ? 'warning'
                            : 'outline'
                      }
                    >
                      {entry.level}
                    </Badge>
                    <span className="shrink-0">[{entry.module}]</span>
                    {entry.isHttp && entry.method && (
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {entry.method}
                      </Badge>
                    )}
                    {entry.isHttp && entry.status !== undefined && (
                      <Badge
                        variant={
                          entry.status >= 500
                            ? 'destructive'
                            : entry.status >= 400
                              ? 'warning'
                              : 'success'
                        }
                        className="font-mono text-[10px] tabular-nums"
                      >
                        {entry.status}
                      </Badge>
                    )}
                    {entry.isHttp && entry.durationMs !== undefined && (
                      <span className="tabular-nums text-muted-foreground">{entry.durationMs}ms</span>
                    )}
                  </div>
                  <div className="break-all text-foreground">
                    {entry.isHttp ? (
                      <span className="line-clamp-2">
                        {entry.url || entry.summary}
                        {entry.location ? ` → ${entry.location}` : ''}
                      </span>
                    ) : (
                      <span className="line-clamp-2">{entry.summary}</span>
                    )}
                  </div>
                  {entry.hasExtra && (
                    <details className="text-[11px] text-muted-foreground">
                      <summary className="cursor-pointer hover:text-foreground">展开原始字段</summary>
                      <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-secondary/50 p-2 text-[10px] text-foreground">
                        {entry.rawJson}
                      </pre>
                    </details>
                  )}
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* 6. 缓存（S1-26: 缓存详情报错重试重调 detail refetch，不误调外层列表） */}
        <TabsContent value="cache" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Select value={cacheKind} onValueChange={setCacheKind}>
                <SelectTrigger aria-label="缓存类型" className="h-8 w-36 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tmdb">TMDB 缓存</SelectItem>
                  <SelectItem value="search">搜索缓存</SelectItem>
                </SelectContent>
              </Select>
              <Input
                aria-label="筛选缓存"
                value={cacheQ}
                onChange={(e) => setCacheQ(e.target.value)}
                placeholder="搜索缓存键或标题"
                className="h-8 w-52 text-xs"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              className="text-rose-600 dark:text-rose-400"
              onClick={() => setClearCacheConfirm(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空当前缓存
            </Button>
          </div>

          {cacheQuery.isLoading ? (
            <LoadingSkeleton rows={4} cards={0} />
          ) : cacheQuery.isError ? (
            <ErrorState title="缓存列表加载失败" error={cacheQuery.error} onRetry={() => void cacheQuery.refetch()} />
          ) : cacheItems.length === 0 ? (
            <EmptyState icon={Database} title="当前缓存为空" description="检索或刮削产生的数据将缓存于此。" />
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {cacheItems.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <span className="truncate font-mono text-foreground">{item.query || item.id}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => setSelectedCacheId(item.id)}>
                      查看详情
                    </Button>
                    <AsyncActionButton
                      size="sm"
                      variant="ghost"
                      className="text-rose-600 dark:text-rose-400"
                      aria-label={`删除缓存 ${item.query || item.id}`}
                      pending={
                        deleteCacheItemMutation.isPending && deleteCacheItemMutation.variables?.id === item.id
                      }
                      onClick={() => deleteCacheItemMutation.mutate({ kind: cacheKind, id: item.id })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </AsyncActionButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* S1-26: 任务排错详情弹窗 */}
      <Dialog open={Boolean(selectedJobId)} onOpenChange={(o) => !o && setSelectedJobId(null)}>
        <DialogContent className="max-w-[560px]">
          <DialogHeader>
            <DialogTitle>任务排错详情</DialogTitle>
            <DialogDescription>展示完整任务 ID、原始错误原因与任务负载上下文。</DialogDescription>
          </DialogHeader>
          <DialogBody className="max-h-[60vh] space-y-3 overflow-y-auto text-xs">
            {jobDetailQuery.isLoading ? (
              <LoadingSkeleton rows={3} cards={0} />
            ) : jobDetailQuery.isError ? (
              <ErrorState
                title="读取任务详情失败"
                error={jobDetailQuery.error}
                onRetry={() => void jobDetailQuery.refetch()}
              />
            ) : jobDetailQuery.data ? (
              <>
                <div className="space-y-1 rounded-xl border border-border bg-secondary/40 p-3">
                  <div>任务 ID：<span className="font-mono">{jobDetailQuery.data.id}</span></div>
                  <div>类型：<span className="font-mono">{jobDetailQuery.data.kind}</span></div>
                  <div>尝试次数：{jobDetailQuery.data.attempts} / {jobDetailQuery.data.maxAttempts}</div>
                </div>
                {jobDetailQuery.data.lastError && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3 font-mono text-[11px] text-rose-700 dark:text-rose-300 break-all">
                    {jobDetailQuery.data.lastError}
                  </div>
                )}
                <pre className="overflow-x-auto rounded-xl border border-border bg-secondary/30 p-3 font-mono text-[11px]">
                  {JSON.stringify(jobDetailQuery.data.payload ?? {}, null, 2)}
                </pre>
              </>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button size="sm" onClick={() => setSelectedJobId(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* A3 / S1-25: 日志设置弹窗（绝不出现「播放统计保留天数」输入，仅保留跳转播放服务链接） */}
      <Dialog open={logSettingsOpen} onOpenChange={setLogSettingsOpen}>
        <DialogContent className="max-w-[460px]">
          <DialogHeader>
            <DialogTitle>日志设置</DialogTitle>
            <DialogDescription>调整运行日志输出级别。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4 text-xs">
            <div className="space-y-1">
              <label htmlFor="ops-log-level-select" className="text-xs font-medium text-muted-foreground">
                当前运行日志级别
              </label>
              <Select value={targetLogLevel} onValueChange={setTargetLogLevel}>
                <SelectTrigger id="ops-log-level-select" aria-label="设置日志级别">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="debug">DEBUG</SelectItem>
                  <SelectItem value="info">INFO</SelectItem>
                  <SelectItem value="warn">WARN</SelectItem>
                  <SelectItem value="error">ERROR</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 p-3">
              <span className="text-muted-foreground">
                播放记录保留天数已归位至「播放服务」独立配置。
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setLogSettingsOpen(false)
                  void navigate({ to: '/playback', search: { tab: 'processing' } as never })
                }}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                前往播放服务设置
              </Button>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setLogSettingsOpen(false)}>取消</Button>
            <AsyncActionButton
              size="sm"
              pending={setLogLevelMutation.isPending}
              onClick={() => setLogLevelMutation.mutate()}
            >
              保存日志级别
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* S1-26: 缓存详情弹窗（重试精准重调 cacheDetailQuery.refetch） */}
      <Dialog open={Boolean(selectedCacheId)} onOpenChange={(o) => !o && setSelectedCacheId(null)}>
        <DialogContent className="max-w-[540px]">
          <DialogHeader>
            <DialogTitle>缓存条目详情</DialogTitle>
            <DialogDescription>查看缓存条目原始内容。</DialogDescription>
          </DialogHeader>
          <DialogBody className="max-h-[60vh] overflow-y-auto">
            {cacheDetailQuery.isLoading ? (
              <LoadingSkeleton rows={3} cards={0} />
            ) : cacheDetailQuery.isError ? (
              <ErrorState
                title="读取缓存详情失败"
                error={cacheDetailQuery.error}
                onRetry={() => void cacheDetailQuery.refetch()}
              />
            ) : (
              <pre className="overflow-x-auto rounded-xl border border-border bg-secondary/30 p-3 font-mono text-[11px]">
                {JSON.stringify(cacheDetailQuery.data ?? {}, null, 2)}
              </pre>
            )}
          </DialogBody>
          <DialogFooter>
            <Button size="sm" onClick={() => setSelectedCacheId(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={clearLogsConfirm}
        onOpenChange={setClearLogsConfirm}
        title="确认清空运行日志？"
        description="将清理当前内存与落盘运行日志记录。"
        confirmLabel="确认清空"
        destructive
        pending={clearLogsMutation.isPending}
        onConfirm={() => clearLogsMutation.mutate()}
      />

      <ConfirmDialog
        open={clearCacheConfirm}
        onOpenChange={setClearCacheConfirm}
        title={`确认清空 ${cacheKind} 缓存？`}
        description="清空后下次查询将重新拉取最新数据。"
        confirmLabel="确认清空"
        destructive
        pending={clearCacheMutation.isPending}
        onConfirm={() => clearCacheMutation.mutate()}
      />
    </div>
  )
}
