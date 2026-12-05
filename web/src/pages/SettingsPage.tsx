import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  ExternalLink,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Smartphone,
  Trash2,
} from 'lucide-react'
import {
  buildIdleUpdatePayload,
  changeAdminPassword,
  checkIdleUpdateConditions,
  controlOnlineUpdate,
  createExternalApiKey,
  DEFAULT_IDLE_END_TIME,
  DEFAULT_IDLE_QUIET_MINUTES,
  DEFAULT_IDLE_START_TIME,
  deleteExternalApiKey,
  dismissUpdateNotice,
  executeOnlineUpdate,
  EXTERNAL_API_SCOPES,
  getAccessSettings,
  getIdleUpdateStatus,
  getOnlineUpdateStatus,
  getSystemVersion,
  getUpdateStatus,
  insertNamingField,
  listAdminSessions,
  listExternalApiCalls,
  listExternalApiKeys,
  NAMING_FIELD_LABELS,
  NAMING_FIELDS,
  previewNamingTemplates,
  revealExternalApiKey,
  revokeAdminSession,
  revokeExternalApiKey,
  saveAccessSettings,
  saveApplicationSettings,
  saveIdleUpdateSettings,
  saveUpdateCheckSettings,
  triggerUpdateCheck,
  validateAutomationSettings,
  validateIdleUpdateWindow,
  validateNamingTemplates,
  type ApplicationSettingsValue,
  type IdleUpdateCheckResult,
  type ExternalApiKeyItem,
  type NamingPreviewResult,
} from '@/api/settings'
import { logoutAdministrator } from '@/api/auth'
import { getApplicationSettings } from '@/api/playback'
import { queryKeys } from '@/api/query-client'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { PageHeader } from '@/components/common/PageHeader'
import { SafeMarkdown } from '@/components/common/SafeMarkdown'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/StateViews'
import { ClassificationSection } from '@/components/settings/ClassificationSection'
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
import { usePWAInstallPrompt } from '@/pwa/register'
import { useTabSearch } from '@/router/use-tab-search'

type SettingsTab = 'general' | 'naming' | 'automation' | 'api' | 'mobile' | 'security' | 'about'

const SETTINGS_TABS: readonly SettingsTab[] = [
  'general',
  'naming',
  'automation',
  'api',
  'mobile',
  'security',
  'about',
]

export function SettingsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { activeTab: tab, setTab } = useTabSearch('general', SETTINGS_TABS)

  // General & Access state
  const { canInstall, installed: pwaInstalled, promptInstall } = usePWAInstallPrompt()
  const [autoCheckEnabled, setAutoCheckEnabled] = useState(true)
  const [autoCheckIntervalHours, setAutoCheckIntervalHours] = useState('12')
  const [idleCheckResult, setIdleCheckResult] = useState<IdleUpdateCheckResult | null>(null)

  const [managementUrl, setManagementUrl] = useState('')
  const [memberUrl, setMemberUrl] = useState('')
  const [playbackUrl, setPlaybackUrl] = useState('')
  const [trustedProxyCidrsText, setTrustedProxyCidrsText] = useState('')

  // Naming & Automation state (application settings)
  const [movieTemplate, setMovieTemplate] = useState('')
  const [seriesTemplate, setSeriesTemplate] = useState('')
  const [cleanupAfterImport, setCleanupAfterImport] = useState(false)
  const [confirmCleanupOpen, setConfirmCleanupOpen] = useState(false)
  const [scraping, setScraping] = useState<ApplicationSettingsValue['scraping'] | null>(null)
  const [searchCacheSeconds, setSearchCacheSeconds] = useState('600')
  const [tmdbCacheSeconds, setTmdbCacheSeconds] = useState('86400')
  const [subscriptionCron, setSubscriptionCron] = useState('*/30 * * * *')
  const [namingPreview, setNamingPreview] = useState<NamingPreviewResult | null>(null)
  const [activeNamingField, setActiveNamingField] = useState<'movieTemplate' | 'seriesTemplate'>('movieTemplate')
  const movieInputRef = useRef<HTMLInputElement | null>(null)
  const seriesInputRef = useRef<HTMLInputElement | null>(null)
  const namingCursorRef = useRef<{ start: number; end: number }>({ start: 9999, end: 9999 })

  // External API keys state (S1-09 + S11 scopes/reveal/calls)
  const [createKeyOpen, setCreateKeyOpen] = useState(false)
  const [newKeyName, setNewKeyName] = useState('')
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(['status.read'])
  const [createdToken, setCreatedToken] = useState<string | null>(null)
  const [revealedKeyToken, setRevealedKeyToken] = useState<{ name: string; token: string } | null>(null)
  const [callsKeyTarget, setCallsKeyTarget] = useState<ExternalApiKeyItem | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<ExternalApiKeyItem | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ExternalApiKeyItem | null>(null)

  // Online update execution state (F8b)
  const [updatePassword, setUpdatePassword] = useState('')
  const [updateRiskConfirmed, setUpdateRiskConfirmed] = useState(false)

  // Security password change state (S1-30)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  // Queries
  const accessQuery = useQuery({
    queryKey: queryKeys.settings.access,
    queryFn: getAccessSettings,
    enabled: tab === 'general',
  })

  useEffect(() => {
    const val = accessQuery.data?.value
    if (val) {
      setManagementUrl(val.managementUrl || '')
      setMemberUrl(val.memberUrl || '')
      setPlaybackUrl(val.playbackUrl || '')
    }
  }, [accessQuery.data])

  const appSettingsQuery = useQuery({
    queryKey: queryKeys.playback.appSettings,
    queryFn: getApplicationSettings,
    enabled: tab === 'general' || tab === 'naming' || tab === 'automation',
  })

  useEffect(() => {
    const val = appSettingsQuery.data?.value
    if (!val) return
    setMovieTemplate(val.movieTemplate ?? '')
    setSeriesTemplate(val.seriesTemplate ?? '')
    setCleanupAfterImport(Boolean(val.cleanupAfterImport))
    setScraping(val.scraping ?? null)
    setSearchCacheSeconds(String(val.searchCacheSeconds ?? 600))
    setTmdbCacheSeconds(String(val.tmdbCacheSeconds ?? 86400))
    setSubscriptionCron(val.subscriptionCron ?? '*/30 * * * *')
    setTrustedProxyCidrsText(Array.isArray(val.trustedProxyCidrs) ? val.trustedProxyCidrs.join('\n') : '')
  }, [appSettingsQuery.data])

  const apiKeysQuery = useQuery({
    queryKey: queryKeys.settings.apiKeys,
    queryFn: listExternalApiKeys,
    enabled: tab === 'api',
  })

  const apiCallsQuery = useQuery({
    queryKey: ['settings', 'external-calls', callsKeyTarget?.id ?? ''],
    queryFn: () => listExternalApiCalls(callsKeyTarget?.id),
    enabled: Boolean(callsKeyTarget),
  })

  const adminSessionsQuery = useQuery({
    queryKey: ['settings', 'admin-sessions'],
    queryFn: listAdminSessions,
    enabled: tab === 'security',
  })

  const versionQuery = useQuery({
    queryKey: queryKeys.system.version,
    queryFn: getSystemVersion,
    enabled: tab === 'about',
  })

  const updatesQuery = useQuery({
    queryKey: queryKeys.system.updates,
    queryFn: getUpdateStatus,
    enabled: tab === 'about',
  })

  useEffect(() => {
    const cfg = updatesQuery.data
    if (!cfg) return
    setAutoCheckEnabled(Boolean(cfg.enabled))
    if (cfg.intervalHours) setAutoCheckIntervalHours(String(cfg.intervalHours))
  }, [updatesQuery.data])

  const saveUpdateSettingsMutation = useMutation({
    mutationFn: () =>
      saveUpdateCheckSettings({
        enabled: autoCheckEnabled,
        intervalHours: Math.max(1, Math.min(168, Number.parseInt(autoCheckIntervalHours, 10) || 12)),
      }),
    onSuccess: () => {
      toast.success('自动检查更新设置已保存')
      void queryClient.invalidateQueries({ queryKey: queryKeys.system.updates })
    },
  })

  const checkIdleMutation = useMutation({
    mutationFn: () => checkIdleUpdateConditions(),
    onSuccess: (res) => {
      setIdleCheckResult(res)
      toast.success('已完成闲时更新条件只读诊断')
    },
  })

  const dismissNoticeMutation = useMutation({
    mutationFn: () => dismissUpdateNotice(),
    onSuccess: () => {
      toast.success('已确认当前新版本提醒')
      void queryClient.invalidateQueries({ queryKey: queryKeys.system.updates })
    },
  })

  const onlineUpdateQuery = useQuery({
    queryKey: queryKeys.settings.onlineUpdate,
    queryFn: getOnlineUpdateStatus,
    enabled: tab === 'about',
  })

  const idleUpdateQuery = useQuery({
    queryKey: queryKeys.settings.idleUpdate,
    queryFn: getIdleUpdateStatus,
    enabled: tab === 'about',
  })

  // Mutations
  const saveAccessMutation = useMutation({
    mutationFn: () =>
      saveAccessSettings({
        revision: accessQuery.data?.revision ?? 1,
        value: {
          managementUrl: managementUrl.trim(),
          memberUrl: memberUrl.trim(),
          playbackUrl: playbackUrl.trim(),
        },
      }),
    onSuccess: () => {
      toast.success('访问地址设置已保存并立即生效')
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.access })
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.settings })
    },
  })

  const saveTrustedProxyMutation = useMutation({
    mutationFn: async () => {
      const current = appSettingsQuery.data ?? (await getApplicationSettings())
      const cidrs = trustedProxyCidrsText
        .split(/[\r\n,，]+/)
        .map((s) => s.trim())
        .filter(Boolean)
      return saveApplicationSettings({
        revision: current.revision,
        value: {
          ...current.value,
          trustedProxyCidrs: cidrs,
        },
      })
    },
    onSuccess: () => {
      toast.success('可信反向代理网段已保存')
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.appSettings })
    },
  })

  const logoutCurrentMutation = useMutation({
    mutationFn: () => logoutAdministrator(),
    onSettled: async () => {
      queryClient.setQueryData(queryKeys.auth.session, null)
      await navigate({ to: '/login', replace: true })
    },
  })

  const namingValidation = validateNamingTemplates({ movieTemplate, seriesTemplate })
  const automationValidation = validateAutomationSettings({
    searchCacheSeconds,
    tmdbCacheSeconds,
    subscriptionCron,
  })

  const previewNamingMutation = useMutation({
    mutationFn: () =>
      previewNamingTemplates({
        movieTemplate: movieTemplate.trim(),
        seriesTemplate: seriesTemplate.trim(),
      }),
    onSuccess: (res) => {
      setNamingPreview(res)
    },
  })

  const saveNamingMutation = useMutation({
    mutationFn: (overrideCleanup?: boolean) => {
      const base = appSettingsQuery.data?.value
      if (!base) {
        return Promise.reject(new Error('应用设置尚未加载，请稍后重试'))
      }
      return saveApplicationSettings({
        revision: appSettingsQuery.data?.revision ?? 1,
        value: {
          ...base,
          movieTemplate: movieTemplate.trim(),
          seriesTemplate: seriesTemplate.trim(),
          scraping: scraping ?? base.scraping,
          cleanupAfterImport: overrideCleanup ?? cleanupAfterImport,
        },
      })
    },
    onSuccess: (updated) => {
      setConfirmCleanupOpen(false)
      toast.success('命名与入库设置已保存')
      queryClient.setQueryData(queryKeys.playback.appSettings, updated)
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.appSettings })
    },
  })

  const saveAutomationMutation = useMutation({
    mutationFn: () => {
      const base = appSettingsQuery.data?.value
      if (!base) {
        return Promise.reject(new Error('应用设置尚未加载，请稍后重试'))
      }
      return saveApplicationSettings({
        revision: appSettingsQuery.data?.revision ?? 1,
        value: {
          ...base,
          searchCacheSeconds: Number(searchCacheSeconds.trim()),
          tmdbCacheSeconds: Number(tmdbCacheSeconds.trim()),
          subscriptionCron: subscriptionCron.trim(),
        },
      })
    },
    onSuccess: (updated) => {
      toast.success('搜索订阅设置已保存')
      queryClient.setQueryData(queryKeys.playback.appSettings, updated)
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.appSettings })
    },
  })

  const rememberNamingCursor = (field: 'movieTemplate' | 'seriesTemplate') => {
    setActiveNamingField(field)
    const el = field === 'movieTemplate' ? movieInputRef.current : seriesInputRef.current
    const val = field === 'movieTemplate' ? movieTemplate : seriesTemplate
    namingCursorRef.current = {
      start: el?.selectionStart ?? val.length,
      end: el?.selectionEnd ?? val.length,
    }
  }

  const handleInsertNamingField = (token: string) => {
    const isMovie = activeNamingField === 'movieTemplate'
    const current = isMovie ? movieTemplate : seriesTemplate
    const res = insertNamingField(current, token, namingCursorRef.current.start, namingCursorRef.current.end)
    if (isMovie) {
      setMovieTemplate(res.value)
    } else {
      setSeriesTemplate(res.value)
    }
    namingCursorRef.current = { start: res.cursor, end: res.cursor }
    requestAnimationFrame(() => {
      const el = isMovie ? movieInputRef.current : seriesInputRef.current
      el?.focus()
      el?.setSelectionRange(res.cursor, res.cursor)
    })
  }

  const createKeyMutation = useMutation({
    mutationFn: () =>
      createExternalApiKey({
        name: newKeyName.trim(),
        scopes: newKeyScopes.length > 0 ? newKeyScopes : ['status.read'],
        confirm: true,
      }),
    onSuccess: (created) => {
      toast.success('外部 API 凭据已创建')
      setCreatedToken(created.token || null)
      setNewKeyName('')
      setNewKeyScopes(['status.read'])
      setCreateKeyOpen(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.apiKeys })
    },
  })

  const revealKeyMutation = useMutation({
    mutationFn: (key: ExternalApiKeyItem) => revealExternalApiKey(key.id),
    onSuccess: (res, key) => {
      toast.success(`已读取「${key.name}」令牌明文（已记入审计日志）`)
      setRevealedKeyToken({ name: key.name, token: res.token })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '查看明文令牌失败')
    },
  })

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId: string) => revokeAdminSession(sessionId),
    onSuccess: () => {
      toast.success('管理员会话已撤销')
      void queryClient.invalidateQueries({ queryKey: ['settings', 'admin-sessions'] })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '撤销会话失败')
    },
  })

  const triggerOnlineUpdateMutation = useMutation({
    mutationFn: () =>
      executeOnlineUpdate({
        password: updatePassword,
        confirm: updateRiskConfirmed,
        version: updatesQuery.data?.noticeVersion || updatesQuery.data?.result?.latest?.version || undefined,
        digest: updatesQuery.data?.result?.latest?.digest || undefined,
      }),
    onSuccess: () => {
      toast.success('在线更新任务已启动')
      setUpdatePassword('')
      setUpdateRiskConfirmed(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.onlineUpdate })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '启动在线更新失败')
    },
  })

  const confirmRecoveryMutation = useMutation({
    mutationFn: (taskId: string) =>
      controlOnlineUpdate({
        jobId: taskId,
        action: 'confirm_recovery',
        confirm: true,
        password: updatePassword || undefined,
      }),
    onSuccess: () => {
      toast.success('已解除人工恢复互锁')
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.onlineUpdate })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '解除人工恢复互锁失败')
    },
  })

  // S1-09: 撤销与删除收到 200 后立即刷新列表并关闭弹窗，绝不卡死按钮
  const revokeKeyMutation = useMutation({
    mutationFn: (key: ExternalApiKeyItem) => revokeExternalApiKey(key.id),
    onSuccess: () => {
      toast.success('API 凭据已撤销')
      setRevokeTarget(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.apiKeys })
    },
  })

  const deleteKeyMutation = useMutation({
    mutationFn: (key: ExternalApiKeyItem) => deleteExternalApiKey(key.id),
    onSuccess: () => {
      toast.success('API 凭据已删除')
      setDeleteTarget(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.apiKeys })
    },
  })

  // S1-30: 改密成功后清会话并带 passwordChanged=1 跳转登录页
  const changePasswordMutation = useMutation({
    mutationFn: () => {
      if (newPassword !== confirmPassword) {
        return Promise.reject(new Error('两次输入的新密码不一致'))
      }
      return changeAdminPassword({ currentPassword, newPassword, confirmPassword })
    },
    onSuccess: () => {
      queryClient.clear()
      void navigate({ to: '/login', search: { passwordChanged: '1' } as never, replace: true })
    },
  })

  const checkUpdateMutation = useMutation({
    mutationFn: triggerUpdateCheck,
    onSuccess: () => {
      toast.success('已检查最新版本')
      void queryClient.invalidateQueries({ queryKey: queryKeys.system.updates })
    },
  })

  const [idleDraftEnabled, setIdleDraftEnabled] = useState(false)
  const [idleStartTime, setIdleStartTime] = useState(DEFAULT_IDLE_START_TIME)
  const [idleEndTime, setIdleEndTime] = useState(DEFAULT_IDLE_END_TIME)
  const [idleQuietMinutes, setIdleQuietMinutes] = useState(String(DEFAULT_IDLE_QUIET_MINUTES))
  const [idlePassword, setIdlePassword] = useState('')
  const [idleRiskConfirmed, setIdleRiskConfirmed] = useState(false)
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(true)

  useEffect(() => {
    if (idleUpdateQuery.data) {
      setIdleDraftEnabled(Boolean(idleUpdateQuery.data.enabled))
      setIdleStartTime(idleUpdateQuery.data.startTime || DEFAULT_IDLE_START_TIME)
      setIdleEndTime(idleUpdateQuery.data.endTime || DEFAULT_IDLE_END_TIME)
      setIdleQuietMinutes(String(idleUpdateQuery.data.quietMinutes || DEFAULT_IDLE_QUIET_MINUTES))
    }
  }, [idleUpdateQuery.data])

  const saveIdleUpdateMutation = useMutation({
    mutationFn: (opts: {
      enabled: boolean
      startTime?: string
      endTime?: string
      quietMinutes?: number
      password?: string
      confirm?: boolean
    }) => {
      const payload = buildIdleUpdatePayload({
        enabled: opts.enabled,
        startTime: opts.startTime ?? idleStartTime,
        endTime: opts.endTime ?? idleEndTime,
        quietMinutes: opts.quietMinutes ?? Number.parseInt(idleQuietMinutes, 10),
        revision: idleUpdateQuery.data?.revision ?? 1,
        password: opts.password ?? idlePassword,
        confirm: opts.confirm ?? idleRiskConfirmed,
      })
      const windowErr = validateIdleUpdateWindow({
        startTime: payload.startTime,
        endTime: payload.endTime,
        quietMinutes: payload.quietMinutes,
      })
      if (windowErr) {
        return Promise.reject(new Error(windowErr))
      }
      return saveIdleUpdateSettings(payload)
    },
    onSuccess: (data, vars) => {
      setIdlePassword('')
      setIdleRiskConfirmed(false)
      setIdleDraftEnabled(Boolean(data.enabled))
      setIdleStartTime(data.startTime || DEFAULT_IDLE_START_TIME)
      setIdleEndTime(data.endTime || DEFAULT_IDLE_END_TIME)
      setIdleQuietMinutes(String(data.quietMinutes || DEFAULT_IDLE_QUIET_MINUTES))
      toast.success(vars.enabled ? '闲时自动更新设置已保存并启用' : '已关闭闲时自动更新')
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.idleUpdate })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '更新闲时自动更新设置失败')
    },
  })

  const onlineAvailable = Boolean(onlineUpdateQuery.data?.available)
  const idleEnabled = Boolean(idleUpdateQuery.data?.enabled)
  const latestRelease = updatesQuery.data?.result?.latest ?? null
  const apiKeys = apiKeysQuery.data ?? []

  return (
    <div className="space-y-5">
      <PageHeader
        title="设置"
        description="系统访问地址、命名分类、搜索订阅策略、外部 API 凭据、账号安全与版本更新"
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as SettingsTab)}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="general">通用与访问</TabsTrigger>
          <TabsTrigger value="naming">命名与分类</TabsTrigger>
          <TabsTrigger value="automation">搜索订阅</TabsTrigger>
          <TabsTrigger value="api">外部 API</TabsTrigger>
          <TabsTrigger value="mobile">移动端</TabsTrigger>
          <TabsTrigger value="security">账号安全</TabsTrigger>
          <TabsTrigger value="about">关于与更新</TabsTrigger>
        </TabsList>

        {/* 1. 通用与访问（S1-11 / S1-17 跳转目标） */}
        <TabsContent value="general" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>访问地址与 STRM 播放入口</CardTitle>
              <CardDescription>
                配置对外管理地址、播放器接入地址（公网地址）与 STRM 固定解析入口，保存后即时生效。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {accessQuery.isLoading ? (
                <LoadingSkeleton rows={3} cards={0} />
              ) : accessQuery.isError ? (
                <ErrorState title="读取访问设置失败" error={accessQuery.error} />
              ) : (
                <form
                  className="space-y-3.5"
                  onSubmit={(e) => {
                    e.preventDefault()
                    saveAccessMutation.mutate()
                  }}
                >
                  {saveAccessMutation.error && (
                    <ErrorState title="保存访问设置失败" error={saveAccessMutation.error} />
                  )}
                  <div className="space-y-1">
                    <label htmlFor="settings-management-url" className="text-xs font-medium text-muted-foreground">
                      管理后台访问地址
                    </label>
                    <Input
                      id="settings-management-url"
                      value={managementUrl}
                      onChange={(e) => setManagementUrl(e.target.value)}
                      placeholder="https://admin.example.com"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="settings-member-url" className="text-xs font-medium text-muted-foreground">
                      播放服务公网地址（Emby 兼容端口）
                    </label>
                    <Input
                      id="settings-member-url"
                      value={memberUrl}
                      onChange={(e) => setMemberUrl(e.target.value)}
                      placeholder="https://emby.example.com"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="settings-playback-url" className="text-xs font-medium text-muted-foreground">
                      STRM 固定解析地址
                    </label>
                    <Input
                      id="settings-playback-url"
                      value={playbackUrl}
                      onChange={(e) => setPlaybackUrl(e.target.value)}
                      placeholder="https://strm.example.com"
                    />
                  </div>
                  <AsyncActionButton type="submit" size="sm" pending={saveAccessMutation.isPending}>
                    保存访问设置
                  </AsyncActionButton>
                </form>
              )}
            </CardContent>
          </Card>

          <Card data-testid="trusted-proxy-card">
            <CardHeader>
              <CardTitle>可信反向代理 IP / CIDR</CardTitle>
              <CardDescription>
                部署在 Nginx / Caddy / NPM 等反向代理之后时，填写可信代理 IP 或 CIDR（每行一个），以准确识别访客真实 IP 用于播放统计与 IP 黑名单。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {saveTrustedProxyMutation.error && (
                <ErrorState title="保存可信反向代理失败" error={saveTrustedProxyMutation.error} />
              )}
              <textarea
                aria-label="可信反向代理 IP 或 CIDR"
                rows={4}
                value={trustedProxyCidrsText}
                onChange={(e) => setTrustedProxyCidrsText(e.target.value)}
                placeholder={'127.0.0.1/32\n172.16.0.0/12'}
                className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <div className="flex flex-wrap items-center gap-2">
                <AsyncActionButton
                  size="sm"
                  pending={saveTrustedProxyMutation.isPending}
                  onClick={() => saveTrustedProxyMutation.mutate()}
                >
                  保存可信反代
                </AsyncActionButton>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void navigate({ to: '/files', search: { tab: 'strm' } as never })}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  前往 STRM 工具
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. 命名与分类 */}
        <TabsContent value="naming" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>命名模板与入库设置</CardTitle>
              <CardDescription>
                编辑电影与剧集命名模板，支持点击变量插入光标处并通过后端接口实时预览输出路径。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {appSettingsQuery.isLoading ? (
                <LoadingSkeleton rows={4} cards={0} />
              ) : appSettingsQuery.isError ? (
                <ErrorState
                  title="读取命名设置失败"
                  error={appSettingsQuery.error}
                  onRetry={() => void appSettingsQuery.refetch()}
                />
              ) : (
                <form
                  className="space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!namingValidation.valid) return
                    const wasEnabled = Boolean(appSettingsQuery.data?.value?.cleanupAfterImport)
                    if (cleanupAfterImport && !wasEnabled) {
                      setConfirmCleanupOpen(true)
                      return
                    }
                    saveNamingMutation.mutate(undefined)
                  }}
                >
                  {saveNamingMutation.error && (
                    <ErrorState title="保存命名设置失败" error={saveNamingMutation.error} />
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="settings-movie-template" className="text-xs font-medium text-muted-foreground">
                      电影命名模板
                    </label>
                    <Input
                      ref={movieInputRef}
                      id="settings-movie-template"
                      value={movieTemplate}
                      onChange={(e) => setMovieTemplate(e.target.value)}
                      onFocus={() => rememberNamingCursor('movieTemplate')}
                      onSelect={() => rememberNamingCursor('movieTemplate')}
                      onKeyUp={() => rememberNamingCursor('movieTemplate')}
                      onClick={() => rememberNamingCursor('movieTemplate')}
                      placeholder="{title} ({year})/{title} ({year}) - {resolution}.{ext}"
                      className="font-mono text-xs"
                    />
                    {namingValidation.movieTemplate && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{namingValidation.movieTemplate}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="settings-series-template" className="text-xs font-medium text-muted-foreground">
                      剧集命名模板
                    </label>
                    <Input
                      ref={seriesInputRef}
                      id="settings-series-template"
                      value={seriesTemplate}
                      onChange={(e) => setSeriesTemplate(e.target.value)}
                      onFocus={() => rememberNamingCursor('seriesTemplate')}
                      onSelect={() => rememberNamingCursor('seriesTemplate')}
                      onKeyUp={() => rememberNamingCursor('seriesTemplate')}
                      onClick={() => rememberNamingCursor('seriesTemplate')}
                      placeholder="{title} ({year})/Season {season}/{title} - {season_episode}.{ext}"
                      className="font-mono text-xs"
                    />
                    {namingValidation.seriesTemplate && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{namingValidation.seriesTemplate}</p>
                    )}
                  </div>

                  <div className="space-y-2 rounded-xl border border-border bg-secondary/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-foreground">可用命名变量（点击插入当前模板）</span>
                      <span className="text-[11px] text-muted-foreground">
                        当前目标：{activeNamingField === 'movieTemplate' ? '电影命名模板' : '剧集命名模板'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {NAMING_FIELDS.map((field) => (
                        <button
                          key={field}
                          type="button"
                          title={NAMING_FIELD_LABELS[field]}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleInsertNamingField(field)}
                          className="rounded-lg border border-border bg-card px-2 py-1 font-mono text-[11px] text-foreground transition-colors hover:border-primary hover:text-primary cursor-pointer"
                        >
                          {`{${field}}`} <span className="font-sans text-muted-foreground">{NAMING_FIELD_LABELS[field]}</span>
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      支持相对文件夹，自动保留扩展名；不支持绝对路径和上级目录（..）。
                    </p>
                  </div>

                  <div className="space-y-2 rounded-xl border border-border bg-secondary/20 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">命名预览（后端实时计算，不操作真实文件）</span>
                      <AsyncActionButton
                        type="button"
                        size="sm"
                        variant="outline"
                        pending={previewNamingMutation.isPending}
                        disabled={!namingValidation.valid}
                        onClick={() => previewNamingMutation.mutate()}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        预览命名模板
                      </AsyncActionButton>
                    </div>
                    {previewNamingMutation.error && (
                      <ErrorState title="预览失败" error={previewNamingMutation.error} />
                    )}
                    <div className="space-y-1 text-muted-foreground">
                      <div>
                        电影：<code className="font-mono text-foreground">{namingPreview?.movie || '点击右侧「预览命名模板」查看'}</code>
                      </div>
                      <div>
                        剧集：<code className="font-mono text-foreground">{namingPreview?.series || '点击右侧「预览命名模板」查看'}</code>
                      </div>
                    </div>
                  </div>

                  {scraping && (
                    <div className="space-y-2 rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="text-xs font-medium text-foreground">入库时生成的媒体资料</div>
                      <p className="text-[11px] text-muted-foreground">
                        仅影响下次确认入库；关闭不会删除已有资料。
                      </p>
                      <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                        <div className="space-y-1.5">
                          <div className="font-medium text-foreground">电影</div>
                          {(
                            [
                              ['nfo', 'NFO 资料'],
                              ['poster', '海报'],
                              ['backdrop', '背景图'],
                              ['logo', '标志'],
                            ] as const
                          ).map(([opt, label]) => (
                            <label key={opt} className="flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(scraping.movie[opt])}
                                onChange={(e) =>
                                  setScraping({
                                    ...scraping,
                                    movie: { ...scraping.movie, [opt]: e.target.checked },
                                  })
                                }
                                className="h-3.5 w-3.5 accent-[var(--accent)]"
                              />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                        <div className="space-y-1.5">
                          <div className="font-medium text-foreground">剧集</div>
                          {(
                            [
                              ['nfo', 'NFO 资料'],
                              ['poster', '海报'],
                              ['backdrop', '背景图'],
                              ['logo', '标志'],
                            ] as const
                          ).map(([opt, label]) => (
                            <label key={opt} className="flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(scraping.series[opt])}
                                onChange={(e) =>
                                  setScraping({
                                    ...scraping,
                                    series: { ...scraping.series, [opt]: e.target.checked },
                                  })
                                }
                                className="h-3.5 w-3.5 accent-[var(--accent)]"
                              />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                        <div className="space-y-1.5">
                          <div className="font-medium text-foreground">季</div>
                          {(
                            [
                              ['nfo', 'NFO 资料'],
                              ['poster', '海报'],
                            ] as const
                          ).map(([opt, label]) => (
                            <label key={opt} className="flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(scraping.season[opt])}
                                onChange={(e) =>
                                  setScraping({
                                    ...scraping,
                                    season: { ...scraping.season, [opt]: e.target.checked },
                                  })
                                }
                                className="h-3.5 w-3.5 accent-[var(--accent)]"
                              />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                        <div className="space-y-1.5">
                          <div className="font-medium text-foreground">集</div>
                          {(
                            [
                              ['nfo', 'NFO 资料'],
                              ['thumb', '缩略图'],
                            ] as const
                          ).map(([opt, label]) => (
                            <label key={opt} className="flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(scraping.episode[opt])}
                                onChange={(e) =>
                                  setScraping({
                                    ...scraping,
                                    episode: { ...scraping.episode, [opt]: e.target.checked },
                                  })
                                }
                                className="h-3.5 w-3.5 accent-[var(--accent)]"
                              />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/30 px-3.5 py-2.5">
                    <div className="space-y-0.5 text-xs">
                      <div className="font-medium text-foreground">新任务上传校验并入库后，自动排队清理本地文件与种子</div>
                      <div className="text-[11px] text-muted-foreground">
                        有 H&amp;R 要求或要求未知时仍需人工确认；不追溯历史任务。
                      </div>
                    </div>
                    <Switch
                      aria-label="入库后自动排队清理"
                      checked={cleanupAfterImport}
                      onCheckedChange={setCleanupAfterImport}
                    />
                  </div>

                  <AsyncActionButton
                    type="submit"
                    size="sm"
                    pending={saveNamingMutation.isPending}
                    disabled={!namingValidation.valid}
                  >
                    保存命名与入库设置
                  </AsyncActionButton>
                </form>
              )}
            </CardContent>
          </Card>

          <ClassificationSection />
        </TabsContent>

        {/* 3. 搜索订阅 */}
        <TabsContent value="automation" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>搜索缓存与订阅调度默认值</CardTitle>
              <CardDescription>
                修改站点搜索缓存、TMDB 缓存时长（0 表示禁用缓存）与订阅默认调度 Cron，保存后即时生效。
              </CardDescription>
            </CardHeader>
            <CardContent>
              {appSettingsQuery.isLoading ? (
                <LoadingSkeleton rows={3} cards={0} />
              ) : appSettingsQuery.isError ? (
                <ErrorState
                  title="读取搜索订阅设置失败"
                  error={appSettingsQuery.error}
                  onRetry={() => void appSettingsQuery.refetch()}
                />
              ) : (
                <form
                  className="space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!automationValidation.valid) return
                    saveAutomationMutation.mutate()
                  }}
                >
                  {saveAutomationMutation.error && (
                    <ErrorState title="保存搜索订阅设置失败" error={saveAutomationMutation.error} />
                  )}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <label htmlFor="settings-search-cache" className="text-xs font-medium text-muted-foreground">
                        站点搜索缓存（秒，0–86400）
                      </label>
                      <Input
                        id="settings-search-cache"
                        inputMode="numeric"
                        value={searchCacheSeconds}
                        onChange={(e) => setSearchCacheSeconds(e.target.value)}
                      />
                      {automationValidation.searchCacheSeconds && (
                        <p className="text-xs text-rose-600 dark:text-rose-400">
                          {automationValidation.searchCacheSeconds}
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="settings-tmdb-cache" className="text-xs font-medium text-muted-foreground">
                        TMDB 搜索缓存（秒，0–2592000）
                      </label>
                      <Input
                        id="settings-tmdb-cache"
                        inputMode="numeric"
                        value={tmdbCacheSeconds}
                        onChange={(e) => setTmdbCacheSeconds(e.target.value)}
                      />
                      {automationValidation.tmdbCacheSeconds && (
                        <p className="text-xs text-rose-600 dark:text-rose-400">
                          {automationValidation.tmdbCacheSeconds}
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="settings-subscription-cron" className="text-xs font-medium text-muted-foreground">
                        订阅默认调度 Cron（间隔至少 5 分钟）
                      </label>
                      <Input
                        id="settings-subscription-cron"
                        value={subscriptionCron}
                        onChange={(e) => setSubscriptionCron(e.target.value)}
                        placeholder="*/30 * * * *"
                        className="font-mono text-xs"
                      />
                      {automationValidation.subscriptionCron && (
                        <p className="text-xs text-rose-600 dark:text-rose-400">
                          {automationValidation.subscriptionCron}
                        </p>
                      )}
                    </div>
                  </div>
                  <AsyncActionButton
                    type="submit"
                    size="sm"
                    pending={saveAutomationMutation.isPending}
                    disabled={!automationValidation.valid}
                  >
                    保存搜索订阅设置
                  </AsyncActionButton>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 4. 外部 API（S1-09: 撤销/删除后立即刷新，绝不锁死整页按钮） */}
        <TabsContent value="api" className="space-y-4">
          {createdToken && (
            <Card className="border-emerald-500/30 bg-emerald-500/5">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                <div className="space-y-1">
                  <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                    请立即保存新创建的 API 令牌（仅此一次完整展示）：
                  </div>
                  <div className="font-mono break-all text-foreground">{createdToken}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(createdToken)
                      toast.success('已复制 API 令牌')
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    复制
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setCreatedToken(null)}>
                    我已保存
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>外部 API 凭据</CardTitle>
                <CardDescription>为外部脚本或自动化服务签发受控范围令牌。</CardDescription>
              </div>
              <Button size="sm" onClick={() => setCreateKeyOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                新建 API 凭据
              </Button>
            </CardHeader>
            <CardContent>
              {apiKeysQuery.isLoading ? (
                <LoadingSkeleton rows={3} cards={0} />
              ) : apiKeysQuery.isError ? (
                <ErrorState title="外部 API 凭据加载失败" error={apiKeysQuery.error} />
              ) : apiKeys.length === 0 ? (
                <EmptyState
                  icon={KeyRound}
                  title="尚未创建外部 API 凭据"
                  description="创建后可使用独立令牌调用受控开放接口。"
                  actionLabel="新建 API 凭据"
                  onAction={() => setCreateKeyOpen(true)}
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {apiKeys.map((k) => (
                    <div key={k.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">{k.name}</span>
                          <Badge variant={k.revokedAt ? 'secondary' : 'success'}>
                            {k.revokedAt ? '已撤销' : '有效'}
                          </Badge>
                        </div>
                        <div className="text-muted-foreground">
                          创建于 {k.createdAt ? new Date(k.createdAt).toLocaleString('zh-CN') : '—'}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!k.revokedAt && (
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={revealKeyMutation.isPending && revealKeyMutation.variables?.id === k.id}
                            onClick={() => revealKeyMutation.mutate(k)}
                          >
                            查看明文
                          </AsyncActionButton>
                        )}
                        <Button size="sm" variant="outline" onClick={() => setCallsKeyTarget(k)}>
                          调用记录
                        </Button>
                        {!k.revokedAt && (
                          <Button size="sm" variant="outline" onClick={() => setRevokeTarget(k)}>
                            撤销
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 dark:text-rose-400"
                          onClick={() => setDeleteTarget(k)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          删除
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 5. 移动端 */}
        <TabsContent value="mobile" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-primary" />
                移动端与 PWA 安装
              </CardTitle>
              <CardDescription>
                工作台已针对 375px 手机视口与 HTTPS PWA 优化，可直接通过浏览器「添加到主屏幕」使用。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs text-muted-foreground">
              <p>
                iOS Safari：点击底部分享图标 →「添加到主屏幕」；Android Chrome / 桌面浏览器：点击下方安装按钮或地址栏安装图标。
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {pwaInstalled ? (
                  <Badge variant="success">已安装为应用</Badge>
                ) : canInstall ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      void promptInstall().then((ok) => {
                        if (ok) toast.success('已发起安装到主屏幕')
                      })
                    }}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    安装到主屏幕
                  </Button>
                ) : (
                  <Badge variant="secondary">当前浏览器未触发安装提示（需 HTTPS 或尚未支持）</Badge>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 6. 账号安全（S1-01 首页配置引导文案对齐；S1-30 改密后重新登录） */}
        <TabsContent value="security" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-primary" />
                修改管理员密码
              </CardTitle>
              <CardDescription>
                修改密码后将立即注销当前登录会话，并跳转至登录页提示使用新密码重新登录。
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="max-w-md space-y-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  changePasswordMutation.mutate()
                }}
              >
                {changePasswordMutation.error && (
                  <ErrorState title="修改密码失败" error={changePasswordMutation.error} />
                )}
                <div className="space-y-1">
                  <label htmlFor="sec-current-pw" className="text-xs font-medium text-muted-foreground">
                    当前密码
                  </label>
                  <Input
                    id="sec-current-pw"
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="sec-new-pw" className="text-xs font-medium text-muted-foreground">
                    新密码
                  </label>
                  <Input
                    id="sec-new-pw"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="sec-confirm-pw" className="text-xs font-medium text-muted-foreground">
                    确认新密码
                  </label>
                  <Input
                    id="sec-confirm-pw"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>
                <AsyncActionButton
                  type="submit"
                  size="sm"
                  pending={changePasswordMutation.isPending}
                  disabled={!currentPassword || !newPassword || !confirmPassword}
                >
                  更新密码并重新登录
                </AsyncActionButton>
              </form>
            </CardContent>
          </Card>

          <Card data-testid="admin-sessions-card">
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>管理员登录会话</CardTitle>
                <CardDescription>查看当前活跃的管理端浏览器会话，可随时撤销其他设备的登录态。</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => void adminSessionsQuery.refetch()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  刷新会话
                </Button>
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  pending={logoutCurrentMutation.isPending}
                  onClick={() => logoutCurrentMutation.mutate()}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  退出当前会话
                </AsyncActionButton>
              </div>
            </CardHeader>
            <CardContent>
              {adminSessionsQuery.isLoading ? (
                <LoadingSkeleton rows={2} cards={0} />
              ) : adminSessionsQuery.isError ? (
                <ErrorState title="读取管理员会话失败" error={adminSessionsQuery.error} />
              ) : (adminSessionsQuery.data ?? []).length === 0 ? (
                <div className="text-xs text-muted-foreground">暂无活跃管理员会话记录。</div>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(adminSessionsQuery.data ?? []).map((sess) => (
                    <div key={sess.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium text-foreground">{sess.id.slice(0, 12)}…</span>
                          {sess.current && <Badge variant="success">当前会话</Badge>}
                        </div>
                        <div className="text-muted-foreground">
                          IP {sess.ip || '—'} · 创建于 {sess.createdAt ? new Date(sess.createdAt).toLocaleString('zh-CN') : '—'}
                          {sess.expiresAt ? ` · 到期 ${new Date(sess.expiresAt).toLocaleString('zh-CN')}` : ''}
                        </div>
                        {sess.userAgent && (
                          <div className="truncate font-mono text-[11px] text-muted-foreground" title={sess.userAgent}>
                            UA：{sess.userAgent}
                          </div>
                        )}
                      </div>
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        pending={checkIdleMutation.isPending}
                        onClick={() => checkIdleMutation.mutate()}
                      >
                        检查执行条件
                      </AsyncActionButton>
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        disabled={Boolean(sess.current)}
                        pending={revokeSessionMutation.isPending && revokeSessionMutation.variables === sess.id}
                        onClick={() => revokeSessionMutation.mutate(sess.id)}
                      >
                        撤销会话
                      </AsyncActionButton>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>首页配置引导</CardTitle>
              <CardDescription>5 步初始化配置引导位于「首页」顶部，可随时前往核对完成进度。</CardDescription>
            </CardHeader>
            <CardContent>
              <Button size="sm" variant="outline" onClick={() => void navigate({ to: '/dashboard' })}>
                <ExternalLink className="h-3.5 w-3.5" />
                前往首页查看配置引导
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 7. 关于与更新（S1-23: 未挂载 docker.sock 时禁用闲时自动更新开关） */}
        <TabsContent value="about" className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>当前版本与更新检查</CardTitle>
                <CardDescription>
                  版本：{versionQuery.data?.version || 'dev'}
                </CardDescription>
              </div>
              <AsyncActionButton
                size="sm"
                variant="outline"
                pending={checkUpdateMutation.isPending}
                onClick={() => checkUpdateMutation.mutate()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                检查更新
              </AsyncActionButton>
            </CardHeader>
            <CardContent className="space-y-3 text-xs text-muted-foreground">
              {updatesQuery.data?.hasUpdate ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="warning">
                    发现新版本：{updatesQuery.data.noticeVersion || latestRelease?.version || '新版本'}
                  </Badge>
                  {updatesQuery.data.noticeVersion && (
                    <AsyncActionButton
                      size="sm"
                      variant="ghost"
                      pending={dismissNoticeMutation.isPending}
                      onClick={() => dismissNoticeMutation.mutate()}
                    >
                      已知晓此版本
                    </AsyncActionButton>
                  )}
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  当前已是最新版本
                </span>
              )}

              {latestRelease?.notes ? (
                <div
                  className="rounded-xl border border-border bg-secondary/35 p-3.5"
                  data-testid="latest-release-notes-panel"
                >
                  <button
                    type="button"
                    aria-expanded={releaseNotesOpen}
                    onClick={() => setReleaseNotesOpen((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-foreground cursor-pointer"
                  >
                    <span>
                      最新更新日志（{latestRelease.tag || `v${latestRelease.version}`}）
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      {releaseNotesOpen ? '收起' : '展开'}
                      {releaseNotesOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                  {releaseNotesOpen && (
                    <div className="mt-2.5 border-t border-border/60 pt-2.5">
                      <SafeMarkdown content={latestRelease.notes} />
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  暂无缓存的更新日志，点击右上角「检查更新」获取最新版本的发布说明。
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/25 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <Switch
                      aria-label="自动检查更新"
                      checked={autoCheckEnabled}
                      onCheckedChange={setAutoCheckEnabled}
                    />
                    <span>定时自动检查更新</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">间隔（小时）</span>
                    <Input
                      aria-label="自动检查间隔小时"
                      type="number"
                      min={1}
                      max={168}
                      value={autoCheckIntervalHours}
                      onChange={(e) => setAutoCheckIntervalHours(e.target.value)}
                      className="h-7 w-20 text-xs"
                    />
                  </div>
                </div>
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  pending={saveUpdateSettingsMutation.isPending}
                  onClick={() => saveUpdateSettingsMutation.mutate()}
                >
                  保存检查设置
                </AsyncActionButton>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-primary" />
                在线更新与闲时自动更新
              </CardTitle>
              <CardDescription>
                {onlineAvailable
                  ? '在线更新器已就绪，可通过受控临时更新容器执行不可变镜像升级。'
                  : '未挂载 docker.sock，一键在线更新不可用；仍可正常检查更新并通过宿主机 Compose 升级。'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {/* S1-23 & S17: 在线更新不可用时禁用开关；开启时提供时间段、安静时长、当前密码与风险确认 */}
              <div className="space-y-3 rounded-xl border border-border bg-secondary/40 px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-0.5 text-xs">
                    <div className="font-medium text-foreground">闲时自动更新</div>
                    <div className="text-muted-foreground">
                      {onlineAvailable
                        ? idleEnabled
                          ? `已开启 · 时间段 ${idleUpdateQuery.data?.startTime || DEFAULT_IDLE_START_TIME}–${idleUpdateQuery.data?.endTime || DEFAULT_IDLE_END_TIME} · 安静 ${idleUpdateQuery.data?.quietMinutes || DEFAULT_IDLE_QUIET_MINUTES} 分钟`
                          : '开启后将在系统空闲窗口自动拉取并切换至最新官方镜像'
                        : '需先挂载 docker.sock 并启用一键在线更新后方可开启'}
                    </div>
                  </div>
                  <Switch
                    aria-label="闲时自动更新"
                    checked={idleDraftEnabled}
                    disabled={!onlineAvailable || saveIdleUpdateMutation.isPending}
                    onCheckedChange={(checked) => {
                      setIdleDraftEnabled(checked)
                      if (!checked && idleEnabled) {
                        saveIdleUpdateMutation.mutate({ enabled: false })
                      }
                    }}
                  />
                </div>

                {onlineAvailable && idleDraftEnabled && (
                  <div
                    className="space-y-3 border-t border-border/70 pt-3 text-xs"
                    data-testid="idle-update-window-form"
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <label className="space-y-1">
                        <span className="block text-[11px] font-medium text-muted-foreground">开始时间（24 小时制 HH:mm）</span>
                        <Input
                          type="text"
                          inputMode="numeric"
                          maxLength={5}
                          placeholder="02:00"
                          aria-label="闲时开始时间"
                          value={idleStartTime}
                          onChange={(e) => setIdleStartTime(e.target.value)}
                          className="h-8 text-xs font-mono tabular-nums"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[11px] font-medium text-muted-foreground">结束时间（24 小时制 HH:mm）</span>
                        <Input
                          type="text"
                          inputMode="numeric"
                          maxLength={5}
                          placeholder="05:00"
                          aria-label="闲时结束时间"
                          value={idleEndTime}
                          onChange={(e) => setIdleEndTime(e.target.value)}
                          className="h-8 text-xs font-mono tabular-nums"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[11px] font-medium text-muted-foreground">安静时长（15–360 分钟）</span>
                        <Input
                          type="number"
                          min={15}
                          max={360}
                          step={1}
                          aria-label="安静时长（分钟）"
                          value={idleQuietMinutes}
                          onChange={(e) => setIdleQuietMinutes(e.target.value)}
                          className="h-8 text-xs font-mono"
                        />
                      </label>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input
                        type="password"
                        aria-label="闲时更新当前管理员密码"
                        value={idlePassword}
                        onChange={(e) => setIdlePassword(e.target.value)}
                        placeholder="输入当前管理员密码复核"
                        className="h-8 sm:w-56 text-xs"
                      />
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          aria-label="确认闲时自动更新风险"
                          checked={idleRiskConfirmed}
                          onChange={(e) => setIdleRiskConfirmed(e.target.checked)}
                        />
                        <span>我已确认无人值守闲时自动更新风险</span>
                      </label>
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        pending={checkIdleMutation.isPending}
                        onClick={() => checkIdleMutation.mutate()}
                      >
                        检查执行条件
                      </AsyncActionButton>
                      <AsyncActionButton
                        size="sm"
                        disabled={!idlePassword || !idleRiskConfirmed}
                        pending={saveIdleUpdateMutation.isPending}
                        onClick={() => saveIdleUpdateMutation.mutate({ enabled: true })}
                      >
                        保存闲时更新设置
                      </AsyncActionButton>
                    </div>
                    {idleCheckResult && (
                      <div className="space-y-1.5 rounded-lg border border-border bg-secondary/30 p-3 text-[11px]" data-testid="idle-check-result">
                        <div className="font-medium text-foreground">
                          闲时更新条件诊断：{idleCheckResult.ready ? '满足执行条件' : '暂不满足执行条件'}
                        </div>
                        {(idleCheckResult.conditions ?? idleCheckResult.checks ?? []).map((chk, idx) => (
                          <div key={`${chk.key || chk.name || idx}-${idx}`} className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">{chk.label || chk.name || chk.key || `检查项 ${idx + 1}`}</span>
                            <span className={chk.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                              {chk.passed ? '通过' : chk.reason || chk.message || '未通过'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* F8b 一键在线更新触发（需当前密码复核与风险确认；环境缺失时禁用） */}
              <div className="space-y-3 rounded-xl border border-border p-4 text-xs" data-testid="online-update-trigger-panel">
                <div className="font-semibold text-foreground">一键在线更新（F8b 受控更新器）</div>
                <p className="text-muted-foreground">
                  仅使用官方不可变 Docker Hub Digest 执行受控临时更新容器；更新前自动备份 Compose 与数据库，失败时保留原容器并按需回滚。
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Input
                    type="password"
                    aria-label="在线更新当前管理员密码"
                    disabled={!onlineAvailable}
                    value={updatePassword}
                    onChange={(e) => setUpdatePassword(e.target.value)}
                    placeholder="输入当前管理员密码复核"
                    className="sm:w-64 text-xs"
                  />
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!onlineAvailable}
                      checked={updateRiskConfirmed}
                      onChange={(e) => setUpdateRiskConfirmed(e.target.checked)}
                    />
                    <span>我已确认备份并了解重启风险</span>
                  </label>
                  <AsyncActionButton
                    size="sm"
                    disabled={!onlineAvailable || !updatePassword || !updateRiskConfirmed}
                    pending={triggerOnlineUpdateMutation.isPending}
                    onClick={() => triggerOnlineUpdateMutation.mutate()}
                  >
                    立即执行在线更新
                  </AsyncActionButton>
                </div>
                {onlineUpdateQuery.data?.job?.phase === 'manual_recovery' && onlineUpdateQuery.data.job.id && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
                    <span className="text-amber-800 dark:text-amber-300">
                      上次更新处于人工恢复锁定状态（任务 {onlineUpdateQuery.data.job.id}），核查宿主机状态后可手动解除互锁。
                    </span>
                    <AsyncActionButton
                      size="sm"
                      variant="outline"
                      pending={confirmRecoveryMutation.isPending}
                      onClick={() => {
                        const jid = onlineUpdateQuery.data?.job?.id
                        if (jid) confirmRecoveryMutation.mutate(jid)
                      }}
                    >
                      任务已完成人工确认
                    </AsyncActionButton>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 新建 API 凭据弹窗 */}
      <Dialog open={createKeyOpen} onOpenChange={setCreateKeyOpen}>
        <DialogContent className="max-w-[440px]">
          <DialogHeader>
            <DialogTitle>新建外部 API 凭据</DialogTitle>
            <DialogDescription>创建完成后令牌仅展示一次，请妥善保管。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {createKeyMutation.error && <ErrorState title="创建凭据失败" error={createKeyMutation.error} />}
            <div className="space-y-1">
              <label htmlFor="api-key-name" className="text-xs font-medium text-muted-foreground">
                凭据名称
              </label>
              <Input
                id="api-key-name"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="如 自动化脚本"
              />
            </div>
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">权限范围（至少选择 1 项）</div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {EXTERNAL_API_SCOPES.map((sc) => {
                  const checked = newKeyScopes.includes(sc.id)
                  return (
                    <label
                      key={sc.id}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
                        checked ? 'border-primary bg-[var(--accent-soft)]' : 'border-border'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={`权限 ${sc.id}`}
                        onChange={() =>
                          setNewKeyScopes((prev) =>
                            prev.includes(sc.id) ? prev.filter((x) => x !== sc.id) : [...prev, sc.id],
                          )
                        }
                      />
                      <span>{sc.label}</span>
                    </label>
                  )
                })}
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setCreateKeyOpen(false)}>取消</Button>
            <AsyncActionButton
              size="sm"
              pending={createKeyMutation.isPending}
              disabled={!newKeyName.trim() || newKeyScopes.length === 0}
              onClick={() => createKeyMutation.mutate()}
            >
              创建凭据
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 查看 API 凭据明文弹窗（关闭即清空） */}
      <Dialog open={Boolean(revealedKeyToken)} onOpenChange={(o) => !o && setRevealedKeyToken(null)}>
        <DialogContent className="max-w-[540px]">
          <DialogHeader>
            <DialogTitle>API 凭据明文：{revealedKeyToken?.name}</DialogTitle>
            <DialogDescription>本次披露已记录审计日志；关闭后将清空当前页面明文。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            <Input
              readOnly
              data-testid="revealed-api-token"
              aria-label="已披露 API 令牌"
              value={revealedKeyToken?.token ?? ''}
              className="font-mono text-xs"
            />
          </DialogBody>
          <DialogFooter>
            <Button size="sm" onClick={() => setRevealedKeyToken(null)}>
              关闭并清空
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* API 调用记录弹窗 */}
      <Dialog open={Boolean(callsKeyTarget)} onOpenChange={(o) => !o && setCallsKeyTarget(null)}>
        <DialogContent className="max-w-[580px]">
          <DialogHeader>
            <DialogTitle>凭据调用记录：{callsKeyTarget?.name}</DialogTitle>
            <DialogDescription>展示最近 50 条调用记录（IP 异步写入，保留最多 30 天）。</DialogDescription>
          </DialogHeader>
          <DialogBody className="text-xs">
            {apiCallsQuery.isLoading ? (
              <LoadingSkeleton rows={3} cards={0} />
            ) : (apiCallsQuery.data ?? []).length === 0 ? (
              <div className="py-4 text-center text-muted-foreground">暂无调用记录。</div>
            ) : (
              <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border">
                {(apiCallsQuery.data ?? []).map((c, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className="font-mono">{c.method} {c.path}</span>
                    <span className="text-muted-foreground">{c.clientIP || '未知 IP'} · {c.status}</span>
                  </div>
                ))}
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button size="sm" onClick={() => setCallsKeyTarget(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(o) => !o && setRevokeTarget(null)}
        title="确认撤销 API 凭据？"
        description={`撤销「${revokeTarget?.name ?? ''}」后，使用该令牌的外部请求将立即失效。`}
        confirmLabel="确认撤销"
        destructive
        pending={revokeKeyMutation.isPending}
        onConfirm={() => {
          if (revokeTarget) revokeKeyMutation.mutate(revokeTarget)
        }}
      />

      <ConfirmDialog
        open={confirmCleanupOpen}
        onOpenChange={setConfirmCleanupOpen}
        title="确认启用上传后自动清理？"
        description="仅新任务全部校验并入库后生效；有 H&R 要求或要求未知时仍须逐项确认满足做种要求，不会自动清理历史任务。"
        confirmLabel="确认启用并保存"
        pending={saveNamingMutation.isPending}
        onConfirm={() => saveNamingMutation.mutate(true)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="确认删除 API 凭据？"
        description={`删除「${deleteTarget?.name ?? ''}」后无法恢复。`}
        confirmLabel="确认删除"
        destructive
        pending={deleteKeyMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteKeyMutation.mutate(deleteTarget)
        }}
      />
    </div>
  )
}
