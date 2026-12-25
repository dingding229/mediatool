import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  Film,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import {
  connectionHealth,
  createConnection,
  deleteConnection,
  formatNotificationState,
  getCloudAccountInfo,
  listConnections,
  listNotificationHistory,
  retryNotificationDelivery,
  revealConnectionSecrets,
  splitConnectErrorDisplay,
  testConnection,
  updateConnection,
  type ConnectionCheckResult,
  type ConnectionKind,
  type ConnectionRecord,
} from '@/api/connections'
import { APIError } from '@/api/client'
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
import { toast } from '@/components/ui/sonner'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { NetworkProxyPanel } from '@/pages/connections/NetworkProxyPanel'
import { Official115AuthDialog } from '@/pages/connections/Official115AuthDialog'
import { useTabSearch } from '@/router/use-tab-search'

interface FieldDef {
  key: string
  label: string
  secret?: boolean
  placeholder?: string
}

const KIND_META: Record<ConnectionKind, { title: string; defaultName: string; fields: FieldDef[] }> = {
  open115: {
    title: '115 官方授权',
    defaultName: '115 主账号',
    fields: [
      { key: 'appId', label: '115 开放平台 AppID', placeholder: '填写自己申请的 AppID' },
      { key: 'cloudMountPrefix', label: 'CloudDrive2 挂载前缀', placeholder: '例如 /115' },
      { key: 'accessToken', label: 'Access Token（可选手动录入）', secret: true },
      { key: 'refreshToken', label: 'Refresh Token（可选手动录入）', secret: true },
    ],
  },
  clouddrive2: {
    title: 'CloudDrive2',
    defaultName: 'CloudDrive2',
    fields: [
      { key: 'endpoint', label: '原生 gRPC 地址', placeholder: '例如 http://192.168.1.10:19798' },
      { key: 'cloudRoot', label: '允许的网盘根目录', placeholder: '例如 /115' },
      { key: 'caFile', label: '自定义 TLS CA 证书路径（可选）', placeholder: '例如 /data/certs/cd2-ca.pem' },
      { key: 'token', label: 'API Token', secret: true },
      { key: 'username', label: '用户名（可选）', secret: true },
      { key: 'password', label: '密码（可选）', secret: true },
    ],
  },
  qbittorrent: {
    title: '下载器（qBittorrent）',
    defaultName: 'qBittorrent 主节点',
    fields: [
      { key: 'endpoint', label: 'Web API 地址', placeholder: '例如 http://192.168.1.20:8080' },
      { key: 'username', label: '用户名', secret: true },
      { key: 'password', label: '密码', secret: true },
      { key: 'downloadPath', label: '下载器保存目录', placeholder: '例如 /downloads' },
      { key: 'localPath', label: '本程序对应目录', placeholder: '例如 /data/downloads' },
      { key: 'category', label: '任务分类', placeholder: '可选' },
    ],
  },
  telegram: {
    title: 'Telegram 通知渠道',
    defaultName: 'Telegram 告警',
    fields: [
      { key: 'botToken', label: 'Bot Token', secret: true },
      { key: 'chatId', label: '接收 Chat ID', placeholder: '例如 -100123456789' },
    ],
  },
  tmdb: {
    title: 'TMDB 元数据',
    defaultName: 'TMDB',
    fields: [
      { key: 'token', label: 'TMDB API Token', secret: true },
      { key: 'language', label: '查询语言', placeholder: 'zh-CN' },
    ],
  },
}

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '—'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(1)} ${units[i]}`
}

export function ConnectionsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { activeTab, setTab } = useTabSearch('storage', ['storage', 'downloader', 'notifications', 'aux'])

  const connectionsQuery = useQuery({
    queryKey: queryKeys.connections.all,
    queryFn: listConnections,
  })

  const hasEnabledOpen115 = Boolean(
    connectionsQuery.data?.some((c) => c.kind === 'open115' && c.enabled),
  )

  const cloudInfoQuery = useQuery({
    queryKey: queryKeys.connections.cloudAccount,
    queryFn: getCloudAccountInfo,
    enabled: activeTab === 'storage' && hasEnabledOpen115,
  })

  // Editor modal state
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingRecord, setEditingRecord] = useState<ConnectionRecord | null>(null)
  const [editorKind, setEditorKind] = useState<ConnectionKind>('clouddrive2')
  const [clearSecretKeys, setClearSecretKeys] = useState<Record<string, boolean>>({})
  const [notifPage, setNotifPage] = useState(1)
  const [name, setName] = useState('')
  const [enabled, setEnabled] = useState(true) // S1-12: 新建默认启用
  const [settingsValues, setSettingsValues] = useState<Record<string, string>>({})
  const [secretValues, setSecretValues] = useState<Record<string, string>>({})

  // Delete & Secret Reveal dialog state
  const [deleteTarget, setDeleteTarget] = useState<ConnectionRecord | null>(null)
  const [revealConfirmTarget, setRevealConfirmTarget] = useState<ConnectionRecord | null>(null)
  const [revealedSecrets, setRevealedSecrets] = useState<{
    name: string
    values: Record<string, string>
  } | null>(null)

  // 115 QR dialog state
  const [qrIntegrationId, setQrIntegrationId] = useState<string | null>(null)

  // Per-card check results (keyed by connection id)
  const [checkResults, setCheckResults] = useState<
    Record<string, ConnectionCheckResult & { code?: string; requestId?: string }>
  >({})
  const [openDiagIds, setOpenDiagIds] = useState<Record<string, boolean>>({})

  const openCreateDialog = (kind: ConnectionKind) => {
    const meta = KIND_META[kind]
    setEditingRecord(null)
    setEditorKind(kind)
    setName(meta.defaultName)
    setEnabled(true) // S1-12: 默认启用
    setSettingsValues(kind === 'tmdb' ? { language: 'zh-CN' } : {})
    setSecretValues({})
    saveMutation.reset()
    setEditorOpen(true)
  }

  const resolveConnectionKind = (raw: string): ConnectionKind => {
    const known: readonly ConnectionKind[] = ['open115', 'clouddrive2', 'qbittorrent', 'tmdb', 'telegram']
    return known.find((k) => k === raw) ?? 'clouddrive2'
  }

  const openEditDialog = (record: ConnectionRecord) => {
    const kind = resolveConnectionKind(record.kind)
    setEditingRecord(record)
    setEditorKind(kind)
    setName(record.name)
    setEnabled(record.enabled)
    const nextSettings: Record<string, string> = {}
    for (const [k, v] of Object.entries(record.settings ?? {})) {
      if (v !== undefined && v !== null) nextSettings[k] = String(v)
    }
    setSettingsValues(nextSettings)
    setSecretValues({})
    setClearSecretKeys({})
    saveMutation.reset()
    setEditorOpen(true)
  }

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.connections.all })
    void queryClient.invalidateQueries({ queryKey: queryKeys.connections.cloudAccount })
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.summary })
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.readiness })
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const secretsPayload: Record<string, string> = {}
      for (const [k, v] of Object.entries(secretValues)) {
        if (v.trim() !== '') secretsPayload[k] = v.trim()
      }
      for (const [k, shouldClear] of Object.entries(clearSecretKeys)) {
        if (shouldClear && !(k in secretsPayload)) secretsPayload[k] = ''
      }
      const payload = {
        kind: editorKind,
        name: name.trim() || KIND_META[editorKind].defaultName,
        enabled,
        settings: settingsValues,
        secrets: Object.keys(secretsPayload).length ? secretsPayload : undefined,
        revision: editingRecord?.revision,
      }
      if (editingRecord) {
        return updateConnection(editingRecord.id, payload)
      }
      return createConnection(payload)
    },
    onSuccess: () => {
      setEditorOpen(false)
      invalidateAll()
      toast.success(editingRecord ? '连接配置已更新' : '连接已创建并默认启用')
    },
  })

  const notificationsQuery = useQuery({
    queryKey: ['connections', 'notifications', notifPage],
    queryFn: () => listNotificationHistory(notifPage, 25),
    enabled: activeTab === 'notifications',
  })

  const revealSecretsMutation = useMutation({
    mutationFn: (conn: ConnectionRecord) => {
      const kind = resolveConnectionKind(conn.kind)
      const secretFields = KIND_META[kind].fields.filter((f) => f.secret).map((f) => f.key)
      return revealConnectionSecrets(conn.id, conn.revision, secretFields)
    },
    onSuccess: (values, conn) => {
      setRevealConfirmTarget(null)
      setRevealedSecrets({ name: conn.name, values })
      toast.success('已读取保存的凭据原值（本次读取已写入审计日志）')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '读取连接凭据失败')
    },
  })

  const retryDeliveryMutation = useMutation({
    mutationFn: (deliveryId: string) => retryNotificationDelivery(deliveryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['connections', 'notifications'] })
      toast.success('已重新排队通知投递')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '重试通知投递失败')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteConnection(id),
    onSuccess: () => {
      setDeleteTarget(null)
      invalidateAll()
      toast.success('连接已删除')
    },
  })

  const testMutation = useMutation({
    mutationFn: (id: string) => testConnection(id),
    onSuccess: (res, id) => {
      setCheckResults((prev) => ({ ...prev, [id]: res }))
      invalidateAll()
      if (res.passed) {
        toast.success(res.message || '连接测试通过')
      }
    },
    onError: (err, id) => {
      const msg = err instanceof Error ? err.message : '连接测试失败'
      const reason = err instanceof APIError ? err.reason : 'unreachable'
      const code = err instanceof APIError ? err.code : undefined
      const requestId = err instanceof APIError ? err.requestId || undefined : undefined
      setCheckResults((prev) => ({
        ...prev,
        [id]: { passed: false, state: 'unavailable', message: msg, reason, code, requestId },
      }))
    },
  })

  const allConnections = connectionsQuery.data ?? []
  const byKinds = (kinds: string[]) => allConnections.filter((c) => kinds.includes(c.kind))

  const renderConnectionCard = (conn: ConnectionRecord, options?: { allowTest?: boolean; is115?: boolean }) => {
    const meta = KIND_META[resolveConnectionKind(conn.kind)]
    const result = checkResults[conn.id]
    const testingThis = testMutation.isPending && testMutation.variables === conn.id
    const failedResult = result && !result.passed ? result : null
    const errorDisplay = failedResult
      ? splitConnectErrorDisplay({
          reason: failedResult.reason,
          message: failedResult.message,
          code: failedResult.code,
          state: failedResult.state,
          requestId: failedResult.requestId,
        })
      : null
    const diagOpen = Boolean(openDiagIds[conn.id])
    const health = connectionHealth(conn)

    return (
      <Card key={conn.id}>
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div className="min-w-0">
            <CardTitle className="truncate">{conn.name}</CardTitle>
            <CardDescription className="mt-1 truncate">
              {meta?.title ?? conn.kind}
              {conn.settings?.endpoint ? ` · ${String(conn.settings.endpoint)}` : ''}
              {conn.settings?.cloudRoot ? ` · ${String(conn.settings.cloudRoot)}` : ''}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {health === 'disabled' ? (
              <Badge variant="secondary">已停用</Badge>
            ) : failedResult || health === 'failed' ? (
              <Badge variant="destructive">连接异常</Badge>
            ) : result?.passed || health === 'healthy' ? (
              <Badge variant="success">已连通</Badge>
            ) : (
              <Badge variant="info">待检测</Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {options?.is115 && cloudInfoQuery.data?.totalBytes ? (
            <div className="rounded-xl bg-secondary/60 p-3 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  115 网盘空间{cloudInfoQuery.data.accountName ? `（${cloudInfoQuery.data.accountName}）` : ''}
                </span>
                <span className="font-mono font-medium tabular-nums">
                  {formatBytes(cloudInfoQuery.data.usedBytes)} / {formatBytes(cloudInfoQuery.data.totalBytes)}
                </span>
              </div>
            </div>
          ) : null}

          {!failedResult && health === 'failed' && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.06] p-3 text-xs text-rose-700 dark:text-rose-300">
              最近一次检测失败{conn.lastCheckMessage ? `：${conn.lastCheckMessage}` : ''}
            </div>
          )}

          {failedResult && errorDisplay && (
            <div
              role="alert"
              className="space-y-1.5 rounded-xl border border-rose-500/30 bg-rose-500/[0.06] p-3 text-xs text-rose-700 dark:text-rose-300"
            >
              <div className="font-semibold">{errorDisplay.title}</div>
              {errorDisplay.primaryDetail && <div>{errorDisplay.primaryDetail}</div>}
              <div className="text-muted-foreground">{errorDisplay.suggestion}</div>
              {(errorDisplay.reason || errorDisplay.diagnosticMessage || errorDisplay.code || errorDisplay.requestId) && (
                <div>
                  <button
                    type="button"
                    onClick={() => setOpenDiagIds((prev) => ({ ...prev, [conn.id]: !prev[conn.id] }))}
                    className="text-[11px] text-muted-foreground underline cursor-pointer"
                  >
                    {diagOpen ? '收起诊断信息' : '诊断信息'}
                  </button>
                  {diagOpen && (
                    <div className="mt-1.5 space-y-0.5 rounded-lg border border-border bg-card px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground break-all">
                      {errorDisplay.reason && <div>原因分类：{errorDisplay.reason}</div>}
                      {errorDisplay.state && <div>状态：{errorDisplay.state}</div>}
                      {errorDisplay.code && <div>错误代码：{errorDisplay.code}</div>}
                      {errorDisplay.requestId && <div>请求编号：{errorDisplay.requestId}</div>}
                      {errorDisplay.diagnosticMessage && <div>原始信息：{errorDisplay.diagnosticMessage}</div>}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {result?.passed && health !== 'failed' && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{result.message || '连接测试通过'}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {options?.is115 && (
              <Button size="sm" onClick={() => setQrIntegrationId(conn.id)}>
                <QrCode className="h-3.5 w-3.5" />
                扫码授权
              </Button>
            )}
            {options?.allowTest !== false && (
              <AsyncActionButton
                size="sm"
                variant="outline"
                pending={testingThis}
                pendingLabel="测试中..."
                onClick={() => testMutation.mutate(conn.id)}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                测试连接
              </AsyncActionButton>
            )}
            <Button size="sm" variant="ghost" onClick={() => setRevealConfirmTarget(conn)}>
              <Eye className="h-3.5 w-3.5" />
              查看凭据
            </Button>
            <Button size="sm" variant="ghost" onClick={() => openEditDialog(conn)}>
              <Pencil className="h-3.5 w-3.5" />
              编辑
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
              onClick={() => setDeleteTarget(conn)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  const storageConns = byKinds(['open115', 'clouddrive2'])
  const downloaderConns = byKinds(['qbittorrent'])
  const notificationConns = byKinds(['telegram'])
  const tmdbConns = byKinds(['tmdb'])

  return (
    <div className="space-y-5">
      <PageHeader
        title="连接"
        description="集中管理 115 网盘授权、CloudDrive2、下载器、通知渠道、TMDB 与网络代理"
      />

      {connectionsQuery.isLoading ? (
        <LoadingSkeleton rows={4} cards={2} />
      ) : connectionsQuery.isError ? (
        <ErrorState
          title="连接列表加载失败"
          error={connectionsQuery.error}
          onRetry={() => void connectionsQuery.refetch()}
        />
      ) : (
        <Tabs value={activeTab} onValueChange={(next) => setTab(next)}>
          <TabsList>
            <TabsTrigger value="storage">115 / CD2</TabsTrigger>
            <TabsTrigger value="downloader">下载器</TabsTrigger>
            <TabsTrigger value="notifications">通知渠道</TabsTrigger>
            <TabsTrigger value="aux">TMDB / 代理</TabsTrigger>
          </TabsList>

          {/* 1. 存储 */}
          <TabsContent value="storage" className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => openCreateDialog('open115')}>
                <Plus className="h-3.5 w-3.5" />
                添加 115 授权
              </Button>
              <Button size="sm" variant="outline" onClick={() => openCreateDialog('clouddrive2')}>
                <Plus className="h-3.5 w-3.5" />
                添加 CloudDrive2
              </Button>
            </div>

            {storageConns.length === 0 ? (
              <EmptyState
                icon={Cloud}
                title="尚未配置 115 或 CloudDrive2 连接"
                description="添加 115 官方开放平台授权或 CloudDrive2 挂载连接后，即可浏览云端目录并生成 302 播放入口。"
                actionLabel="添加 115 授权"
                onAction={() => openCreateDialog('open115')}
                secondaryLabel="添加 CloudDrive2"
                onSecondary={() => openCreateDialog('clouddrive2')}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {storageConns.map((c) => renderConnectionCard(c, { is115: c.kind === 'open115' }))}
              </div>
            )}

            {/* S1-11: STRM 入口清晰导向「设置 › 通用与访问」 */}
            <Card className="border-amber-500/20 bg-[var(--accent-soft)]">
              <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs">
                  <div className="font-semibold text-foreground">STRM 固定播放入口地址</div>
                  <div className="mt-0.5 text-muted-foreground">
                    STRM 解析域名与访问端口统一在「设置 › 通用与访问」中维护，修改后可在「文件 › STRM 工具」诊断 302 链路。
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => void navigate({ to: '/settings', search: { tab: 'general' } as never })}
                >
                  前往通用与访问设置
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          {/* 2. 下载器 */}
          <TabsContent value="downloader" className="space-y-4">
            <div className="flex items-center justify-between">
              <Button size="sm" onClick={() => openCreateDialog('qbittorrent')}>
                <Plus className="h-3.5 w-3.5" />
                添加下载器
              </Button>
            </div>

            {downloaderConns.length === 0 ? (
              <EmptyState
                icon={Download}
                title="尚未配置下载器"
                description="添加 qBittorrent 下载器后，搜索命中的资源与自动订阅即可一键投递下载。"
                actionLabel="添加下载器"
                onAction={() => openCreateDialog('qbittorrent')}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {downloaderConns.map((c) => renderConnectionCard(c))}
              </div>
            )}
          </TabsContent>

          {/* 3. 通知渠道 */}
          <TabsContent value="notifications" className="space-y-4">
            <div className="flex items-center justify-between">
              <Button size="sm" onClick={() => openCreateDialog('telegram')}>
                <Plus className="h-3.5 w-3.5" />
                添加 Telegram 通知
              </Button>
            </div>

            {notificationConns.length === 0 ? (
              <EmptyState
                icon={Bell}
                title="尚未配置通知渠道"
                description="配置 Telegram Bot 后，入库完成、下载异常与运维告警将自动推送通知。"
                actionLabel="添加 Telegram 通知"
                onAction={() => openCreateDialog('telegram')}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {notificationConns.map((c) => renderConnectionCard(c, { allowTest: true }))}
              </div>
            )}

            <Card data-testid="notification-history-card">
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle className="text-sm">通知投递历史与重试</CardTitle>
                  <CardDescription>查看最近通知消息的投递状态，失败项可手动重试。</CardDescription>
                </div>
                <Button size="sm" variant="outline" onClick={() => void notificationsQuery.refetch()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  刷新记录
                </Button>
              </CardHeader>
              <CardContent>
                {notificationsQuery.isLoading ? (
                  <LoadingSkeleton rows={3} cards={0} />
                ) : notificationsQuery.isError ? (
                  <ErrorState title="加载通知历史失败" error={notificationsQuery.error} />
                ) : (notificationsQuery.data ?? []).length === 0 ? (
                  <div className="rounded-xl border border-border bg-secondary/35 p-4 text-center text-xs text-muted-foreground">
                    暂无通知投递记录。
                  </div>
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border">
                    {(notificationsQuery.data ?? []).map((n) => (
                      <div key={n.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-foreground">{n.title}</span>
                            <Badge variant={n.state === 'failed' ? 'destructive' : n.state === 'sent' || n.state === 'succeeded' ? 'success' : 'secondary'}>
                              {formatNotificationState(n.state)}
                            </Badge>
                          </div>
                          {n.error && <div className="text-[11px] text-rose-600 dark:text-rose-400">{n.error}</div>}
                        </div>
                        {n.deliveryId && n.state === 'failed' && (
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={retryDeliveryMutation.isPending && retryDeliveryMutation.variables === n.deliveryId}
                            onClick={() => retryDeliveryMutation.mutate(n.deliveryId!)}
                          >
                            重试投递
                          </AsyncActionButton>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {((notificationsQuery.data ?? []).length >= 25 || notifPage > 1) && (
                  <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                    <span>第 {notifPage} 页</span>
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" disabled={notifPage <= 1} onClick={() => setNotifPage((p) => Math.max(1, p - 1))}>
                        上一页
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={(notificationsQuery.data ?? []).length < 25}
                        onClick={() => setNotifPage((p) => p + 1)}
                      >
                        下一页
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* 4. TMDB / 网络代理 */}
          <TabsContent value="aux" className="space-y-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-semibold">TMDB 元数据服务</h2>
                <Button size="sm" onClick={() => openCreateDialog('tmdb')}>
                  <Plus className="h-3.5 w-3.5" />
                  添加 TMDB
                </Button>
              </div>
              {tmdbConns.length === 0 ? (
                <EmptyState
                  icon={Film}
                  title="尚未配置 TMDB 元数据密钥"
                  description="配置 TMDB API Token 后，系统可自动识别中英文片名、剧集季集与海报封面。"
                  actionLabel="添加 TMDB"
                  onAction={() => openCreateDialog('tmdb')}
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {tmdbConns.map((c) => renderConnectionCard(c))}
                </div>
              )}
            </div>

            <NetworkProxyPanel />
          </TabsContent>
        </Tabs>
      )}

      {/* 新增 / 编辑连接弹窗 */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingRecord ? `编辑${KIND_META[editorKind].title}` : `添加${KIND_META[editorKind].title}`}
            </DialogTitle>
            <DialogDescription>密钥字段仅在填写时更新，留空将保留已加密保存的凭据。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            {saveMutation.error && <ErrorState title="保存连接失败" error={saveMutation.error} />}

            <div className="space-y-1.5">
              <label htmlFor="conn-name" className="text-xs font-medium text-muted-foreground">
                连接名称
              </label>
              <Input id="conn-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/40 px-3 py-2.5 text-xs">
              <span>启用该连接（新建默认开启）</span>
              <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="启用该连接" />
            </div>

            {KIND_META[editorKind].fields.map((field) => {
              const inputId = `conn-field-${field.key}`
              const val = field.secret ? (secretValues[field.key] ?? '') : (settingsValues[field.key] ?? '')
              return (
                <div key={field.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={inputId} className="text-xs font-medium text-muted-foreground">
                      {field.label}
                    </label>
                    {field.secret && editingRecord?.secretFields?.includes(field.key) && (
                      <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(clearSecretKeys[field.key])}
                          onChange={(e) => {
                            const checked = e.target.checked
                            setClearSecretKeys((prev) => ({ ...prev, [field.key]: checked }))
                            if (checked) {
                              setSecretValues((prev) => ({ ...prev, [field.key]: '' }))
                            }
                          }}
                        />
                        <span>清除已保存值</span>
                      </label>
                    )}
                  </div>
                  <Input
                    id={inputId}
                    type={field.secret ? 'password' : 'text'}
                    autoComplete={field.secret ? 'new-password' : 'off'}
                    disabled={Boolean(clearSecretKeys[field.key])}
                    value={val}
                    placeholder={
                      clearSecretKeys[field.key]
                        ? '保存后将清除该已保存密钥'
                        : field.secret && editingRecord?.secretFields?.includes(field.key)
                          ? '已保存，留空保持不变'
                          : field.placeholder
                    }
                    onChange={(e) => {
                      const next = e.target.value
                      if (field.secret) {
                        setSecretValues((prev) => ({ ...prev, [field.key]: next }))
                      } else {
                        setSettingsValues((prev) => ({ ...prev, [field.key]: next }))
                      }
                    }}
                  />
                </div>
              )
            })}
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
              保存连接
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 115 官方扫码授权弹窗（S1-13：授权成功后自动联动刷新整页状态） */}
      <Official115AuthDialog
        open={Boolean(qrIntegrationId)}
        onOpenChange={(open) => {
          if (!open) setQrIntegrationId(null)
        }}
        integrationId={qrIntegrationId ?? ''}
        onAuthorized={() => {
          invalidateAll()
          toast.success('115 官方授权成功，已自动刷新网盘与空间状态')
        }}
      />

      {/* 秘密显式查看二次确认（2026-10-12 管理员审计规则） */}
      <ConfirmDialog
        open={Boolean(revealConfirmTarget)}
        onOpenChange={(o) => !o && setRevealConfirmTarget(null)}
        title="确认显式查看已保存的连接凭据？"
        description={`将读取「${revealConfirmTarget?.name ?? ''}」的原始密钥明文，本次读取操作会立即写入管理员审计日志。公网访问请确认已启用 HTTPS。`}
        confirmLabel="确认查看凭据"
        pending={revealSecretsMutation.isPending}
        onConfirm={() => {
          if (revealConfirmTarget) revealSecretsMutation.mutate(revealConfirmTarget)
        }}
      />

      {/* 凭据明文弹窗（关闭即清空） */}
      <Dialog open={Boolean(revealedSecrets)} onOpenChange={(o) => !o && setRevealedSecrets(null)}>
        <DialogContent className="max-w-[560px]">
          <DialogHeader>
            <DialogTitle>已保存的连接凭据：{revealedSecrets?.name}</DialogTitle>
            <DialogDescription>本次披露已记录审计日志；关闭弹窗后立即清空页面中的明文。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2.5 text-xs">
            {revealedSecrets && Object.keys(revealedSecrets.values).length === 0 ? (
              <div className="text-muted-foreground">该连接尚未保存密钥字段。</div>
            ) : (
              Object.entries(revealedSecrets?.values ?? {}).map(([k, v]) => (
                <div key={k} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-muted-foreground">{k}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => {
                        void navigator.clipboard?.writeText(v)
                        toast.success(`已复制 ${k}`)
                      }}
                    >
                      复制
                    </Button>
                  </div>
                  <Input readOnly value={v} className="font-mono text-xs" />
                </div>
              ))
            )}
          </DialogBody>
          <DialogFooter>
            <Button size="sm" onClick={() => setRevealedSecrets(null)}>
              关闭并清空
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认弹窗 */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="确认删除连接？"
        description={`将删除连接「${deleteTarget?.name ?? ''}」及其关联的加密凭据，此操作无法撤销。`}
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
