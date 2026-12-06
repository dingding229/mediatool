import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  Clock,
  Download,
  Globe,
  KeyRound,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Settings2,
  Ticket,
  Trash2,
} from 'lucide-react'
import { revealConnectionSecrets } from '@/api/connections'
import {
  aggregateSiteMetrics,
  buildPtSiteAccountPayload,
  createSiteAccount,
  deleteSiteAccount,
  extractSiteAccountSettings,
  getPtBrowserUA,
  getSiteMetrics,
  getSiteMetricsSchedule,
  listLoadedSiteDefinitions,
  listPtTemplates,
  listSiteAccounts,
  loadPtTemplates,
  mapPtTemplates,
  mapSiteMetricRecord,
  saveSiteMetricsSchedule,
  siteStatusMeta,
  syncSiteMetrics,
  testSiteAccount,
  updateSiteAccount,
  type SiteAccountView,
  type SiteMetricsCardView,
} from '@/api/sites'
import { queryKeys } from '@/api/query-client'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { CronScheduleField } from '@/components/common/CronScheduleField'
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
  const frac = Number.isInteger(val) ? 0 : digits
  return val.toLocaleString('en-US', {
    minimumFractionDigits: frac,
    maximumFractionDigits: frac,
  })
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
  const [siteUserId, setSiteUserId] = useState('')
  const [passkey, setPasskey] = useState('')
  const [loadingSecrets, setLoadingSecrets] = useState(false)
  const [focusCookieOnOpen, setFocusCookieOnOpen] = useState(false)
  const [accountSearch, setAccountSearch] = useState('')
  const cookieInputRef = useRef<HTMLTextAreaElement | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SiteAccountView | null>(null)

  // 模板选择状态（AGENTS.md: 仅在管理员选择后加载，不暴露来源/提交/版本选择器）
  const [templateSearch, setTemplateSearch] = useState('')
  const [templatePage, setTemplatePage] = useState(1)
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([])
  const [justLoadedCount, setJustLoadedCount] = useState(0)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [detailAccount, setDetailAccount] = useState<SiteAccountView | null>(null)
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({})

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

  // S11: 站点指标定时采集计划
  const [scheduleEnabled, setScheduleEnabled] = useState(false)
  const [scheduleCron, setScheduleCron] = useState('0 */6 * * *')
  const [scheduleCronValid, setScheduleCronValid] = useState(true)

  const metricsScheduleQuery = useQuery({
    queryKey: queryKeys.sites.schedule,
    queryFn: getSiteMetricsSchedule,
    enabled: tab === 'accounts',
  })

  useEffect(() => {
    const cfg = metricsScheduleQuery.data
    if (!cfg) return
    setScheduleEnabled(Boolean(cfg.enabled))
    if (cfg.cron) setScheduleCron(cfg.cron)
  }, [metricsScheduleQuery.data])

  const saveScheduleMutation = useMutation({
    mutationFn: () =>
      saveSiteMetricsSchedule({
        enabled: scheduleEnabled,
        cron: scheduleCron.trim(),
        revision: metricsScheduleQuery.data?.revision ?? 0,
      }),
    onSuccess: (saved) => {
      toast.success('站点指标定时采集计划已保存')
      queryClient.setQueryData(queryKeys.sites.schedule, saved)
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.schedule })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '保存站点指标定时采集计划失败')
    },
  })

  const loadedDefs = definitionsQuery.data ?? []
  const accounts = accountsQuery.data ?? []
  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase()
    if (!q) return accounts
    return accounts.filter((acc) => {
      const sid = extractSiteAccountSettings(acc).siteId
      return acc.name.toLowerCase().includes(q) || sid.toLowerCase().includes(q)
    })
  }, [accounts, accountSearch])
  const metricsByAccountId = useMemo(() => {
    const map = new Map<string, SiteMetricsCardView>()
    for (const rec of metricsQuery.data ?? []) {
      map.set(rec.accountId, mapSiteMetricRecord(rec))
    }
    return map
  }, [metricsQuery.data])

  const metricsSummary = useMemo(
    () => aggregateSiteMetrics(Array.from(metricsByAccountId.values())),
    [metricsByAccountId],
  )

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

  useEffect(() => {
    if (!editorOpen) {
      setCookie('')
      setRssUrl('')
      setPasskey('')
      setFocusCookieOnOpen(false)
      return
    }
    if (focusCookieOnOpen) {
      const timer = window.setTimeout(() => {
        cookieInputRef.current?.focus()
        cookieInputRef.current?.select()
      }, 60)
      return () => window.clearTimeout(timer)
    }
  }, [editorOpen, focusCookieOnOpen])

  const openCreateAccount = () => {
    setEditing(null)
    setSiteId(loadedDefs[0]?.id ?? '')
    setAccountName('')
    setEnabled(true)
    setCookie('')
    setUserAgent(typeof navigator !== 'undefined' ? navigator.userAgent : '')
    setRssUrl('')
    setSiteUserId('')
    setPasskey('')
    setFocusCookieOnOpen(false)
    setEditorOpen(true)
  }

  const openEditAccount = (acc: SiteAccountView, opts?: { focusCookie?: boolean }) => {
    const s = extractSiteAccountSettings(acc)
    setEditing(acc)
    setSiteId(s.siteId)
    setAccountName(acc.name)
    setEnabled(acc.enabled)
    setCookie('')
    setUserAgent(s.userAgent)
    setRssUrl(s.rssUrl)
    setSiteUserId(s.userId)
    setPasskey('')
    setFocusCookieOnOpen(Boolean(opts?.focusCookie))
    setEditorOpen(true)
    setLoadingSecrets(true)
    void revealConnectionSecrets(acc.id, acc.revision, ['cookie', 'rssUrl', 'passkey'])
      .then((vals) => {
        if (typeof vals.cookie === 'string') setCookie(vals.cookie)
        if (typeof vals.rssUrl === 'string' && vals.rssUrl) setRssUrl(vals.rssUrl)
        if (typeof vals.passkey === 'string') setPasskey(vals.passkey)
      })
      .catch(() => {
        // 凭据尚未设置或暂不可读取时保持空输入框，允许直接填写新值覆盖
      })
      .finally(() => {
        setLoadingSecrets(false)
      })
  }

  const fillBrowserUAMutation = useMutation({
    mutationFn: () => getPtBrowserUA(),
    onSuccess: (ua) => {
      if (ua) {
        setUserAgent(ua)
        toast.success('已填入当前浏览器 User-Agent')
      }
    },
    onError: () => {
      if (typeof navigator !== 'undefined' && navigator.userAgent) {
        setUserAgent(navigator.userAgent)
        toast.success('已填入当前浏览器 User-Agent')
      }
    },
  })

  const saveAccountMutation = useMutation({
    mutationFn: async () => {
      const payload = buildPtSiteAccountPayload({
        siteId,
        name: accountName,
        enabled,
        userAgent,
        cookie,
        rssUrl,
        userId: siteUserId,
        passkey,
        editing,
      })
      if (editing) {
        return updateSiteAccount(editing.id, payload)
      }
      return createSiteAccount(payload)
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
            <div className="space-y-3">
              {/* 顶部汇总条：紧凑一行展示总上传、总下载、总做种、站点健康度 */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-border bg-card px-3.5 py-2.5">
                  <div className="text-[11px] text-muted-foreground">站点状态</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {accounts.filter((a) => a.enabled).length} 启用 / {accounts.length} 共计
                    {metricsSummary.failedCount > 0 && (
                      <span className="ml-1.5 text-xs font-normal text-rose-600 dark:text-rose-400">
                        · {metricsSummary.failedCount} 异常
                      </span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-card px-3.5 py-2.5">
                  <div className="text-[11px] text-muted-foreground">合计上传</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {formatSiteBytes(metricsSummary.totalUploaded)}
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-card px-3.5 py-2.5">
                  <div className="text-[11px] text-muted-foreground">合计下载</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {formatSiteBytes(metricsSummary.totalDownloaded)}
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-card px-3.5 py-2.5">
                  <div className="text-[11px] text-muted-foreground">合计做种</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {metricsSummary.totalSeeding} 项 · {formatSiteBytes(metricsSummary.totalSeedingBytes)}
                  </div>
                </div>
              </div>

              {/* 账号筛选条 */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Input
                  aria-label="筛选站点账号"
                  value={accountSearch}
                  onChange={(e) => setAccountSearch(e.target.value)}
                  placeholder="搜索站点名称或标识..."
                  className="h-8 w-56 text-xs"
                />
                {accountSearch.trim() && (
                  <span className="text-xs text-muted-foreground">
                    已筛选 {filteredAccounts.length} / {accounts.length} 个站点
                  </span>
                )}
              </div>

              {/* 桌面端：紧凑表格 + 右侧 sticky 操作列，1280/1440/1920 下编辑与更新 Cookie 按钮始终可见 */}
              <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
                <table data-testid="site-account-table" className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-secondary/40 text-[11px] font-medium text-muted-foreground">
                      <th className="px-3 py-2.5">站点</th>
                      <th className="px-3 py-2.5">状态</th>
                      <th className="px-2.5 py-2.5 text-right">上传</th>
                      <th className="px-2.5 py-2.5 text-right">下载</th>
                      <th className="px-2.5 py-2.5 text-right">分享率</th>
                      <th className="px-2.5 py-2.5 text-right">魔力/积分</th>
                      <th className="px-2.5 py-2.5 text-right">做种</th>
                      <th className="hidden px-2.5 py-2.5 xl:table-cell">等级</th>
                      <th className="hidden px-2.5 py-2.5 2xl:table-cell">最后刷新</th>
                      <th className="sticky right-0 z-10 bg-card px-3 py-2.5 text-right shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]">
                        操作
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredAccounts.map((acc) => {
                      const sid = extractSiteAccountSettings(acc).siteId
                      const metric = metricsByAccountId.get(acc.id)
                      const status = siteStatusMeta(acc, metric)
                      const menuOpen = openMenuId === acc.id
                      return (
                        <tr
                          key={acc.id}
                          data-testid="site-account-row"
                          className="group transition-colors hover:bg-secondary/25"
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              {sid && !failedIcons[sid] ? (
                                <img
                                  src={`/api/v1/pt/templates/${encodeURIComponent(sid)}/favicon`}
                                  alt=""
                                  width={18}
                                  height={18}
                                  loading="lazy"
                                  onError={() => setFailedIcons((prev) => ({ ...prev, [sid]: true }))}
                                  className="h-4.5 w-4.5 shrink-0 rounded"
                                />
                              ) : (
                                <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded bg-secondary text-[10px] font-semibold text-muted-foreground">
                                  {(acc.name || sid || '?').slice(0, 1).toUpperCase()}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setDetailAccount(acc)}
                                className="font-semibold text-foreground hover:text-primary hover:underline cursor-pointer text-left"
                              >
                                {acc.name}
                              </button>
                              {sid && (
                                <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                  {sid}
                                </span>
                              )}
                            </div>
                            {metric?.username && (
                              <div className="mt-0.5 text-[11px] text-muted-foreground">{metric.username}</div>
                            )}
                          </td>
                          <td className="max-w-[260px] px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Switch
                                aria-label={`切换 ${acc.name} 启停`}
                                checked={acc.enabled}
                                disabled={toggleAccountMutation.isPending}
                                onCheckedChange={(checked) =>
                                  toggleAccountMutation.mutate({ acc, nextEnabled: checked })
                                }
                              />
                              <Badge variant={status.variant}>{status.label}</Badge>
                              {status.needsCookieUpdate && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-6 border-rose-500/40 px-2 text-[11px] text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                                  aria-label={`更新 ${acc.name} Cookie`}
                                  onClick={() => openEditAccount(acc, { focusCookie: true })}
                                >
                                  <KeyRound className="h-3 w-3" />
                                  更新 Cookie
                                </Button>
                              )}
                            </div>
                            {status.detail && (
                              <div
                                className={`mt-0.5 break-words text-[11px] leading-snug ${
                                  status.variant === 'destructive'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-muted-foreground'
                                }`}
                                title={status.detail}
                              >
                                {status.detail}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium tabular-nums text-foreground">
                            {metric?.synced ? formatSiteBytes(metric.uploaded) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium tabular-nums text-foreground">
                            {metric?.synced ? formatSiteBytes(metric.downloaded) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-foreground">
                            {metric?.synced ? formatSiteNumber(metric.ratio, 2) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-foreground">
                            {metric?.synced ? formatSiteNumber(metric.bonus, 1) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-foreground">
                            {metric?.synced && metric.seeding !== null
                              ? `${metric.seeding.toLocaleString('en-US')} 项 · ${formatSiteBytes(metric.seedingBytes)}`
                              : '—'}
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-2.5 text-muted-foreground xl:table-cell">
                            {metric?.level || '—'}
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-2.5 tabular-nums text-muted-foreground 2xl:table-cell">
                            {formatCollectedAt(metric?.collectedAt)}
                          </td>
                          <td className="sticky right-0 z-10 whitespace-nowrap bg-card px-3 py-2.5 text-right shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)] group-hover:bg-secondary/25">
                            <div className="relative inline-flex items-center justify-end gap-1">
                              <AsyncActionButton
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                aria-label={`刷新 ${acc.name}`}
                                pending={syncMetricsMutation.isPending && syncMetricsMutation.variables === acc.id}
                                disabled={!acc.enabled}
                                title={!acc.enabled ? '已停用账号不可采集指标' : '刷新此站点指标'}
                                onClick={() => syncMetricsMutation.mutate(acc.id)}
                              >
                                <RefreshCw className="h-3 w-3" />
                                刷新
                              </AsyncActionButton>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                aria-label={`编辑 ${acc.name}`}
                                onClick={() => openEditAccount(acc)}
                              >
                                <Settings2 className="h-3 w-3" />
                                编辑
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0"
                                aria-label={`${acc.name} 更多操作`}
                                aria-expanded={menuOpen}
                                onClick={() => setOpenMenuId(menuOpen ? null : acc.id)}
                              >
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </Button>
                              {menuOpen && (
                                <div
                                  role="menu"
                                  className="absolute right-0 top-8 z-20 w-36 rounded-xl border border-border bg-card p-1 text-left shadow-lg"
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={!acc.enabled || testAccountMutation.isPending}
                                    onClick={() => {
                                      setOpenMenuId(null)
                                      testAccountMutation.mutate(acc.id)
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-secondary disabled:opacity-40 cursor-pointer"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    测试连接
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={toggleAccountMutation.isPending}
                                    onClick={() => {
                                      setOpenMenuId(null)
                                      toggleAccountMutation.mutate({ acc, nextEnabled: !acc.enabled })
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-secondary disabled:opacity-40 cursor-pointer"
                                  >
                                    {acc.enabled ? '停用账号' : '启用账号'}
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenMenuId(null)
                                      setDeleteTarget(acc)
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    删除账号
                                  </button>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* 移动端（<768px）：紧凑列表，零整页横向溢出 */}
              <div className="divide-y divide-border rounded-xl border border-border bg-card md:hidden">
                {filteredAccounts.map((acc) => {
                  const sid = extractSiteAccountSettings(acc).siteId
                  const metric = metricsByAccountId.get(acc.id)
                  const status = siteStatusMeta(acc, metric)
                  return (
                    <div key={acc.id} data-testid="site-account-mobile-row" className="space-y-2 p-3 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-semibold text-foreground">{acc.name}</span>
                            {sid && <Badge variant="outline">{sid}</Badge>}
                            <Badge variant={status.variant}>{status.label}</Badge>
                            {metric?.level && <Badge variant="secondary">{metric.level}</Badge>}
                          </div>
                          {status.detail && (
                            <div
                              className={`mt-1 text-[11px] ${
                                status.variant === 'destructive'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-muted-foreground'
                              }`}
                            >
                              {status.detail}
                            </div>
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
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-secondary/35 px-2.5 py-2 tabular-nums">
                        <div>
                          <div className="text-[10px] text-muted-foreground">上传 / 下载</div>
                          <div className="font-medium text-foreground">
                            {metric?.synced ? formatSiteBytes(metric.uploaded) : '—'} /{' '}
                            {metric?.synced ? formatSiteBytes(metric.downloaded) : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-muted-foreground">分享率 / 魔力</div>
                          <div className="font-medium text-foreground">
                            {metric?.synced ? formatSiteNumber(metric.ratio, 2) : '—'} /{' '}
                            {metric?.synced ? formatSiteNumber(metric.bonus, 1) : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-muted-foreground">做种</div>
                          <div className="font-medium text-foreground">
                            {metric?.synced && metric.seeding !== null
                              ? `${metric.seeding} 项 · ${formatSiteBytes(metric.seedingBytes)}`
                              : '—'}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span>最后刷新：{formatCollectedAt(metric?.collectedAt)}</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {status.needsCookieUpdate && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 border-rose-500/40 px-2 text-xs text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                              onClick={() => openEditAccount(acc, { focusCookie: true })}
                            >
                              <KeyRound className="h-3 w-3" />
                              更新 Cookie
                            </Button>
                          )}
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            pending={syncMetricsMutation.isPending && syncMetricsMutation.variables === acc.id}
                            disabled={!acc.enabled}
                            onClick={() => syncMetricsMutation.mutate(acc.id)}
                          >
                            <RefreshCw className="h-3 w-3" />
                            刷新
                          </AsyncActionButton>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            onClick={() => openEditAccount(acc)}
                          >
                            编辑
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs text-rose-600 dark:text-rose-400"
                            onClick={() => setDeleteTarget(acc)}
                          >
                            删除
                          </Button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* S11: 站点指标定时采集计划 */}
          <Card data-testid="site-metrics-schedule-card">
            <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Clock className="h-4 w-4 text-primary" />
                  站点指标定时采集
                </CardTitle>
                <CardDescription>
                  按计划定时刷新已启用站点的上传、下载、魔力与做种数据（时区：{metricsScheduleQuery.data?.timezone || 'UTC'}）。
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{scheduleEnabled ? '已启用' : '已停用'}</span>
                <Switch
                  aria-label="启用站点指标定时采集"
                  checked={scheduleEnabled}
                  onCheckedChange={setScheduleEnabled}
                />
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <CronScheduleField
                label="采集周期（Cron）"
                value={scheduleCron}
                purpose="site-metrics"
                onChange={setScheduleCron}
                onValidityChange={setScheduleCronValid}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  上次触发：{formatCollectedAt(metricsScheduleQuery.data?.lastDispatchedAt)} · 下次预计：
                  {formatCollectedAt(metricsScheduleQuery.data?.nextRunAt)}
                </span>
                <AsyncActionButton
                  size="sm"
                  disabled={!scheduleCron.trim() || !scheduleCronValid}
                  pending={saveScheduleMutation.isPending}
                  onClick={() => saveScheduleMutation.mutate()}
                >
                  保存采集计划
                </AsyncActionButton>
              </div>
            </CardContent>
          </Card>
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
                  onChange={(e) => {
                    setTemplateSearch(e.target.value)
                    setTemplatePage(1)
                  }}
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
              ) : (() => {
                const loadedList = templateItems.filter((t) => t.loaded)
                const availableList = templateItems.filter((t) => !t.loaded)
                const TPL_PAGE_SIZE = 24
                const totalPages = Math.max(1, Math.ceil(availableList.length / TPL_PAGE_SIZE))
                const curPage = Math.min(templatePage, totalPages)
                const pagedAvailable = availableList.slice((curPage - 1) * TPL_PAGE_SIZE, curPage * TPL_PAGE_SIZE)
                return (
                  <div className="space-y-5">
                    {loadedList.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs font-medium text-foreground">
                          <span>已加载模板（{loadedList.length}）</span>
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                          {loadedList.map((tpl) => {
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
                                <Badge variant="success">已加载</Badge>
                              </label>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-foreground">可加载模板（{availableList.length}）</span>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[11px]"
                            disabled={pagedAvailable.length === 0}
                            onClick={() => {
                              const ids = pagedAvailable.map((t) => t.id)
                              setSelectedTemplateIds((prev) => Array.from(new Set([...prev, ...ids])).slice(0, 30))
                            }}
                          >
                            全选本页
                          </Button>
                          {selectedTemplateIds.length > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-6 px-2 text-[11px]"
                              onClick={() => setSelectedTemplateIds([])}
                            >
                              清空选择
                            </Button>
                          )}
                        </div>
                      </div>
                      {pagedAvailable.length === 0 ? (
                        <div className="rounded-xl border border-border bg-secondary/30 px-4 py-4 text-center text-xs text-muted-foreground">
                          当前筛选下无未加载模板
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                          {pagedAvailable.map((tpl) => {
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
                              </label>
                            )
                          })}
                        </div>
                      )}
                      {availableList.length > TPL_PAGE_SIZE && (
                        <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
                          <span className="tabular-nums">
                            第 {curPage} / {totalPages} 页 · 共 {availableList.length} 项
                          </span>
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={curPage <= 1}
                              onClick={() => setTemplatePage(curPage - 1)}
                            >
                              上一页
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={curPage >= totalPages}
                              onClick={() => setTemplatePage(curPage + 1)}
                            >
                              下一页
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })()}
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

                <div className="space-y-1">
                  <label htmlFor="site-credential-session" className="text-xs font-medium text-muted-foreground">
                    Cookie{loadingSecrets ? '（正在读取已保存凭据...）' : editing ? '（直接编辑；留空保持已保存凭据）' : ''}
                  </label>
                  <textarea
                    ref={cookieInputRef}
                    id="site-credential-session"
                    rows={3}
                    autoComplete="off"
                    spellCheck={false}
                    value={cookie}
                    onChange={(e) => setCookie(e.target.value)}
                    placeholder="填写站点 Cookie"
                    className="flex min-h-[76px] w-full resize-y rounded-lg border border-input bg-card px-3 py-2 font-mono text-xs shadow-2xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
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
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="site-ua" className="text-xs font-medium text-muted-foreground">
                      User-Agent（可选）
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px]"
                      disabled={fillBrowserUAMutation.isPending}
                      onClick={() => fillBrowserUAMutation.mutate()}
                    >
                      使用当前浏览器 UA
                    </Button>
                  </div>
                  <Input
                    id="site-ua"
                    value={userAgent}
                    onChange={(e) => setUserAgent(e.target.value)}
                    placeholder="留空使用默认浏览器 UA"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="site-user-id" className="text-xs font-medium text-muted-foreground">
                      站内用户 ID（可选）
                    </label>
                    <Input
                      id="site-user-id"
                      value={siteUserId}
                      onChange={(e) => setSiteUserId(e.target.value)}
                      placeholder="如 12345"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="site-passkey" className="text-xs font-medium text-muted-foreground">
                      订阅密钥 Passkey（可选）
                    </label>
                    <Input
                      id="site-passkey"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={passkey}
                      onChange={(e) => setPasskey(e.target.value)}
                      placeholder="留空保持已保存值"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="site-rss" className="text-xs font-medium text-muted-foreground">
                    RSS 订阅地址（可选）
                  </label>
                  <Input
                    id="site-rss"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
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

      {/* 站点数据与趋势详情弹窗 */}
      <Dialog open={Boolean(detailAccount)} onOpenChange={(o) => !o && setDetailAccount(null)}>
        <DialogContent className="max-w-[520px]">
          <DialogHeader>
            <DialogTitle>站点数据详情：{detailAccount?.name}</DialogTitle>
            <DialogDescription>查看该站点的最近采集快照、上传下载与做种统计。</DialogDescription>
          </DialogHeader>
          {detailAccount && (() => {
            const m = metricsByAccountId.get(detailAccount.id)
            const st = siteStatusMeta(detailAccount, m)
            return (
              <DialogBody className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={st.variant}>{st.label}</Badge>
                  {m?.username && <Badge variant="outline">站内用户：{m.username}</Badge>}
                  {m?.level && <Badge variant="secondary">{m.level}</Badge>}
                </div>
                {st.detail && <div className="text-muted-foreground">{st.detail}</div>}
                <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-border bg-secondary/35 p-3 tabular-nums">
                  <div>
                    <div className="text-[11px] text-muted-foreground">上传量</div>
                    <div className="font-semibold text-foreground">{m?.synced ? formatSiteBytes(m.uploaded) : '—'}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">下载量</div>
                    <div className="font-semibold text-foreground">{m?.synced ? formatSiteBytes(m.downloaded) : '—'}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">分享率</div>
                    <div className="font-semibold text-foreground">{m?.synced ? formatSiteNumber(m.ratio, 2) : '—'}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">魔力 / 积分</div>
                    <div className="font-semibold text-foreground">{m?.synced ? formatSiteNumber(m.bonus, 1) : '—'}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">做种数 / 体积</div>
                    <div className="font-semibold text-foreground">
                      {m?.synced && m.seeding !== null ? `${m.seeding} 项 · ${formatSiteBytes(m.seedingBytes)}` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted-foreground">最近采集时间</div>
                    <div className="font-semibold text-foreground">{formatCollectedAt(m?.collectedAt)}</div>
                  </div>
                </div>
                {m?.notes && m.notes.length > 0 && (
                  <div className="rounded-lg border border-border bg-card p-2.5 text-[11px] text-muted-foreground">
                    采集说明：{m.notes.join('；')}
                  </div>
                )}
              </DialogBody>
            )
          })()}
          <DialogFooter>
            {detailAccount && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const target = detailAccount
                  setDetailAccount(null)
                  openEditAccount(target, { focusCookie: true })
                }}
              >
                编辑账号 / Cookie
              </Button>
            )}
            <Button size="sm" onClick={() => setDetailAccount(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
