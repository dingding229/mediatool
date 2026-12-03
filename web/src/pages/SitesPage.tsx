import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  Download,
  Globe,
  Plus,
  RefreshCw,
  Settings2,
  Ticket,
  Trash2,
} from 'lucide-react'
import {
  createSiteAccount,
  deleteSiteAccount,
  extractSiteAccountSettings,
  getSiteMetrics,
  listLoadedSiteDefinitions,
  listPtTemplates,
  listSiteAccounts,
  loadPtTemplates,
  mapPtTemplates,
  mapSiteMetricRecord,
  syncSiteMetrics,
  testSiteAccount,
  updateSiteAccount,
  type SiteAccountView,
  type SiteMetricsCardView,
} from '@/api/sites'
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
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/sonner'
import { useTabSearch } from '@/router/use-tab-search'

type SitesTab = 'accounts' | 'templates'

function formatSiteBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes === 0) return '0 B'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 2)} ${units[i]}`
}

function formatSiteNumber(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—'
  return Number.isInteger(val) ? String(val) : val.toFixed(digits)
}

function formatCollectedAt(iso: string | null | undefined): string {
  if (!iso) return '尚未获取'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function SitesPage() {
  const queryClient = useQueryClient()
  const { activeTab: tab, setTab } = useTabSearch('accounts', ['accounts', 'templates'])

  // 账号表单状态
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<SiteAccountView | null>(null)
  const [siteId, setSiteId] = useState('')
  const [accountName, setAccountName] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [cookie, setCookie] = useState('')
  const [userAgent, setUserAgent] = useState('')
  const [rssUrl, setRssUrl] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<SiteAccountView | null>(null)

  // 模板选择状态（AGENTS.md: 仅在管理员选择后加载，不暴露来源/提交/版本选择器）
  const [templateSearch, setTemplateSearch] = useState('')
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([])
  const [justLoadedCount, setJustLoadedCount] = useState(0)

  const accountsQuery = useQuery({
    queryKey: queryKeys.sites.accounts,
    queryFn: listSiteAccounts,
  })

  const definitionsQuery = useQuery({
    queryKey: queryKeys.sites.definitions,
    queryFn: listLoadedSiteDefinitions,
  })

  const templatesQuery = useQuery({
    queryKey: queryKeys.sites.templates,
    queryFn: listPtTemplates,
    enabled: tab === 'templates',
  })

  const metricsQuery = useQuery({
    queryKey: queryKeys.sites.metrics,
    queryFn: getSiteMetrics,
    enabled: tab === 'accounts',
  })

  const loadedDefs = definitionsQuery.data ?? []
  const accounts = accountsQuery.data ?? []
  const metricsByAccountId = useMemo(() => {
    const map = new Map<string, SiteMetricsCardView>()
    for (const rec of metricsQuery.data ?? []) {
      map.set(rec.accountId, mapSiteMetricRecord(rec))
    }
    return map
  }, [metricsQuery.data])

  const templateItems = useMemo(() => {
    const raw = mapPtTemplates(templatesQuery.data)
    const q = templateSearch.trim().toLowerCase()
    if (!q) return raw
    return raw.filter(
      (t) =>
        t.id.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.domain.toLowerCase().includes(q),
    )
  }, [templatesQuery.data, templateSearch])

  const openCreateAccount = () => {
    setEditing(null)
    setSiteId(loadedDefs[0]?.id ?? '')
    setAccountName('')
    setEnabled(true)
    setCookie('')
    setUserAgent('')
    setRssUrl('')
    setEditorOpen(true)
  }

  const openEditAccount = (acc: SiteAccountView) => {
    const s = extractSiteAccountSettings(acc)
    setEditing(acc)
    setSiteId(s.siteId)
    setAccountName(acc.name)
    setEnabled(acc.enabled)
    setCookie('')
    setUserAgent(s.userAgent)
    setRssUrl(s.rssUrl)
    setEditorOpen(true)
  }

  const saveAccountMutation = useMutation({
    mutationFn: async () => {
      const settings: Record<string, string> = { siteId }
      if (userAgent.trim()) settings.userAgent = userAgent.trim()
      if (rssUrl.trim()) settings.rssUrl = rssUrl.trim()
      const secrets: Record<string, string> = {}
      if (cookie.trim()) secrets.cookie = cookie.trim()

      if (editing) {
        return updateSiteAccount(editing.id, {
          kind: 'ptsite',
          name: accountName.trim() || siteId,
          enabled,
          settings,
          secrets,
          revision: editing.revision,
        })
      }
      return createSiteAccount({
        kind: 'ptsite',
        name: accountName.trim() || siteId,
        enabled,
        settings,
        secrets,
      })
    },
    onSuccess: () => {
      toast.success(editing ? '站点账号已更新' : '站点账号已添加')
      setEditorOpen(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.accounts })
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.summary })
    },
  })

  // S1-07: 停用/启用 PT 账号走纯 mutation，不要求停用前联网探活，绝不锁页
  const toggleAccountMutation = useMutation({
    mutationFn: ({ acc, nextEnabled }: { acc: SiteAccountView; nextEnabled: boolean }) =>
      updateSiteAccount(acc.id, {
        kind: 'ptsite',
        name: acc.name,
        enabled: nextEnabled,
        settings: acc.settings ?? {},
        secrets: {},
        revision: acc.revision,
      }),
    onSuccess: (_data, vars) => {
      toast.success(vars.nextEnabled ? `已启用「${vars.acc.name}」` : `已停用「${vars.acc.name}」`)
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.accounts })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '切换站点状态失败')
    },
  })

  const deleteAccountMutation = useMutation({
    mutationFn: (acc: SiteAccountView) => deleteSiteAccount(acc.id),
    onSuccess: () => {
      toast.success('站点账号已删除')
      setDeleteTarget(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.accounts })
    },
  })

  const testAccountMutation = useMutation({
    mutationFn: (id: string) => testSiteAccount(id),
    onSuccess: (res) => {
      if (res.passed) {
        toast.success(res.message || '站点连通与登录状态验证通过')
      } else {
        toast.error(res.message || '站点验证未通过，请检查 Cookie、代理或站点状态')
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.accounts })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '站点测试请求失败')
    },
  })

  const syncMetricsMutation = useMutation({
    mutationFn: (accountId?: string) => syncSiteMetrics(accountId),
    onSuccess: () => {
      toast.success('已发起站点指标采集')
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.metrics })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '站点指标采集失败')
    },
  })

  const loadTemplatesMutation = useMutation({
    mutationFn: (ids: string[]) => loadPtTemplates({ ids }),
    onSuccess: (_data, ids) => {
      toast.success(`已加载 ${ids.length} 个内置站点模板`)
      setJustLoadedCount(ids.length)
      setSelectedTemplateIds([])
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.definitions })
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.templates })
    },
  })

  const toggleSelectTemplate = (id: string) => {
    setSelectedTemplateIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="站点"
        description="管理 PT 站点账号、指标采集与内置站点模板"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {tab === 'accounts' && (
              <>
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  pending={syncMetricsMutation.isPending}
                  onClick={() => syncMetricsMutation.mutate(undefined)}
                  disabled={accounts.filter((a) => a.enabled).length === 0}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  采集全部已启用站点
                </AsyncActionButton>
                <Button size="sm" onClick={openCreateAccount}>
                  <Plus className="h-3.5 w-3.5" />
                  添加站点账号
                </Button>
              </>
            )}
          </div>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as SitesTab)}>
        <TabsList>
          <TabsTrigger value="accounts">站点账号（{accounts.length}）</TabsTrigger>
          <TabsTrigger value="templates">站点模板（已加载 {loadedDefs.length}）</TabsTrigger>
        </TabsList>

        <TabsContent value="accounts" className="space-y-4">
          {accountsQuery.isLoading ? (
            <LoadingSkeleton rows={4} cards={2} />
          ) : accountsQuery.isError ? (
            <ErrorState
              title="站点账号加载失败"
              error={accountsQuery.error}
              onRetry={() => void accountsQuery.refetch()}
            />
          ) : accounts.length === 0 ? (
            <EmptyState
              icon={Ticket}
              title="尚未添加任何 PT 站点账号"
              description={
                loadedDefs.length === 0
                  ? '请先在「站点模板」中选择并加载您使用的内置站点模板，再添加对应站点账号。'
                  : `已加载 ${loadedDefs.length} 个站点模板，现在可以添加您的第一个站点账号。`
              }
              actionLabel={loadedDefs.length === 0 ? '前往加载站点模板' : '添加站点账号'}
              onAction={() => (loadedDefs.length === 0 ? setTab('templates') : openCreateAccount())}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
              {accounts.map((acc) => {
                const sid = extractSiteAccountSettings(acc).siteId
                const metric = metricsByAccountId.get(acc.id)
                return (
                  <Card key={acc.id} data-testid="site-account-card">
                    <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="truncate">{acc.name}</CardTitle>
                          <Badge variant={acc.enabled ? 'success' : 'secondary'}>
                            {acc.enabled ? '已启用' : '已停用'}
                          </Badge>
                          {sid && <Badge variant="outline">{sid}</Badge>}
                          {metric?.level && <Badge variant="secondary">{metric.level}</Badge>}
                          {metric?.stale && <Badge variant="warning">待更新</Badge>}
                        </div>
                        {acc.lastCheckMessage && (
                          <CardDescription className="line-clamp-2 text-xs">
                            {acc.lastCheckMessage}
                          </CardDescription>
                        )}
                      </div>
                      <Switch
                        aria-label={`切换 ${acc.name} 启停`}
                        checked={acc.enabled}
                        disabled={toggleAccountMutation.isPending}
                        onCheckedChange={(checked) =>
                          toggleAccountMutation.mutate({ acc, nextEnabled: checked })
                        }
                      />
                    </CardHeader>
                    <CardContent className="space-y-3 pt-0">
                      {metric && metric.synced ? (
                        <div className="space-y-2 rounded-xl border border-border bg-secondary/35 p-3">
                          <div className="grid grid-cols-3 gap-2 text-xs sm:grid-cols-5">
                            <div>
                              <div className="text-[11px] text-muted-foreground">上传</div>
                              <div className="font-medium tabular-nums text-foreground">
                                {formatSiteBytes(metric.uploaded)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-muted-foreground">下载</div>
                              <div className="font-medium tabular-nums text-foreground">
                                {formatSiteBytes(metric.downloaded)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-muted-foreground">分享率</div>
                              <div className="font-medium tabular-nums text-foreground">
                                {formatSiteNumber(metric.ratio, 2)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-muted-foreground">魔力/积分</div>
                              <div className="font-medium tabular-nums text-foreground">
                                {formatSiteNumber(metric.bonus, 1)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-muted-foreground">做种</div>
                              <div className="font-medium tabular-nums text-foreground">
                                {metric.seeding !== null ? `${metric.seeding} 项` : '—'}
                                {metric.seedingBytes !== null ? ` · ${formatSiteBytes(metric.seedingBytes)}` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span>
                              {metric.username ? `账号：${metric.username} · ` : ''}
                              最后刷新：{formatCollectedAt(metric.collectedAt)}
                            </span>
                            {metric.state === 'failed' && metric.message && (
                              <span className="text-rose-600 dark:text-rose-400">{metric.message}</span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border bg-secondary/20 px-3 py-2.5 text-xs text-muted-foreground">
                          <span>
                            尚未获取站点数据
                            {metric?.state === 'failed' && metric.message ? `（${metric.message}）` : ''}
                          </span>
                          {acc.enabled && (
                            <button
                              type="button"
                              disabled={syncMetricsMutation.isPending}
                              onClick={() => syncMetricsMutation.mutate(acc.id)}
                              className="font-medium text-primary hover:underline disabled:opacity-50 cursor-pointer"
                            >
                              立即获取
                            </button>
                          )}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" variant="outline" onClick={() => openEditAccount(acc)}>
                          <Settings2 className="h-3.5 w-3.5" />
                          编辑
                        </Button>
                        <AsyncActionButton
                          size="sm"
                          variant="outline"
                          pending={testAccountMutation.isPending && testAccountMutation.variables === acc.id}
                          disabled={!acc.enabled}
                          title={!acc.enabled ? '启用账号后可测试连通性' : undefined}
                          onClick={() => testAccountMutation.mutate(acc.id)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          测试连接
                        </AsyncActionButton>
                        {/* S1-19: 停用账号明确禁用「采集此站点」 */}
                        <AsyncActionButton
                          size="sm"
                          variant="outline"
                          pending={syncMetricsMutation.isPending && syncMetricsMutation.variables === acc.id}
                          disabled={!acc.enabled}
                          title={!acc.enabled ? '已停用账号不可采集指标' : undefined}
                          onClick={() => syncMetricsMutation.mutate(acc.id)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          采集此站点
                        </AsyncActionButton>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-rose-600 dark:text-rose-400"
                        onClick={() => setDeleteTarget(acc)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除
                      </Button>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}

          {metricsQuery.data && (
            <Card>
              <CardHeader>
                <CardTitle>站点指标概览</CardTitle>
                <CardDescription>最近一次采集的账号上传、下载与分享率汇总</CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                当前已加载 {loadedDefs.length} 个站点模板，已配置 {accounts.length} 个站点账号。
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="templates" className="space-y-4">
          {justLoadedCount > 0 && (
            <Card className="border-emerald-500/30 bg-emerald-500/5">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  已成功加载 {justLoadedCount} 个内置站点模板，现在可以直接添加站点账号。
                </span>
                <Button
                  size="sm"
                  onClick={() => {
                    setTab('accounts')
                    openCreateAccount()
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  立即添加站点账号
                </Button>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>内置站点模板目录</CardTitle>
                <CardDescription>
                  仅在管理员勾选并确认后加载对应内置模板，已加载模板将自动随版本刷新并保留现有账号凭据。
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="筛选站点模板"
                  value={templateSearch}
                  onChange={(e) => setTemplateSearch(e.target.value)}
                  placeholder="搜索模板名称或域名"
                  className="h-8 w-48 text-xs"
                />
                <AsyncActionButton
                  size="sm"
                  pending={loadTemplatesMutation.isPending}
                  disabled={selectedTemplateIds.length === 0}
                  onClick={() => loadTemplatesMutation.mutate(selectedTemplateIds)}
                >
                  <Download className="h-3.5 w-3.5" />
                  加载所选模板（{selectedTemplateIds.length}）
                </AsyncActionButton>
              </div>
            </CardHeader>
            <CardContent>
              {templatesQuery.isLoading ? (
                <LoadingSkeleton rows={5} cards={0} />
              ) : templatesQuery.isError ? (
                <ErrorState
                  title="站点模板目录加载失败"
                  error={templatesQuery.error}
                  onRetry={() => void templatesQuery.refetch()}
                />
              ) : templateItems.length === 0 ? (
                <EmptyState icon={Globe} title="未匹配到内置站点模板" description="请尝试更改关键词后重新筛选。" />
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {templateItems.map((tpl) => {
                    const checked = selectedTemplateIds.includes(tpl.id)
                    return (
                      <label
                        key={tpl.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-3 text-xs transition-colors ${
                          checked
                            ? 'border-primary bg-[var(--accent-soft)]'
                            : 'border-border bg-card hover:bg-secondary/50'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectTemplate(tpl.id)}
                            className="h-4 w-4 accent-[var(--accent)]"
                          />
                          <div className="min-w-0">
                            <div className="truncate font-medium text-foreground">{tpl.name || tpl.id}</div>
                            {tpl.domain && (
                              <div className="truncate text-[11px] text-muted-foreground">{tpl.domain}</div>
                            )}
                          </div>
                        </div>
                        {tpl.loaded && <Badge variant="success">已加载</Badge>}
                      </label>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 添加 / 编辑站点账号弹窗（S1-18: 无已加载模板时引导前往加载；DialogBody 限高滚动 + 固定 Footer） */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-w-[520px]">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑站点账号' : '添加站点账号'}</DialogTitle>
            <DialogDescription>
              凭据仅在本机数据库加密保存；停用账号时不会要求远端 Cookie 探活。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="max-h-[60vh] space-y-3.5 overflow-y-auto">
            {saveAccountMutation.error && (
              <ErrorState title="保存站点账号失败" error={saveAccountMutation.error} />
            )}

            {loadedDefs.length === 0 && !editing ? (
              <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs">
                <div className="font-medium text-foreground">当前尚未加载任何内置站点模板</div>
                <p className="text-muted-foreground">
                  为避免全量载入无关站点定义，请先在「站点模板」中勾选并加载您要使用的 PT 站点模板。
                </p>
                <Button
                  size="sm"
                  onClick={() => {
                    setEditorOpen(false)
                    setTab('templates')
                  }}
                >
                  前往加载站点模板
                </Button>
              </div>
            ) : (
              <>
                <div className="space-y-1">
                  <label htmlFor="site-template-select" className="text-xs font-medium text-muted-foreground">
                    站点模板
                  </label>
                  <Select value={siteId} onValueChange={setSiteId} disabled={Boolean(editing)}>
                    <SelectTrigger id="site-template-select" aria-label="选择站点模板">
                      <SelectValue placeholder="请选择已加载的站点模板" />
                    </SelectTrigger>
                    <SelectContent>
                      {loadedDefs.map((def) => (
                        <SelectItem key={def.id} value={def.id}>
                          {def.name || def.id}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="site-account-name" className="text-xs font-medium text-muted-foreground">
                    账号显示名称
                  </label>
                  <Input
                    id="site-account-name"
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="如 主力 PT 站"
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5">
                  <div>
                    <div className="text-xs font-medium text-foreground">启用该站点账号</div>
                    <div className="text-[11px] text-muted-foreground">停用后不参与搜索、订阅与指标采集</div>
                  </div>
                  <Switch aria-label="启用站点账号" checked={enabled} onCheckedChange={setEnabled} />
                </div>

                <div className="space-y-1">
                  <label htmlFor="site-cookie" className="text-xs font-medium text-muted-foreground">
                    Cookie{editing ? '（留空保持已保存凭据）' : ''}
                  </label>
                  <Input
                    id="site-cookie"
                    type="password"
                    value={cookie}
                    onChange={(e) => setCookie(e.target.value)}
                    placeholder="填写站点 Cookie"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="site-ua" className="text-xs font-medium text-muted-foreground">
                    User-Agent（可选）
                  </label>
                  <Input
                    id="site-ua"
                    value={userAgent}
                    onChange={(e) => setUserAgent(e.target.value)}
                    placeholder="留空使用默认浏览器 UA"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="site-rss" className="text-xs font-medium text-muted-foreground">
                    RSS 订阅地址（可选）
                  </label>
                  <Input
                    id="site-rss"
                    value={rssUrl}
                    onChange={(e) => setRssUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </div>
              </>
            )}
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setEditorOpen(false)}>
              取消
            </Button>
            {(loadedDefs.length > 0 || editing) && (
              <AsyncActionButton
                size="sm"
                pending={saveAccountMutation.isPending}
                disabled={!siteId}
                onClick={() => saveAccountMutation.mutate()}
              >
                保存账号
              </AsyncActionButton>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="确认删除站点账号？"
        description={`删除「${deleteTarget?.name ?? ''}」后，其加密凭据与历史采集记录将一并清理。`}
        confirmLabel="确认删除"
        destructive
        pending={deleteAccountMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteAccountMutation.mutate(deleteTarget)
        }}
      />
    </div>
  )
}
