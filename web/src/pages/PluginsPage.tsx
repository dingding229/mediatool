import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  ArrowLeft,
  Download,
  Puzzle,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import {
  catalog,
  dangerousScope,
  formatPluginInstanceLabel,
  inspect,
  instances,
  operate,
  reviewPlan,
  type PluginDefinition,
  type PluginInstance,
} from '@/api/plugins'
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
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/sonner'
import { hasTrustedReactUI } from '@/plugins/esm'
import { PluginSurface } from '@/plugins/PluginSurface'
import { useTabSearch } from '@/router/use-tab-search'

type PluginsTab = 'installed' | 'catalog'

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
  const { activeTab: tab, setTab } = useTabSearch('installed', ['installed', 'catalog'])

  // S1-33: 服务端 q 检索
  const [installedQ, setInstalledQ] = useState('')
  const [catalogQ, setCatalogQ] = useState('')
  const [reviewTarget, setReviewTarget] = useState<PluginInstance | null>(null)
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
    mutationFn: ({ inst, nextEnabled }: { inst: PluginInstance; nextEnabled: boolean }) =>
      operate({
        kind: nextEnabled ? 'enable' : 'disable',
        instanceId: inst.id,
        expectedRevision: inst.revision,
        confirm: true,
      }),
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
        kind: 'enable',
        instanceId: inst.id,
        expectedRevision: inst.revision,
        fingerprint: plan?.fingerprint,
        scopes: allScopes,
        confirm: true,
      })
    },
    onSuccess: () => {
      toast.success('已确认新权限并重新启用插件')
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

  const detailQuery = useQuery({
    queryKey: queryKeys.plugins.detail(id),
    queryFn: () => inspect(id),
  })

  const inst = detailQuery.data?.instance
  const label = inst ? formatPluginInstanceLabel(inst) : '插件实例'
  const enabled = inst ? isInstanceEnabled(inst) : false
  const fingerprint = (detailQuery.data as { fingerprint?: string } | undefined)?.fingerprint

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

  return (
    <div className="space-y-5">
      <PageHeader
        title={label}
        description={pageKey ? `插件应用页面 · ${pageKey}` : '查看插件运行状态、React 界面与实例操作'}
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
