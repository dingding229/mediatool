import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  ArrowLeft,
  Download,
  Play,
  Puzzle,
  Search,
  Settings2,
  Shield,
  ShieldAlert,
  Trash2,
  Workflow,
} from 'lucide-react'
import {
  buildPluginConfigModel,
  catalog,
  createPluginApiKey,
  dangerousScope,
  formatPluginInstanceLabel,
  getPluginWorkflowDefinition,
  inspect,
  instances,
  listPluginRuns,
  listPluginWorkflowRuns,
  listPluginWorkflows,
  operate,
  operatePluginWorkflow,
  reviewPlan,
  revokePluginApiKey,
  runPluginExtension,
  staticPluginForm,
  staticPluginRunnableExtensions,
  validatePluginConfigForm,
  type PluginDefinition,
  type PluginInstance,
} from '@/api/plugins'
import { queryKeys } from '@/api/query-client'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/StateViews'
import { PluginConfigForm } from '@/components/plugins/PluginConfigForm'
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
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/sonner'
import { hasTrustedReactUI } from '@/plugins/esm'
import { PluginSurface } from '@/plugins/PluginSurface'
import { useTabSearch } from '@/router/use-tab-search'

type PluginsTab = 'installed' | 'catalog' | 'workflows'

function isInstanceEnabled(inst: PluginInstance): boolean {
  return inst.desiredState === 'enabled'
}

function isPermissionPending(inst: PluginInstance): boolean {
  return inst.reason === 'permission_review_required' || inst.state === 'needs_action'
}

function statusBadge(
  inst: PluginInstance,
): { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary' } {
  if (isPermissionPending(inst)) {
    return { label: '权限扩大待确认', variant: 'warning' }
  }
  if (inst.availability === 'missing' || inst.availability === 'unsupported') {
    return { label: '定义已移除', variant: 'destructive' }
  }
  if (isInstanceEnabled(inst)) {
    return { label: '已启用', variant: 'success' }
  }
  return { label: '已停用', variant: 'secondary' }
}

export function PluginsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { activeTab: tab, setTab } = useTabSearch('installed', ['installed', 'catalog', 'workflows'])

  // S1-33: 服务端 q 检索
  const [installedQ, setInstalledQ] = useState('')
  const [catalogQ, setCatalogQ] = useState('')
  const [reviewTarget, setReviewTarget] = useState<PluginInstance | null>(null)
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('')
  const [workflowDagText, setWorkflowDagText] = useState('{"id":"example","steps":[]}')
  const [workflowNotice, setWorkflowNotice] = useState('')
  const [workflowError, setWorkflowError] = useState('')
  const [installTarget, setInstallTarget] = useState<PluginDefinition | null>(null)

  const installedQuery = useQuery({
    queryKey: queryKeys.plugins.installed(installedQ.trim(), 1),
    queryFn: () => instances(1, 50, installedQ.trim()),
  })

  const catalogQuery = useQuery({
    queryKey: queryKeys.plugins.catalog(catalogQ.trim(), 1),
    queryFn: () => catalog(1, 50, catalogQ.trim()),
    enabled: tab === 'catalog',
  })

  const workflowsQuery = useQuery({
    queryKey: ['plugins', 'workflows'],
    queryFn: listPluginWorkflows,
    enabled: tab === 'workflows',
  })

  const workflowDetailQuery = useQuery({
    queryKey: ['plugins', 'workflow-detail', selectedWorkflowId],
    queryFn: () => getPluginWorkflowDefinition(selectedWorkflowId),
    enabled: tab === 'workflows' && Boolean(selectedWorkflowId),
  })

  const workflowRunsQuery = useQuery({
    queryKey: ['plugins', 'workflow-runs', selectedWorkflowId],
    queryFn: () => listPluginWorkflowRuns(selectedWorkflowId, 1, 25),
    enabled: tab === 'workflows' && Boolean(selectedWorkflowId),
  })

  useEffect(() => {
    const def = workflowDetailQuery.data
    if (def?.dag) {
      setWorkflowDagText(JSON.stringify(def.dag, null, 2))
    }
  }, [workflowDetailQuery.data])

  const workflowOpMutation = useMutation({
    mutationFn: async (params: { operation: 'save' | 'approve' | 'run' | 'cancel'; runId?: string }) => {
      setWorkflowError('')
      setWorkflowNotice('')
      let graph: unknown
      if (params.operation === 'save') {
        if (new TextEncoder().encode(workflowDagText).length > 16384) {
          throw new Error('DAG JSON 大小超过 16 KiB 上限')
        }
        graph = JSON.parse(workflowDagText)
      }
      const def = workflowDetailQuery.data
      return operatePluginWorkflow({
        operation: params.operation,
        workflowId: def?.dag?.id || selectedWorkflowId || undefined,
        runId: params.runId || '',
        fingerprint: def?.fingerprint || '',
        revision: def?.revision ?? 0,
        dag: graph as never,
        confirm: true,
      })
    },
    onSuccess: (_data, vars) => {
      setWorkflowNotice(
        vars.operation === 'run'
          ? '已受理运行请求，请刷新运行状态核对进度'
          : vars.operation === 'save'
            ? '工作流定义已保存（需重新批准后方可运行）'
            : vars.operation === 'approve'
              ? '当前版本工作流已批准'
              : '已提交取消工作流请求',
      )
      void queryClient.invalidateQueries({ queryKey: ['plugins', 'workflows'] })
      if (selectedWorkflowId) {
        void queryClient.invalidateQueries({ queryKey: ['plugins', 'workflow-detail', selectedWorkflowId] })
        void queryClient.invalidateQueries({ queryKey: ['plugins', 'workflow-runs', selectedWorkflowId] })
      }
    },
    onError: (err) => {
      setWorkflowError(err instanceof Error ? err.message : '工作流操作失败')
    },
  })

  const runWorkflowMutation = useMutation({
    mutationFn: (workflowId: string) =>
      operatePluginWorkflow({
        operation: 'run',
        workflowId,
        confirm: true,
      }),
    onSuccess: () => {
      toast.success('已触发插件工作流执行')
      void queryClient.invalidateQueries({ queryKey: ['plugins', 'workflows'] })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '执行插件工作流失败')
    },
  })

  const reviewQuery = useQuery({
    queryKey: queryKeys.plugins.review(reviewTarget?.id ?? ''),
    queryFn: () => reviewPlan(reviewTarget!.id),
    enabled: Boolean(reviewTarget),
  })

  // S1-22: 安装成功后直达新实例详情页配置与启用
  const installMutation = useMutation({
    mutationFn: (def: PluginDefinition) =>
      operate({
        kind: 'install',
        pluginId: def.manifest.id,
        fingerprint: def.fingerprint,
        scopes: (def.manifest.permissions ?? []).map((p) => p.scope),
        config: {},
        confirm: true,
      }),
    onSuccess: (created) => {
      toast.success(`已安装「${formatPluginInstanceLabel(created)}」，请完成配置并启用`)
      setInstallTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['plugins'] })
      void navigate({ to: '/plugins/$id', params: { id: created.id } })
    },
  })

  const toggleMutation = useMutation({
    mutationFn: async ({ inst, nextEnabled }: { inst: PluginInstance; nextEnabled: boolean }) => {
      let fp = catalogQuery.data?.items?.find((c) => c.manifest.id === inst.pluginId)?.fingerprint
      if (!fp) {
        const info = await inspect(inst.id)
        fp = info.fingerprint
      }
      return operate({
        kind: nextEnabled ? 'enable' : 'disable',
        instanceId: inst.id,
        expectedRevision: inst.revision,
        fingerprint: fp,
        confirm: true,
      })
    },
    onSuccess: (_data, vars) => {
      toast.success(vars.nextEnabled ? '插件已启用' : '插件已停用')
      void queryClient.invalidateQueries({ queryKey: ['plugins'] })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '切换插件状态失败')
    },
  })

  const confirmReviewMutation = useMutation({
    mutationFn: (inst: PluginInstance) => {
      const plan = reviewQuery.data
      const allScopes = Array.from(
        new Set([...(plan?.approvedScopes ?? []), ...(plan?.added ?? [])]),
      )
      return operate({
        kind: 'review',
        instanceId: inst.id,
        expectedRevision: inst.revision,
        fingerprint: plan?.fingerprint,
        scopes: allScopes,
        confirm: true,
      })
    },
    onSuccess: () => {
      toast.success('已确认扩展权限，现在可重新启用插件')
      setReviewTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['plugins'] })
    },
  })

  const installedItems = installedQuery.data?.items ?? []
  const installedTotal = installedQuery.data?.total ?? 0
  const catalogItems = catalogQuery.data?.items ?? []
  const catalogTotal = catalogQuery.data?.total ?? 0

  return (
    <div className="space-y-5">
      <PageHeader
        title="插件"
        description="管理已安装的内置插件实例、权限审查与内置插件目录"
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as PluginsTab)}>
        <TabsList>
          <TabsTrigger value="installed">已安装（{installedTotal}）</TabsTrigger>
          <TabsTrigger value="catalog">插件目录</TabsTrigger>
          <TabsTrigger value="workflows">插件工作流</TabsTrigger>
        </TabsList>

        <TabsContent value="installed" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                aria-label="搜索已安装插件"
                value={installedQ}
                onChange={(e) => setInstalledQ(e.target.value)}
                placeholder="按插件名或别名搜索（服务端检索）"
                className="h-8 w-64 pl-8 text-xs"
              />
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">共 {installedTotal} 个实例</span>
          </div>

          {installedQuery.isLoading ? (
            <LoadingSkeleton rows={4} cards={2} />
          ) : installedQuery.isError ? (
            <ErrorState
              title="已安装插件加载失败"
              error={installedQuery.error}
              onRetry={() => void installedQuery.refetch()}
            />
          ) : installedItems.length === 0 ? (
            <EmptyState
              icon={Puzzle}
              title="尚未安装任何插件实例"
              description="内置插件均随程序镜像编译，按需安装并隔离在独立子进程中运行。"
              actionLabel="浏览插件目录"
              onAction={() => setTab('catalog')}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
              {installedItems.map((inst) => {
                const st = statusBadge(inst)
                const label = formatPluginInstanceLabel(inst)
                const needsReview = isPermissionPending(inst)
                const enabled = isInstanceEnabled(inst)
                return (
                  <Card key={inst.id}>
                    <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="truncate">{label}</CardTitle>
                          <Badge variant={st.variant}>{st.label}</Badge>
                        </div>
                        <CardDescription className="line-clamp-2 text-xs">
                          {inst.metadata?.description || '内置编译 Go 插件实例'}
                        </CardDescription>
                      </div>
                      <Switch
                        aria-label={`切换 ${label} 启停`}
                        checked={enabled}
                        disabled={needsReview || toggleMutation.isPending}
                        onCheckedChange={(checked) =>
                          toggleMutation.mutate({ inst, nextEnabled: checked })
                        }
                      />
                    </CardHeader>
                    <CardContent className="flex flex-wrap items-center justify-between gap-2 pt-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void navigate({ to: '/plugins/$id', params: { id: inst.id } })}
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                          详情与配置
                        </Button>
                        {needsReview && (
                          <Button size="sm" variant="default" onClick={() => setReviewTarget(inst)}>
                            <ShieldAlert className="h-3.5 w-3.5" />
                            审查并确认权限
                          </Button>
                        )}
                      </div>
                      {hasTrustedReactUI(inst.pluginId) && enabled && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void navigate({
                              to: '/plugins/$id/pages/$key',
                              params: { id: inst.id, key: 'overview' },
                            })
                          }
                        >
                          打开插件界面
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="catalog" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                aria-label="搜索插件目录"
                value={catalogQ}
                onChange={(e) => setCatalogQ(e.target.value)}
                placeholder="按插件名称或说明搜索"
                className="h-8 w-64 pl-8 text-xs"
              />
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">共 {catalogTotal} 个内置插件</span>
          </div>

          {catalogQuery.isLoading ? (
            <LoadingSkeleton rows={4} cards={2} />
          ) : catalogQuery.isError ? (
            <ErrorState
              title="插件目录加载失败"
              error={catalogQuery.error}
              onRetry={() => void catalogQuery.refetch()}
            />
          ) : catalogItems.length === 0 ? (
            <EmptyState icon={Puzzle} title="未找到匹配的内置插件" description="请调整关键词后重试。" />
          ) : (
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
              {catalogItems.map((def) => (
                <Card key={def.manifest.id}>
                  <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                    <div className="min-w-0 space-y-1">
                      <CardTitle>{def.manifest.name || def.manifest.id}</CardTitle>
                      <CardDescription className="text-xs">
                        {def.manifest.description || '内置 Go 插件'}
                      </CardDescription>
                    </div>
                    <Button size="sm" onClick={() => setInstallTarget(def)}>
                      <Download className="h-3.5 w-3.5" />
                      安装
                    </Button>
                  </CardHeader>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
        <TabsContent value="workflows" className="space-y-4">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Workflow className="h-4 w-4 text-primary" />
                  插件自动化工作流（DAG 编排）
                </CardTitle>
                <CardDescription>
                  编排插件按步骤协作（最多 32 步）；保存后清除原批准，需显式批准后方可运行。
                </CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSelectedWorkflowId('')
                  setWorkflowDagText('{"id":"example","steps":[]}')
                  setWorkflowError('')
                  setWorkflowNotice('')
                }}
              >
                新建工作流
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {workflowError && <ErrorState title="工作流操作失败" error={new Error(workflowError)} />}
              {workflowNotice && (
                <div role="status" className="rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2 text-xs text-foreground">
                  {workflowNotice}
                </div>
              )}

              {workflowsQuery.isLoading ? (
                <LoadingSkeleton rows={3} cards={0} />
              ) : workflowsQuery.isError ? (
                <ErrorState
                  title="加载插件工作流失败"
                  error={workflowsQuery.error}
                  onRetry={() => void workflowsQuery.refetch()}
                />
              ) : (workflowsQuery.data ?? []).length === 0 ? (
                <div className="rounded-xl border border-border bg-secondary/35 p-4 text-center text-xs text-muted-foreground">
                  暂无已保存的插件工作流，可在下方直接编写 JSON DAG 定义并保存。
                </div>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(workflowsQuery.data ?? []).map((wf) => (
                    <div key={wf.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">{wf.name || wf.id}</span>
                          <Badge variant={wf.enabled ? 'success' : 'secondary'}>
                            {wf.enabled ? '已启用' : '已停用'}
                          </Badge>
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground">{wf.id}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant={selectedWorkflowId === wf.id ? 'default' : 'outline'}
                          onClick={() => setSelectedWorkflowId(wf.id)}
                        >
                          编辑 / 详情
                        </Button>
                        <AsyncActionButton
                          size="sm"
                          variant="outline"
                          disabled={!wf.enabled}
                          pending={runWorkflowMutation.isPending && runWorkflowMutation.variables === wf.id}
                          onClick={() => runWorkflowMutation.mutate(wf.id)}
                        >
                          <Play className="h-3.5 w-3.5" />
                          立即执行
                        </AsyncActionButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* DAG JSON 编辑器 */}
              <div className="space-y-2 rounded-xl border border-border bg-secondary/20 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="workflow-dag-editor" className="font-medium text-foreground">
                    工作流定义 JSON（DAG，上限 16 KiB）
                  </label>
                  {selectedWorkflowId && (
                    <span className="font-mono text-[11px] text-muted-foreground">当前：{selectedWorkflowId}</span>
                  )}
                </div>
                <textarea
                  id="workflow-dag-editor"
                  aria-label="工作流定义 JSON"
                  rows={7}
                  value={workflowDagText}
                  onChange={(e) => setWorkflowDagText(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background p-2.5 font-mono text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <AsyncActionButton
                    size="sm"
                    variant="outline"
                    disabled={!selectedWorkflowId}
                    pending={workflowOpMutation.isPending && workflowOpMutation.variables?.operation === 'approve'}
                    onClick={() => workflowOpMutation.mutate({ operation: 'approve' })}
                  >
                    批准当前版本
                  </AsyncActionButton>
                  <AsyncActionButton
                    size="sm"
                    variant="outline"
                    disabled={!selectedWorkflowId}
                    pending={workflowOpMutation.isPending && workflowOpMutation.variables?.operation === 'run'}
                    onClick={() => workflowOpMutation.mutate({ operation: 'run' })}
                  >
                    手动运行工作流
                  </AsyncActionButton>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!selectedWorkflowId}
                    onClick={() => void workflowRunsQuery.refetch()}
                  >
                    核对运行状态
                  </Button>
                  <AsyncActionButton
                    size="sm"
                    pending={workflowOpMutation.isPending && workflowOpMutation.variables?.operation === 'save'}
                    onClick={() => workflowOpMutation.mutate({ operation: 'save' })}
                  >
                    保存工作流
                  </AsyncActionButton>
                </div>
              </div>

              {selectedWorkflowId && (
                <div className="space-y-2 text-xs">
                  <div className="font-medium text-foreground">工作流运行记录</div>
                  {workflowRunsQuery.isLoading ? (
                    <LoadingSkeleton rows={2} cards={0} />
                  ) : !Array.isArray(workflowRunsQuery.data) || workflowRunsQuery.data.length === 0 ? (
                    <div className="rounded-lg border border-border bg-secondary/25 p-3 text-muted-foreground">
                      暂无工作流运行记录
                    </div>
                  ) : (
                    <div className="divide-y divide-border rounded-xl border border-border">
                      {(workflowRunsQuery.data as Array<{ id: string; state: string }>).map((r) => (
                        <div key={r.id} className="flex items-center justify-between gap-2 px-3.5 py-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono">{r.id.slice(0, 12)}…</span>
                            <Badge variant={r.state === 'succeeded' ? 'success' : r.state === 'failed' ? 'destructive' : 'secondary'}>
                              {r.state === 'pending'
                                ? '等待运行'
                                : r.state === 'running'
                                  ? '运行中'
                                  : r.state === 'succeeded'
                                    ? '已完成'
                                    : r.state === 'failed'
                                      ? '失败'
                                      : r.state === 'canceled'
                                        ? '已取消'
                                        : r.state}
                            </Badge>
                          </div>
                          {(r.state === 'pending' || r.state === 'running') && (
                            <AsyncActionButton
                              size="sm"
                              variant="outline"
                              pending={workflowOpMutation.isPending && workflowOpMutation.variables?.runId === r.id}
                              onClick={() => workflowOpMutation.mutate({ operation: 'cancel', runId: r.id })}
                            >
                              取消工作流
                            </AsyncActionButton>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 安装确认弹窗 */}
      <Dialog open={Boolean(installTarget)} onOpenChange={(o) => !o && setInstallTarget(null)}>
        <DialogContent className="max-w-[480px]">
          <DialogHeader>
            <DialogTitle>安装内置插件：{installTarget?.manifest.name || installTarget?.manifest.id}</DialogTitle>
            <DialogDescription>
              安装后将创建默认停用的独立实例，并自动跳转到实例详情页供您配置与启用。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2 text-xs text-muted-foreground">
            {installMutation.error && <ErrorState title="安装插件失败" error={installMutation.error} />}
            <p>{installTarget?.manifest.description}</p>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setInstallTarget(null)}>
              取消
            </Button>
            <AsyncActionButton
              size="sm"
              pending={installMutation.isPending}
              onClick={() => {
                if (installTarget) installMutation.mutate(installTarget)
              }}
            >
              确认安装
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 权限扩大待确认弹窗 */}
      <Dialog open={Boolean(reviewTarget)} onOpenChange={(o) => !o && setReviewTarget(null)}>
        <DialogContent className="max-w-[540px]">
          <DialogHeader>
            <DialogTitle>权限扩大待确认：{reviewTarget ? formatPluginInstanceLabel(reviewTarget) : ''}</DialogTitle>
            <DialogDescription>
              插件升级后申请了新的宿主权限，实例已暂停运行。请逐项核对以下权限变更后再决定是否重新启用。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="max-h-[55vh] space-y-3 overflow-y-auto text-xs">
            {confirmReviewMutation.error && (
              <ErrorState title="确认权限失败" error={confirmReviewMutation.error} />
            )}
            {reviewQuery.isLoading ? (
              <LoadingSkeleton rows={3} cards={0} />
            ) : reviewQuery.isError ? (
              <ErrorState title="读取权限变更详情失败" error={reviewQuery.error} />
            ) : (
              <div className="space-y-2">
                <div className="font-medium text-foreground">新增 / 需确认权限范围</div>
                <div className="space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                  {(reviewQuery.data?.added ?? []).map((scope, idx) => (
                    <div key={`${scope}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-foreground">{scope}</span>
                      {dangerousScope(scope) && <Badge variant="destructive">高危权限</Badge>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setReviewTarget(null)}>
              暂不启用
            </Button>
            <AsyncActionButton
              size="sm"
              pending={confirmReviewMutation.isPending}
              onClick={() => {
                if (reviewTarget) confirmReviewMutation.mutate(reviewTarget)
              }}
            >
              确认新权限并启用
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function PluginDetailPage({ id, pageKey }: { id: string; pageKey?: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [uninstallOpen, setUninstallOpen] = useState(false)
  const [configModel, setConfigModel] = useState<Record<string, unknown>>({})
  const [configDirty, setConfigDirty] = useState(false)
  const [lastRunOutput, setLastRunOutput] = useState<string>('')
  const [newApiKeyName, setNewApiKeyName] = useState('')
  const [createdApiKey, setCreatedApiKey] = useState<{ id?: string; key?: string; token?: string; name?: string } | null>(null)
  const [revokeKeyId, setRevokeKeyId] = useState('')

  const createApiKeyMutation = useMutation({
    mutationFn: () => createPluginApiKey(id, { name: newApiKeyName.trim() || '插件访问密钥' }),
    onSuccess: (res) => {
      setCreatedApiKey(res)
      setNewApiKeyName('')
      toast.success('已创建插件访问密钥（仅展示一次，请妥善保存）')
    },
  })

  const revokeApiKeyMutation = useMutation({
    mutationFn: (keyId: string) => revokePluginApiKey(id, keyId),
    onSuccess: () => {
      toast.success('已吊销该插件访问密钥')
      setRevokeKeyId('')
    },
  })

  const detailQuery = useQuery({
    queryKey: queryKeys.plugins.detail(id),
    queryFn: () => inspect(id),
    refetchInterval: (q) => {
      const i = q.state.data?.instance
      return i && i.desiredState === 'enabled' && i.state !== 'running' ? 800 : false
    },
  })

  const inst = detailQuery.data?.instance
  const label = inst ? formatPluginInstanceLabel(inst) : '插件实例'
  const enabled = inst ? isInstanceEnabled(inst) : false
  const workerReady = enabled && inst?.state === 'running'
  const pendingReview = inst ? isPermissionPending(inst) : false
  const fingerprint = detailQuery.data?.fingerprint
  const pluginForm = inst ? staticPluginForm(inst.pluginId) : null
  const configValidationError = inst ? validatePluginConfigForm(inst.pluginId, configModel) : ''

  useEffect(() => {
    if (!inst) return
    setConfigModel(buildPluginConfigModel(inst.pluginId, detailQuery.data?.config?.value))
    setConfigDirty(false)
  }, [inst?.id, inst?.pluginId, detailQuery.data?.config?.revision])

  const detailReviewQuery = useQuery({
    queryKey: ['plugins', 'review', id],
    queryFn: () => reviewPlan(id),
    enabled: Boolean(inst && pendingReview),
  })

  const runsQuery = useQuery({
    queryKey: ['plugins', 'runs', id],
    queryFn: () => listPluginRuns(id),
    enabled: Boolean(inst),
  })

  const toggleMutation = useMutation({
    mutationFn: (nextEnabled: boolean) =>
      operate({
        kind: nextEnabled ? 'enable' : 'disable',
        instanceId: id,
        expectedRevision: inst?.revision,
        fingerprint,
        confirm: true,
      }),
    onSuccess: (_data, nextEnabled) => {
      toast.success(nextEnabled ? '插件已启用' : '插件已停用')
      void queryClient.invalidateQueries({ queryKey: ['plugins'] })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '切换插件状态失败')
    },
  })

  const saveConfigMutation = useMutation({
    mutationFn: () =>
      operate({
        kind: 'configure',
        instanceId: id,
        config: configModel,
        expectedRevision: inst?.revision,
        fingerprint,
        confirm: true,
      }),
    onSuccess: () => {
      setConfigDirty(false)
      toast.success('插件配置已保存')
      void queryClient.invalidateQueries({ queryKey: queryKeys.plugins.detail(id) })
      void queryClient.invalidateQueries({ queryKey: ['plugins'] })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '保存插件配置失败')
    },
  })

  const confirmDetailReviewMutation = useMutation({
    mutationFn: () => {
      const plan = detailReviewQuery.data
      const allScopes = Array.from(
        new Set([...(plan?.approvedScopes ?? []), ...(plan?.added ?? [])]),
      )
      return operate({
        kind: 'review',
        instanceId: id,
        expectedRevision: inst?.revision,
        fingerprint: plan?.fingerprint ?? fingerprint,
        scopes: allScopes,
        confirm: true,
      })
    },
    onSuccess: () => {
      toast.success('已确认扩展权限，现在可重新启用插件')
      void queryClient.invalidateQueries({ queryKey: ['plugins'] })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '确认权限失败')
    },
  })

  const runExtensionMutation = useMutation({
    mutationFn: ({ kind, extId }: { kind: string; extId: string }) =>
      runPluginExtension(id, { kind, id: extId, confirm: true }),
    onSuccess: (res, vars) => {
      toast.success(`已提交手动执行（${vars.extId}）`)
      try {
        setLastRunOutput(JSON.stringify(res, null, 2))
      } catch {
        setLastRunOutput(String(res))
      }
      void queryClient.invalidateQueries({ queryKey: ['plugins', 'runs', id] })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '手动执行插件失败')
    },
  })

  // S1-08: 卸载成功后立即跳回 /plugins?tab=installed，不再调用 inspect(id) 触发 404
  const uninstallMutation = useMutation({
    mutationFn: () =>
      operate({
        kind: 'remove',
        instanceId: id,
        expectedRevision: inst?.revision,
        fingerprint,
        confirm: true,
      }),
    onSuccess: () => {
      setUninstallOpen(false)
      toast.success('插件已卸载')
      queryClient.removeQueries({ queryKey: queryKeys.plugins.detail(id) })
      void queryClient.invalidateQueries({ queryKey: ['plugins'] })
      void navigate({ to: '/plugins', search: { tab: 'installed' } as never, replace: true })
    },
  })

  const runnableExtensions = inst?.pluginId ? staticPluginRunnableExtensions(inst.pluginId) : []
  const permissions = inst?.metadata?.permissions ?? []

  return (
    <div className="space-y-5">
      <PageHeader
        title={label}
        description={pageKey ? `插件应用页面 · ${pageKey}` : '配置插件参数、审核权限、手动执行扩展与查看内置界面'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => void navigate({ to: '/plugins', search: { tab: 'installed' } as never })}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回插件列表
            </Button>
            {inst && (
              <>
                <AsyncActionButton
                  size="sm"
                  variant={enabled ? 'outline' : 'default'}
                  pending={toggleMutation.isPending}
                  onClick={() => toggleMutation.mutate(!enabled)}
                >
                  {enabled ? '停用插件' : '启用插件'}
                </AsyncActionButton>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-rose-600 dark:text-rose-400"
                  onClick={() => setUninstallOpen(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  卸载插件
                </Button>
              </>
            )}
          </div>
        }
      />

      {detailQuery.isLoading ? (
        <LoadingSkeleton rows={4} cards={1} />
      ) : detailQuery.isError ? (
        <ErrorState
          title="读取插件详情失败"
          error={detailQuery.error}
          onRetry={() => void detailQuery.refetch()}
        />
      ) : inst ? (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{label}</CardTitle>
                <Badge variant={statusBadge(inst).variant}>{statusBadge(inst).label}</Badge>
              </div>
              <CardDescription>{inst.metadata?.description || '内置编译 Go 插件'}</CardDescription>
            </CardHeader>
          </Card>

          {/* 1. 按内置 Schema 渲染配置表单并保存 */}
          <Card data-testid="plugin-config-card">
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>插件配置</CardTitle>
                <CardDescription>根据内置插件声明 Schema 渲染表单，保存后立即写入隔离配置。</CardDescription>
              </div>
              {pluginForm && (
                <AsyncActionButton
                  size="sm"
                  pending={saveConfigMutation.isPending}
                  disabled={!configDirty || Boolean(configValidationError)}
                  onClick={() => saveConfigMutation.mutate()}
                >
                  保存插件配置
                </AsyncActionButton>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {saveConfigMutation.error && (
                <ErrorState title="保存插件配置失败" error={saveConfigMutation.error} />
              )}
              {configValidationError && (
                <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  {configValidationError}
                </div>
              )}
              {pluginForm ? (
                <PluginConfigForm
                  nodes={pluginForm.content}
                  model={configModel}
                  onChange={(next) => {
                    setConfigModel(next)
                    setConfigDirty(true)
                  }}
                />
              ) : (
                <div className="text-xs text-muted-foreground">该插件暂未声明可编辑配置表单。</div>
              )}
            </CardContent>
          </Card>

          {/* 2. 权限面板（含权限扩大待确认） */}
          <Card data-testid="plugin-permissions-card">
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-primary" />
                  权限与隔离边界
                </CardTitle>
                <CardDescription>
                  仅在管理员确认权限后才可启用；插件升级新增权限时会自动停止实例等待复核。
                </CardDescription>
              </div>
              {pendingReview && (
                <AsyncActionButton
                  size="sm"
                  pending={confirmDetailReviewMutation.isPending}
                  onClick={() => confirmDetailReviewMutation.mutate()}
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  确认新权限并启用
                </AsyncActionButton>
              )}
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {pendingReview && (detailReviewQuery.data?.added ?? []).length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-1.5">
                  <div className="font-medium text-amber-800 dark:text-amber-300">本次版本新增权限（待确认）：</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(detailReviewQuery.data?.added ?? []).map((scope) => (
                      <Badge key={scope} variant="warning">
                        {scope}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              {permissions.length === 0 ? (
                <div className="text-muted-foreground">该插件未申请额外宿主权限。</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {permissions.map((p) => (
                    <Badge
                      key={p.scope}
                      variant={dangerousScope(p.scope) ? 'warning' : 'outline'}
                      title={p.scope}
                    >
                      {p.scope}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* 3. 手动执行插件扩展并展示结果 */}
          <Card data-testid="plugin-manual-run-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Play className="h-4 w-4 text-primary" />
                手动执行与运行记录
              </CardTitle>
              <CardDescription>
                直接调用已启用插件的命令或定时服务扩展（POST /api/v1/plugins/{'{id}'}/run），并查看返回结果。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {runExtensionMutation.error && (
                <ErrorState title="手动执行失败" error={runExtensionMutation.error} />
              )}
              {runnableExtensions.length === 0 ? (
                <div className="text-muted-foreground">该插件未声明可手动触发的命令或服务扩展。</div>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {runnableExtensions.map((ext) => (
                    <div key={`${ext.kind}:${ext.id}`} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">{ext.id}</span>
                          <Badge variant="outline">
                            {ext.kind === 'command' ? '命令' : ext.kind === 'service' ? '服务' : ext.kind === 'action' ? '动作' : ext.kind}
                          </Badge>
                        </div>
                      </div>
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        disabled={!workerReady}
                        title={
                          !enabled
                            ? '请先启用插件后再手动执行'
                            : !workerReady
                              ? '插件进程正在启动，请稍候…'
                              : undefined
                        }
                        pending={
                          runExtensionMutation.isPending &&
                          runExtensionMutation.variables?.extId === ext.id
                        }
                        onClick={() => runExtensionMutation.mutate({ kind: ext.kind, extId: ext.id })}
                      >
                        <Play className="h-3.5 w-3.5" />
                        立即执行
                      </AsyncActionButton>
                    </div>
                  ))}
                </div>
              )}
              {lastRunOutput && (
                <div data-testid="plugin-run-output" className="space-y-1">
                  <div className="font-medium text-foreground">最近一次手动执行响应：</div>
                  <pre className="max-h-44 overflow-auto rounded-lg bg-secondary/50 p-2.5 font-mono text-[11px] text-foreground">
                    {lastRunOutput}
                  </pre>
                </div>
              )}
              {(runsQuery.data ?? []).length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-medium text-foreground">历史运行记录</div>
                  <div className="divide-y divide-border rounded-xl border border-border">
                    {(runsQuery.data ?? []).slice(0, 5).map((run) => (
                      <div key={run.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <span className="font-mono text-[11px] text-foreground">{run.handler || run.operationName || run.id}</span>
                        <Badge
                          variant={
                            run.state === 'succeeded'
                              ? 'success'
                              : run.state === 'failed'
                                ? 'destructive'
                                : 'secondary'
                          }
                        >
                          {run.state === 'pending' || !run.state
                            ? '排队中'
                            : run.state === 'running'
                              ? '执行中'
                              : run.state === 'succeeded'
                                ? '已完成'
                                : run.state === 'failed'
                                  ? '执行失败'
                                  : run.state === 'canceled'
                                    ? '已取消'
                                    : run.state === 'unknown'
                                      ? '未知状态'
                                      : run.state}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card data-testid="plugin-api-keys-card">
            <CardHeader>
              <CardTitle>插件访问密钥（API Key）</CardTitle>
              <CardDescription>为该插件实例签发受控外部访问密钥，或按密钥标识立即吊销。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  aria-label="新插件密钥名称"
                  value={newApiKeyName}
                  onChange={(e) => setNewApiKeyName(e.target.value)}
                  placeholder="密钥备注名（如 webhook-client）"
                />
                <AsyncActionButton
                  size="sm"
                  pending={createApiKeyMutation.isPending}
                  onClick={() => createApiKeyMutation.mutate()}
                >
                  创建密钥
                </AsyncActionButton>
              </div>
              {createdApiKey && (createdApiKey.token || createdApiKey.key) && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 font-mono text-[11px] break-all">
                  新签发密钥（仅显示一次）：{createdApiKey.token || createdApiKey.key}
                  {createdApiKey.id ? `（ID：${createdApiKey.id}）` : ''}
                </div>
              )}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  aria-label="待吊销密钥标识"
                  value={revokeKeyId}
                  onChange={(e) => setRevokeKeyId(e.target.value)}
                  placeholder="输入密钥 ID 执行吊销"
                />
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  disabled={!revokeKeyId.trim()}
                  pending={revokeApiKeyMutation.isPending}
                  onClick={() => revokeApiKeyMutation.mutate(revokeKeyId.trim())}
                >
                  吊销密钥
                </AsyncActionButton>
              </div>
            </CardContent>
          </Card>

          {hasTrustedReactUI(inst.pluginId) && (
            <Card>
              <CardHeader>
                <CardTitle>插件扩展界面（React 共享运行时）</CardTitle>
                <CardDescription>在构建期打包的本机可信 ESM 模块，隔离执行且无任何远程 UI 加载。</CardDescription>
              </CardHeader>
              <CardContent>
                <PluginSurface pluginId={inst.pluginId} instanceId={inst.id} pageKey={pageKey} />
              </CardContent>
            </Card>
          )}
        </div>
      ) : null}

      <ConfirmDialog
        open={uninstallOpen}
        onOpenChange={setUninstallOpen}
        title="确认卸载插件？"
        description={`卸载「${label}」将移除该插件实例及其隔离运行配置。`}
        confirmLabel="确认卸载"
        destructive
        pending={uninstallMutation.isPending}
        onConfirm={() => uninstallMutation.mutate()}
      />
    </div>
  )
}
