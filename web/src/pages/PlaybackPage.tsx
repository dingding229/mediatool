import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Globe,
  KeyRound,
  Layers,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Shield,
  Trash2,
  Users,
} from 'lucide-react'
import {
  addIpBlockRule,
  allowPlayerObservation,
  blockPlayerObservation,
  buildPlayerAccessPolicyPayload,
  changeMediaUserPassword,
  checkIpBlockRule,
  clearPlayerObservations,
  createMediaUser,
  deleteIpBlockRule,
  deleteMediaUser,
  describePlaybackAddress,
  formatPlayerAccessError,
  getApplicationSettings,
  getNativeSettings,
  getPlaybackIps,
  getPlaybackStatistics,
  getPlayerAccessPolicy,
  getProcessingSummary,
  listIpBlocklist,
  listLibraryMappings,
  listMediaUsers,
  listMediaUserDevices,
  listMediaUserHistory,
  listNativeSessions,
  listPlaybackEvents,
  listPlayerAccessEvents,
  listPlayerObservations,
  listProcessingTasks,
  normalizePlayerAccessMode,
  refreshNativeTmdb,
  retryNativeProbe,
  retryProcessingTasks,
  revokeMediaUserDevice,
  revokeMediaUserSessions,
  saveNativeSettings,
  savePlaybackRetentionDays,
  savePlayerAccessPolicy,
  saveProcessingSettings,
  triggerProcessingGc,
  updateIpBlockRule,
  updateMediaUser,
  type IpBlockCheckResult,
  type MediaUser,
  type PlayerAccessObservation,
  type PlayerAccessPolicy,
  type UaMatchType,
} from '@/api/playback'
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

type PlaybackTab = 'settings' | 'users' | 'players' | 'sessions' | 'processing' | 'ips' | 'ip-blocklist'
const VALID_TABS: readonly PlaybackTab[] = [
  'settings',
  'users',
  'players',
  'sessions',
  'processing',
  'ips',
  'ip-blocklist',
]

export function PlaybackPage() {
  const { activeTab: tab, setTab } = useTabSearch('settings', VALID_TABS)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // Overview state
  const [serverName, setServerName] = useState('')
  const [nativeEnabled, setNativeEnabled] = useState(true)

  // Users state
  const [userDialogOpen, setUserDialogOpen] = useState(false)
  const [newUsername, setNewUsername] = useState('')
  const [newDisplayName, setNewDisplayName] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [editUserTarget, setEditUserTarget] = useState<MediaUser | null>(null)
  const [editUserDisplayName, setEditUserDisplayName] = useState('')
  const [editUserEnabled, setEditUserEnabled] = useState(true)
  const [pwUserTarget, setPwUserTarget] = useState<MediaUser | null>(null)
  const [pwUserNext, setPwUserNext] = useState('')
  const [deleteUserTarget, setDeleteUserTarget] = useState<MediaUser | null>(null)

  // Records & IPs state
  const [statsDays, setStatsDays] = useState('7')
  const [blockCidr, setBlockCidr] = useState('')
  const [blockNote, setBlockNote] = useState('')
  const [editBlockRule, setEditBlockRule] = useState<{ id: string; network: string; note: string } | null>(null)
  const [checkIpInput, setCheckIpInput] = useState('')
  const [checkIpResult, setCheckIpResult] = useState<IpBlockCheckResult | null>(null)
  const [deleteBlockId, setDeleteBlockId] = useState<string | null>(null)

  // UA Policy state
  const [policyEnabled, setPolicyEnabled] = useState(false)
  const [policyMode, setPolicyMode] = useState<'whitelist' | 'blacklist'>('whitelist')

  // Processing: single probe retry & TMDB refresh
  const [probeAssetId, setProbeAssetId] = useState('')
  const [tmdbRefreshType, setTmdbRefreshType] = useState<'movie' | 'series'>('movie')
  const [tmdbRefreshId, setTmdbRefreshId] = useState('')
  const [tmdbRefreshSeason, setTmdbRefreshSeason] = useState('')

  // S23-02: Media user grants, maxStreams, expiresAt
  const [newUserMaxStreams, setNewUserMaxStreams] = useState('')
  const [newUserExpiresAt, setNewUserExpiresAt] = useState('')
  const [newUserGrants, setNewUserGrants] = useState<Array<{ libraryId: string; canPlay: boolean; canDownload: boolean }>>([])
  const [editUserMaxStreams, setEditUserMaxStreams] = useState('')
  const [editUserExpiresAt, setEditUserExpiresAt] = useState('')
  const [editUserGrants, setEditUserGrants] = useState<Array<{ libraryId: string; canPlay: boolean; canDownload: boolean }>>([])

  // S24: User activity drawer + UA events sub-tab
  const [activityUser, setActivityUser] = useState<MediaUser | null>(null)
  const [playersSubTab, setPlayersSubTab] = useState<'observations' | 'events'>('observations')

  // S23-03: Manual UA rule creation in players tab
  const [manualRuleList, setManualRuleList] = useState<'whitelist' | 'blacklist'>('whitelist')
  const [manualRuleLabel, setManualRuleLabel] = useState('')
  const [manualRulePattern, setManualRulePattern] = useState('')
  const [manualRuleMatchType, setManualRuleMatchType] = useState<UaMatchType>('prefix')

  // S1-32: UA observation -> allow / block dialog with matchType
  const [uaDialog, setUaDialog] = useState<{
    observation: PlayerAccessObservation
    action: 'allow' | 'block'
  } | null>(null)
  const [uaMatchType, setUaMatchType] = useState<UaMatchType>('exact')
  const [uaLabel, setUaLabel] = useState('')

  // S1-25 & S1-06: Playback settings & processing batch retry
  const [retentionDaysInput, setRetentionDaysInput] = useState('90')
  const [procEnabled, setProcEnabled] = useState(true)
  const [probeEnabled, setProbeEnabled] = useState(true)
  const [stillsEnabled, setStillsEnabled] = useState(true)
  const [taskKind, setTaskKind] = useState<'probe' | 'still'>('probe')
  const [taskStateFilter, setTaskStateFilter] = useState('all')
  const [bulkRetryOpen, setBulkRetryOpen] = useState(false)

  const nativeQuery = useQuery({
    queryKey: queryKeys.playback.settings,
    queryFn: getNativeSettings,
  })

  useEffect(() => {
    if (nativeQuery.data) {
      setServerName(nativeQuery.data.serverName || 'Media Tool')
      setNativeEnabled(nativeQuery.data.enabled)
    }
  }, [nativeQuery.data])

  const mappingsQuery = useQuery({
    queryKey: queryKeys.playback.mappings(1),
    queryFn: () => listLibraryMappings(1, 50),
    enabled: tab === 'sessions' || tab === 'settings' || tab === 'users',
  })

  const sessionsQuery = useQuery({
    queryKey: ['playback', 'sessions'],
    queryFn: listNativeSessions,
    enabled: tab === 'sessions',
  })

  const usersQuery = useQuery({
    queryKey: queryKeys.playback.users(1),
    queryFn: () => listMediaUsers(1, 25),
    enabled: tab === 'users',
  })

  const daysNum = Number(statsDays) || 7
  const statsQuery = useQuery({
    queryKey: queryKeys.playback.stats(daysNum),
    queryFn: () => getPlaybackStatistics(daysNum),
    enabled: tab === 'ips',
  })
  const eventsQuery = useQuery({
    queryKey: queryKeys.playback.events(daysNum, 1),
    queryFn: () => listPlaybackEvents(daysNum, 1, 25),
    enabled: tab === 'ips',
  })

  const ipsQuery = useQuery({
    queryKey: queryKeys.playback.ips(daysNum, 1),
    queryFn: () => getPlaybackIps(daysNum, 1, 25),
    enabled: tab === 'ips',
  })
  const ipBlocklistQuery = useQuery({
    queryKey: queryKeys.playback.ipBlocklist(1),
    queryFn: () => listIpBlocklist(1, 25),
    enabled: tab === 'ip-blocklist',
  })

  const accessPolicyQuery = useQuery({
    queryKey: queryKeys.playback.accessPolicy,
    queryFn: getPlayerAccessPolicy,
    enabled: tab === 'players',
  })
  const clearObservationsMutation = useMutation({
    mutationFn: () => clearPlayerObservations(accessPolicyQuery.data?.revision),
    onSuccess: () => {
      toast.success('已清空播放器 UA 观测记录')
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.observations })
    },
  })

  const observationsQuery = useQuery({
    queryKey: queryKeys.playback.observations(1),
    queryFn: () => listPlayerObservations(1, 25),
    enabled: tab === 'players' && playersSubTab === 'observations',
  })
  const playerEventsQuery = useQuery({
    queryKey: ['playback', 'player-events', 1],
    queryFn: () => listPlayerAccessEvents(1, 25),
    enabled: tab === 'players' && playersSubTab === 'events',
  })
  const activityDevicesQuery = useQuery({
    queryKey: ['playback', 'user-devices', activityUser?.id ?? ''],
    queryFn: () => listMediaUserDevices(activityUser!.id),
    enabled: Boolean(activityUser),
  })
  const activityHistoryQuery = useQuery({
    queryKey: ['playback', 'user-history', activityUser?.id ?? ''],
    queryFn: () => listMediaUserHistory(activityUser!.id, 1, 20),
    enabled: Boolean(activityUser),
  })

  const gcProcessingMutation = useMutation({
    mutationFn: () => triggerProcessingGc(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.processing })
      toast.success('已触发截图缓存清理任务')
    },
  })

  const processingQuery = useQuery({
    queryKey: queryKeys.playback.processing,
    queryFn: getProcessingSummary,
    enabled: tab === 'processing',
  })
  const processingTasksQuery = useQuery({
    queryKey: queryKeys.playback.processingTasks(taskKind, taskStateFilter === 'all' ? '' : taskStateFilter),
    queryFn: () =>
      listProcessingTasks({
        kind: taskKind,
        state: taskStateFilter === 'all' ? undefined : taskStateFilter,
      }),
    enabled: tab === 'processing',
  })
  const appSettingsQuery = useQuery({
    queryKey: queryKeys.playback.appSettings,
    queryFn: getApplicationSettings,
    enabled: tab === 'settings' || tab === 'processing',
  })

  useEffect(() => {
    if (appSettingsQuery.data) {
      setRetentionDaysInput(String(appSettingsQuery.data.value.playbackRetentionDays ?? 90))
    }
  }, [appSettingsQuery.data])

  useEffect(() => {
    if (processingQuery.data?.settings) {
      setProcEnabled(processingQuery.data.settings.enabled)
      setProbeEnabled(processingQuery.data.settings.probeEnabled)
      setStillsEnabled(processingQuery.data.settings.stillsEnabled)
    }
  }, [processingQuery.data])

  const saveNativeMutation = useMutation({
    mutationFn: () =>
      saveNativeSettings({
        enabled: nativeEnabled,
        serverName: serverName.trim(),
        revision: nativeQuery.data?.revision ?? 0,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.settings })
      toast.success('播放服务基本设置已保存')
    },
  })

  const createUserMutation = useMutation({
    mutationFn: () => {
      const ms = Number.parseInt(newUserMaxStreams.trim(), 10)
      return createMediaUser({
        username: newUsername.trim(),
        displayName: newDisplayName.trim() || newUsername.trim(),
        password: newPassword,
        enabled: true,
        grants: newUserGrants,
        ...(Number.isFinite(ms) && ms > 0 ? { maxStreams: ms } : {}),
        ...(newUserExpiresAt.trim() ? { expiresAt: new Date(newUserExpiresAt).toISOString() } : {}),
      })
    },
    onSuccess: () => {
      setUserDialogOpen(false)
      setNewUsername('')
      setNewDisplayName('')
      setNewPassword('')
      setNewUserMaxStreams('')
      setNewUserExpiresAt('')
      setNewUserGrants([])
      void queryClient.invalidateQueries({ queryKey: ['playback', 'users'] })
      toast.success('媒体用户已创建')
    },
  })

  const deleteUserMutation = useMutation({
    mutationFn: (u: MediaUser) => deleteMediaUser(u.id, u.revision),
    onSuccess: () => {
      setDeleteUserTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['playback', 'users'] })
      toast.success('媒体用户已删除')
    },
  })

  const addIpBlockMutation = useMutation({
    mutationFn: () =>
      addIpBlockRule({
        network: blockCidr.trim(),
        note: blockNote.trim(),
        revision: ipBlocklistQuery.data?.revision ?? 0,
        confirm: true,
      }),
    onSuccess: () => {
      setBlockCidr('')
      setBlockNote('')
      void queryClient.invalidateQueries({ queryKey: ['playback', 'ip-blocklist'] })
      toast.success('IP 封禁规则已添加')
    },
  })

  const deleteIpBlockMutation = useMutation({
    mutationFn: (id: string) => deleteIpBlockRule(id, ipBlocklistQuery.data?.revision ?? 1),
    onSuccess: () => {
      setDeleteBlockId(null)
      void queryClient.invalidateQueries({ queryKey: ['playback', 'ip-blocklist'] })
      toast.success('IP 封禁规则已移除')
    },
  })

  const updateIpBlockMutation = useMutation({
    mutationFn: () => {
      if (!editBlockRule) throw new Error('未选择规则')
      return updateIpBlockRule(editBlockRule.id, {
        network: editBlockRule.network.trim(),
        note: editBlockRule.note.trim(),
        revision: ipBlocklistQuery.data?.revision ?? 1,
        confirm: true,
      })
    },
    onSuccess: () => {
      setEditBlockRule(null)
      void queryClient.invalidateQueries({ queryKey: ['playback', 'ip-blocklist'] })
      toast.success('IP 封禁规则已更新')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '更新 IP 封禁规则失败')
    },
  })

  const checkIpBlockMutation = useMutation({
    mutationFn: () => {
      const val = checkIpInput.trim()
      return checkIpBlockRule(val.includes('/') ? { network: val } : { address: val })
    },
    onSuccess: (res) => {
      setCheckIpResult(res)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '检测 IP 规则失败')
    },
  })

  const updateUserMutation = useMutation({
    mutationFn: () => {
      if (!editUserTarget) throw new Error('未选择用户')
      const ms = Number.parseInt(editUserMaxStreams.trim(), 10)
      return updateMediaUser(editUserTarget.id, {
        username: editUserTarget.username,
        displayName: editUserDisplayName.trim() || editUserTarget.username,
        password: '',
        enabled: editUserEnabled,
        grants: editUserGrants,
        ...(Number.isFinite(ms) && ms > 0 ? { maxStreams: ms } : {}),
        ...(editUserExpiresAt.trim() ? { expiresAt: new Date(editUserExpiresAt).toISOString() } : {}),
        revision: editUserTarget.revision,
      })
    },
    onSuccess: () => {
      setEditUserTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['playback', 'users'] })
      toast.success('媒体用户已更新')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '更新媒体用户失败')
    },
  })

  const mutateSavedUaRulesMutation = useMutation({
    mutationFn: (next: {
      rules: NonNullable<PlayerAccessPolicy['rules']>
      blacklistRules: NonNullable<PlayerAccessPolicy['blacklistRules']>
    }) =>
      savePlayerAccessPolicy(
        buildPlayerAccessPolicyPayload({
          enabled: policyEnabled,
          mode: policyMode,
          rules: next.rules,
          blacklistRules: next.blacklistRules,
          revision: accessPolicyQuery.data?.revision,
        }),
      ),
    onSuccess: () => {
      setManualRuleLabel('')
      setManualRulePattern('')
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.accessPolicy })
      toast.success('播放器 UA 规则已更新')
    },
    onError: (err) => {
      toast.error(formatPlayerAccessError(err))
    },
  })

  const changeUserPwMutation = useMutation({
    mutationFn: () => {
      if (!pwUserTarget) throw new Error('未选择用户')
      return changeMediaUserPassword(pwUserTarget.id, {
        password: pwUserNext,
        revision: pwUserTarget.revision,
      })
    },
    onSuccess: () => {
      setPwUserTarget(null)
      setPwUserNext('')
      void queryClient.invalidateQueries({ queryKey: ['playback', 'users'] })
      toast.success('媒体用户密码已更新')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '修改密码失败')
    },
  })

  const revokeSessionsMutation = useMutation({
    mutationFn: async ({ userId, revision }: { userId: string; revision?: number }) => {
      let resolvedRevision = revision
      if (!resolvedRevision || resolvedRevision < 1) {
        const cached = (usersQuery.data?.items ?? []).find((u) => u.id === userId)
        resolvedRevision = cached?.revision
      }
      if (!resolvedRevision || resolvedRevision < 1) {
        const fetched = await listMediaUsers(1, 200)
        resolvedRevision = fetched.items.find((u) => u.id === userId)?.revision
      }
      if (!resolvedRevision || resolvedRevision < 1) {
        throw new Error('未能读取该媒体用户的最新版本号，请刷新页面后重试')
      }
      return revokeMediaUserSessions(userId, resolvedRevision)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['playback', 'sessions'] })
      void queryClient.invalidateQueries({ queryKey: ['playback', 'users'] })
      toast.success('已注销该用户全部会话')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '注销会话失败')
    },
  })

  const revokeDeviceMutation = useMutation({
    mutationFn: ({ userId, deviceId }: { userId: string; deviceId: string }) =>
      revokeMediaUserDevice(userId, deviceId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['playback', 'sessions'] })
      void queryClient.invalidateQueries({ queryKey: ['playback', 'users'] })
      toast.success('已撤销该设备会话')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '撤销设备失败')
    },
  })

  const savePolicyMutation = useMutation({
    mutationFn: () =>
      savePlayerAccessPolicy(
        buildPlayerAccessPolicyPayload({
          enabled: policyEnabled,
          mode: policyMode,
          rules: accessPolicyQuery.data?.rules ?? [],
          blacklistRules: accessPolicyQuery.data?.blacklistRules ?? [],
          revision: accessPolicyQuery.data?.revision ?? 1,
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.accessPolicy })
      toast.success('播放器准入策略已保存')
    },
    onError: (err) => {
      toast.error(formatPlayerAccessError(err))
    },
  })

  const retryProbeMutation = useMutation({
    mutationFn: (assetId: string) => retryNativeProbe(assetId.trim()),
    onSuccess: () => {
      setProbeAssetId('')
      void queryClient.invalidateQueries({ queryKey: ['playback', 'processing'] })
      void queryClient.invalidateQueries({ queryKey: ['playback', 'processing-tasks'] })
      toast.success('已排队重试该资产的媒体探测')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '重试探针失败')
    },
  })

  const refreshTmdbMutation = useMutation({
    mutationFn: () => {
      const idNum = Number.parseInt(tmdbRefreshId.trim(), 10)
      if (!Number.isFinite(idNum) || idNum <= 0) {
        return Promise.reject(new Error('请填写有效的 TMDB ID'))
      }
      const seasonNum = tmdbRefreshSeason.trim() ? Number.parseInt(tmdbRefreshSeason.trim(), 10) : null
      return refreshNativeTmdb({
        type: tmdbRefreshType,
        tmdbId: idNum,
        season: seasonNum !== null && Number.isFinite(seasonNum) ? seasonNum : null,
      })
    },
    onSuccess: () => {
      setTmdbRefreshId('')
      setTmdbRefreshSeason('')
      toast.success('已提交 TMDB 元数据刷新任务')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '刷新 TMDB 失败')
    },
  })

  useEffect(() => {
    if (accessPolicyQuery.data) {
      const mode = accessPolicyQuery.data.mode
      const isEnabled = mode === 'whitelist' || mode === 'blacklist' || (mode !== 'off' && Boolean(accessPolicyQuery.data.enabled))
      setPolicyEnabled(isEnabled)
      if (mode === 'whitelist' || mode === 'blacklist') {
        setPolicyMode(mode)
      } else {
        setPolicyMode(normalizePlayerAccessMode(mode))
      }
    }
  }, [accessPolicyQuery.data])

  // S1-32: Allow / block observed UA with selectable matchType (exact / prefix / contains)
  const uaRuleMutation = useMutation({
    mutationFn: () => {
      if (!uaDialog) throw new Error('未选择观测到的 UA')
      const body = {
        matchType: uaMatchType,
        label: uaLabel.trim() || uaDialog.observation.userAgent,
        userAgent: uaDialog.observation.userAgent,
        revision: accessPolicyQuery.data?.revision ?? 0,
        confirm: true,
      }
      return uaDialog.action === 'allow'
        ? allowPlayerObservation(uaDialog.observation.id, body)
        : blockPlayerObservation(uaDialog.observation.id, body)
    },
    onSuccess: () => {
      const actionText = uaDialog?.action === 'allow' ? '白名单' : '黑名单'
      setUaDialog(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.accessPolicy })
      void queryClient.invalidateQueries({ queryKey: ['playback', 'observations'] })
      toast.success(`已加入播放器${actionText}`)
    },
  })

  // S1-25: Save playbackRetentionDays inside Playback settings tab
  const saveRetentionMutation = useMutation({
    mutationFn: async () => {
      const current = appSettingsQuery.data ?? (await getApplicationSettings())
      const days = Math.max(1, Number.parseInt(retentionDaysInput, 10) || 90)
      return savePlaybackRetentionDays(current, days)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.appSettings })
      toast.success('播放统计保留天数已保存')
    },
  })

  const saveProcSettingsMutation = useMutation({
    mutationFn: () =>
      saveProcessingSettings({
        enabled: procEnabled,
        probeEnabled,
        stillsEnabled,
        revision: processingQuery.data?.settings?.revision ?? 0,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.playback.processing })
      toast.success('媒体预处理设置已保存')
    },
  })

  // S1-06: Batch retry in default "all" state; pure mutation with zero storage lock -> button always recovers
  const bulkRetryMutation = useMutation({
    mutationFn: () =>
      retryProcessingTasks({
        bulk: true,
        confirmed: true,
        kind: taskKind,
        state: taskStateFilter === 'all' ? '' : taskStateFilter,
      }),
    onSuccess: (res) => {
      setBulkRetryOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['playback', 'processing'] })
      void queryClient.invalidateQueries({ queryKey: ['playback', 'processing-tasks'] })
      toast.success(`已重新排队 ${res.queued} 项预处理任务`)
    },
    onError: (err) => {
      setBulkRetryOpen(false)
      toast.error(err instanceof Error ? err.message : '批量重试失败')
    },
  })

  const addrInfo = nativeQuery.data ? describePlaybackAddress(nativeQuery.data) : null

  return (
    <div className="space-y-5">
      <PageHeader
        title="播放服务"
        description="管理内置 Emby 兼容播放协议、媒体库映射、用户设备、播放统计、UA 访问控制与预处理设置"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void queryClient.invalidateQueries({ queryKey: ['playback'] })}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as PlaybackTab)}>
        <TabsList className="flex flex-wrap">
          <TabsTrigger value="settings">
            <Activity className="mr-1.5 h-3.5 w-3.5" />
            服务设置
          </TabsTrigger>
          <TabsTrigger value="users">
            <Users className="mr-1.5 h-3.5 w-3.5" />
            媒体用户
          </TabsTrigger>
          <TabsTrigger value="players">
            <Shield className="mr-1.5 h-3.5 w-3.5" />
            播放器准入
          </TabsTrigger>
          <TabsTrigger value="sessions">
            <Layers className="mr-1.5 h-3.5 w-3.5" />
            在线会话
          </TabsTrigger>
          <TabsTrigger value="processing">
            <Settings2 className="mr-1.5 h-3.5 w-3.5" />
            预处理
          </TabsTrigger>
          <TabsTrigger value="ips">
            <BarChart3 className="mr-1.5 h-3.5 w-3.5" />
            播放统计
          </TabsTrigger>
          <TabsTrigger value="ip-blocklist">
            <Globe className="mr-1.5 h-3.5 w-3.5" />
            IP 黑名单
          </TabsTrigger>
        </TabsList>

        {/* 1. 服务设置（S1-17 监听地址 + S1-25 播放统计保留天数） */}
        <TabsContent value="settings" className="space-y-4">
          {nativeQuery.isLoading ? (
            <LoadingSkeleton rows={4} cards={0} />
          ) : nativeQuery.isError ? (
            <ErrorState title="播放服务状态加载失败" error={nativeQuery.error} />
          ) : nativeQuery.data && addrInfo ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex-row items-center justify-between space-y-0">
                  <div>
                    <CardTitle>监听与对外访问地址</CardTitle>
                    <CardDescription className="mt-1">内置 Emby 兼容协议实时监听状态（严格 302 直链交付）</CardDescription>
                  </div>
                  <Badge variant={addrInfo.statusVariant}>{addrInfo.statusLabel}</Badge>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-secondary/60 p-3">
                      <div className="text-muted-foreground">监听地址</div>
                      <div className="mt-1 font-mono font-semibold">{nativeQuery.data.listenAddress || '0.0.0.0'}</div>
                    </div>
                    <div className="rounded-xl bg-secondary/60 p-3">
                      <div className="text-muted-foreground">监听端口</div>
                      <div className="mt-1 font-mono font-semibold tabular-nums">{nativeQuery.data.listenPort || '8096'}</div>
                    </div>
                  </div>

                  {/* S1-17: 无论是否配置公网地址，均显式展示该行与来源，并提供直达设置入口 */}
                  <div className="rounded-xl border border-border bg-secondary/40 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-muted-foreground">公网访问地址</span>
                      <Badge variant="outline">{addrInfo.sourceLabel}</Badge>
                    </div>
                    {addrInfo.missingPublicUrl ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-amber-800 dark:text-amber-300">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          未配置公网地址
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void navigate({ to: '/settings', search: { tab: 'general' } as never })}
                        >
                          前往通用与访问设置
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <div className="font-mono text-foreground break-all">{nativeQuery.data.publicUrl}</div>
                    )}
                    <div className="text-muted-foreground leading-relaxed">{addrInfo.hint}</div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>服务标识与开关</CardTitle>
                  <CardDescription>修改内置播放服务的显示名称与启用状态</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {saveNativeMutation.error && <ErrorState title="保存播放服务设置失败" error={saveNativeMutation.error} />}
                  <div className="space-y-1.5">
                    <label htmlFor="native-server-name" className="text-xs font-medium text-muted-foreground">
                      服务器显示名称
                    </label>
                    <Input
                      id="native-server-name"
                      value={serverName}
                      onChange={(e) => setServerName(e.target.value)}
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/40 px-3 py-2.5 text-xs">
                    <span>启用内置 Emby 兼容播放服务</span>
                    <Switch checked={nativeEnabled} onCheckedChange={setNativeEnabled} aria-label="启用内置播放服务" />
                  </div>
                  <AsyncActionButton
                    size="sm"
                    pending={saveNativeMutation.isPending}
                    pendingLabel="保存中..."
                    onClick={() => saveNativeMutation.mutate()}
                  >
                    保存服务设置
                  </AsyncActionButton>
                </CardContent>
              </Card>
            </div>
          ) : null}
        </TabsContent>

        {/* 2. 在线会话与设备 + 媒体库目录映射 */}
        <TabsContent value="sessions" className="space-y-4">
          <Card data-testid="playback-sessions-card">
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>在线播放会话与设备</CardTitle>
                <CardDescription>
                  实时展示当前活跃播放会话（共 {sessionsQuery.data?.total ?? 0} 条），支持按设备或按用户立即撤销。
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => void sessionsQuery.refetch()}>
                <RefreshCw className="h-3.5 w-3.5" />
                刷新会话
              </Button>
            </CardHeader>
            <CardContent>
              {sessionsQuery.isLoading ? (
                <LoadingSkeleton rows={3} cards={0} />
              ) : sessionsQuery.isError ? (
                <ErrorState title="在线会话加载失败" error={sessionsQuery.error} />
              ) : (sessionsQuery.data?.items?.length ?? 0) === 0 ? (
                <EmptyState
                  icon={Activity}
                  title="当前无在线播放会话"
                  description="当 Infuse / Emby 客户端正在播放时，设备和进度将实时显示于此并支持即时撤销。"
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(sessionsQuery.data?.items ?? []).map((s) => (
                    <div
                      key={s.id}
                      data-testid="playback-session-row"
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground">{s.itemName || s.itemId}</span>
                          <Badge variant={s.state === 'playing' ? 'success' : 'secondary'}>
                            {s.state === 'playing' ? '播放中' : s.state === 'paused' ? '已暂停' : '已停止'}
                          </Badge>
                        </div>
                        <div className="text-muted-foreground">
                          用户：{s.userName || s.userId} · 设备：{s.deviceName || s.deviceId}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {s.deviceId && (
                          <AsyncActionButton
                            size="sm"
                            variant="outline"
                            pending={
                              revokeDeviceMutation.isPending &&
                              revokeDeviceMutation.variables?.deviceId === s.deviceId
                            }
                            onClick={() => revokeDeviceMutation.mutate({ userId: s.userId, deviceId: s.deviceId })}
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            撤销设备
                          </AsyncActionButton>
                        )}
                        <AsyncActionButton
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 dark:text-rose-400"
                          pending={
                            revokeSessionsMutation.isPending &&
                            revokeSessionsMutation.variables?.userId === s.userId
                          }
                          onClick={() => revokeSessionsMutation.mutate({ userId: s.userId })}
                        >
                          注销全部会话
                        </AsyncActionButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>媒体库目录映射</CardTitle>
              <CardDescription>展示提供给 Infuse / SenPlayer 等 Emby 客户端的虚拟媒体库分类</CardDescription>
            </CardHeader>
            <CardContent>
              {mappingsQuery.isLoading ? (
                <LoadingSkeleton rows={4} cards={0} />
              ) : mappingsQuery.isError ? (
                <ErrorState title="媒体库映射加载失败" error={mappingsQuery.error} />
              ) : (mappingsQuery.data?.items?.length ?? 0) === 0 ? (
                <EmptyState icon={Layers} title="暂无媒体库映射" description="在分类管理中创建目录分类后，将自动同步到播放服务媒体库。" />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(mappingsQuery.data?.items ?? []).map((m, idx) => (
                    <div key={String(m.id ?? idx)} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-medium text-foreground">{m.name || m.groupName || m.id}</div>
                        <div className="text-muted-foreground tabular-nums">
                          {m.collectionType === 'tvshows' ? '剧集库' : '电影库'} · {m.assetCount} 项资产
                        </div>
                      </div>
                      <Badge variant="secondary">已映射</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. 用户与设备 */}
        <TabsContent value="users" className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>播放用户与设备</CardTitle>
                <CardDescription className="mt-1">共 {usersQuery.data?.total ?? 0} 位媒体播放用户</CardDescription>
              </div>
              <Button size="sm" onClick={() => setUserDialogOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                新建媒体用户
              </Button>
            </CardHeader>
            <CardContent>
              {usersQuery.isLoading ? (
                <LoadingSkeleton rows={4} cards={0} />
              ) : usersQuery.isError ? (
                <ErrorState title="用户列表加载失败" error={usersQuery.error} />
              ) : (usersQuery.data?.items?.length ?? 0) === 0 ? (
                <EmptyState
                  icon={Users}
                  title="尚无媒体播放用户"
                  description="创建播放账号后，即可在 Infuse / Emby 客户端登录浏览媒体库并 302 直链播放。"
                  actionLabel="新建媒体用户"
                  onAction={() => setUserDialogOpen(true)}
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(usersQuery.data?.items ?? []).map((u) => (
                    <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActivityUser(u)}
                            className="text-sm font-semibold text-foreground hover:text-primary hover:underline cursor-pointer"
                          >
                            {u.displayName || u.username}
                          </button>
                          <Badge variant={u.enabled ? 'success' : 'secondary'}>{u.enabled ? '启用' : '停用'}</Badge>
                        </div>
                        <div className="text-muted-foreground tabular-nums">
                          账号 {u.username} · 设备 {u.deviceCount} · 活跃会话 {u.activeSessions}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditUserTarget(u)
                            setEditUserDisplayName(u.displayName || u.username)
                            setEditUserEnabled(u.enabled)
                            setEditUserMaxStreams(u.maxStreams ? String(u.maxStreams) : '')
                            setEditUserExpiresAt(u.expiresAt ? u.expiresAt.slice(0, 16) : '')
                            setEditUserGrants(
                              (u.grants ?? []).map((g) => ({
                                libraryId: g.libraryId,
                                canPlay: Boolean(g.canPlay),
                                canDownload: Boolean(g.canDownload),
                              })),
                            )
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          编辑
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setPwUserTarget(u)
                            setPwUserNext('')
                          }}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          改密
                        </Button>
                        <AsyncActionButton
                          size="sm"
                          variant="outline"
                          pending={
                            revokeSessionsMutation.isPending &&
                            revokeSessionsMutation.variables?.userId === u.id
                          }
                          onClick={() => revokeSessionsMutation.mutate({ userId: u.id, revision: u.revision })}
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          注销会话
                        </AsyncActionButton>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                          onClick={() => setDeleteUserTarget(u)}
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

        {/* 4. 播放统计 */}
        <TabsContent value="ips" className="space-y-4">
          <div className="flex items-center justify-between">
            <Select value={statsDays} onValueChange={setStatsDays}>
              <SelectTrigger aria-label="统计天数" className="h-8 w-32 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">近 7 天</SelectItem>
                <SelectItem value="30">近 30 天</SelectItem>
                <SelectItem value="90">近 90 天</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {statsQuery.isLoading ? (
            <LoadingSkeleton rows={3} cards={4} />
          ) : statsQuery.isError ? (
            <ErrorState title="播放统计加载失败" error={statsQuery.error} />
          ) : statsQuery.data ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs text-muted-foreground">播放总次数</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">{statsQuery.data.count}</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs text-muted-foreground">观看电影</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">{statsQuery.data.movies}</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs text-muted-foreground">观看剧集</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">{statsQuery.data.series}</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs text-muted-foreground">累计时长</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">
                    {Math.round((statsQuery.data.seconds ?? 0) / 60)} 分钟
                  </div>
                </CardContent>
              </Card>
            </div>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>播放 IP 地理分布</CardTitle>
              <CardDescription>
                独立 IP{' '}
                {(ipsQuery.data && 'summary' in ipsQuery.data ? ipsQuery.data.summary?.uniqueIPs : undefined) ?? 0}{' '}
                个 · 归属地{' '}
                {(ipsQuery.data && 'summary' in ipsQuery.data ? ipsQuery.data.summary?.regions : undefined) ?? 0} 处
              </CardDescription>
            </CardHeader>
            <CardContent>
              {(ipsQuery.data?.items?.length ?? 0) === 0 ? (
                <EmptyState icon={Globe} title="暂无 IP 地理统计" description="播放记录产生后，将基于离线地理库汇总来源 IP 与地区。" />
              ) : (
                <div className="space-y-4">
                  {/* 地区分布水平条形图 */}
                  {(() => {
                    const counts = new Map<string, number>()
                    for (const row of ipsQuery.data?.items ?? []) {
                      const region = row.province || row.city || row.country || row.location || '未知地区'
                      counts.set(region, (counts.get(region) ?? 0) + (row.count ?? 0))
                    }
                    const top = Array.from(counts.entries())
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 6)
                    const max = top[0]?.[1] || 1
                    if (top.length === 0) return null
                    return (
                      <div className="space-y-2 rounded-xl border border-border bg-secondary/25 p-3 text-xs">
                        <div className="font-medium text-foreground">地区播放次数排行</div>
                        {top.map(([region, cnt]) => (
                          <div key={region} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="truncate text-foreground">{region}</span>
                              <span className="tabular-nums text-muted-foreground">{cnt} 次</span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-primary/80"
                                style={{ width: `${Math.max(4, Math.round((cnt / max) * 100))}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  })()}
                  <div className="divide-y divide-border rounded-xl border border-border">
                    {(ipsQuery.data?.items ?? []).map((row) => {
                      const region = row.location || [row.country, row.province, row.city].filter(Boolean).join(' ')
                      return (
                        <div key={row.ip} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-medium text-foreground">{row.ip}</span>
                            {region && <Badge variant="secondary">{region}</Badge>}
                            {row.isp && <span className="text-muted-foreground">{row.isp}</span>}
                          </div>
                          <span className="text-muted-foreground tabular-nums">播放 {row.count} 次</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>近期播放记录</CardTitle>
              <CardDescription>共 {eventsQuery.data?.total ?? 0} 条记录</CardDescription>
            </CardHeader>
            <CardContent>
              {(eventsQuery.data?.items?.length ?? 0) === 0 ? (
                <EmptyState icon={BarChart3} title="暂无播放记录" description="客户端发起播放后，观看记录将自动统计于此。" />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(eventsQuery.data?.items ?? []).map((ev) => (
                    <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                      <span className="font-medium text-foreground">
                        {ev.name
                          ? ev.episodeTitle
                            ? `${ev.name} · ${ev.episodeTitle}`
                            : ev.name
                          : ev.episodeTitle || ev.itemId || ev.id}
                      </span>
                      <span className="text-muted-foreground tabular-nums">{ev.client || ev.deviceName || '客户端'}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 5. 播放 IP 与封禁 */}
        <TabsContent value="ip-blocklist" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>IP 访问封禁列表</CardTitle>
              <CardDescription>封禁指定 IP 或 CIDR 网段访问内置播放服务与 STRM 302 入口</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {addIpBlockMutation.error && <ErrorState title="添加封禁规则失败" error={addIpBlockMutation.error} />}
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (blockCidr.trim()) addIpBlockMutation.mutate()
                }}
              >
                <Input
                  aria-label="封禁 IP 或网段"
                  value={blockCidr}
                  onChange={(e) => setBlockCidr(e.target.value)}
                  placeholder="如 203.0.113.10/32"
                />
                <Input
                  aria-label="封禁备注"
                  value={blockNote}
                  onChange={(e) => setBlockNote(e.target.value)}
                  placeholder="备注（可选）"
                />
                <AsyncActionButton
                  type="submit"
                  size="sm"
                  className="shrink-0"
                  pending={addIpBlockMutation.isPending}
                  disabled={!blockCidr.trim()}
                >
                  添加封禁
                </AsyncActionButton>
              </form>

              <div className="flex flex-col gap-2 rounded-xl border border-border bg-secondary/30 p-3 sm:flex-row sm:items-center">
                <Input
                  aria-label="检测 IP 或网段"
                  value={checkIpInput}
                  onChange={(e) => setCheckIpInput(e.target.value)}
                  placeholder="输入 IP 或 CIDR 检测是否命中封禁规则"
                  className="h-8 text-xs"
                />
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  pending={checkIpBlockMutation.isPending}
                  disabled={!checkIpInput.trim()}
                  onClick={() => checkIpBlockMutation.mutate()}
                >
                  <Search className="h-3.5 w-3.5" />
                  检测规则
                </AsyncActionButton>
              </div>
              {checkIpResult && (
                <div className="rounded-xl border border-border bg-secondary/20 px-3 py-2 text-xs">
                  检测结果：{checkIpResult.matched ? `已命中封禁规则（${checkIpResult.coveredBy || checkIpResult.network || checkIpResult.ruleId || '命中'}）` : '未命中任何封禁规则'}
                  {checkIpResult.affectsCurrent ? ' · 注意：该范围包含当前管理访问 IP' : ''}
                </div>
              )}

              {(ipBlocklistQuery.data?.items?.length ?? 0) === 0 ? (
                <div className="rounded-xl border border-border bg-secondary/40 px-4 py-4 text-center text-xs text-muted-foreground">
                  当前无 IP 封禁规则，可直接在上方添加 IP 或 CIDR 网段进行拦截。
                </div>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(ipBlocklistQuery.data?.items ?? []).map((rule) => (
                    <div key={rule.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                      <div>
                        <span className="font-mono font-medium text-foreground">{rule.network}</span>
                        {rule.note && <span className="ml-2 text-muted-foreground">{rule.note}</span>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setEditBlockRule({ id: rule.id, network: rule.network, note: rule.note || '' })
                          }
                        >
                          编辑
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600"
                          onClick={() => setDeleteBlockId(rule.id)}
                        >
                          移除
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 6. 播放器 UA 访问控制（S1-32） */}
        <TabsContent value="players" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>播放器准入策略</CardTitle>
              <CardDescription>控制播放器 UA 白名单/黑名单策略开关与默认模式，保存后立即生效。</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2">
                  <Switch
                    aria-label="启用播放器 UA 准入策略"
                    checked={policyEnabled}
                    onCheckedChange={setPolicyEnabled}
                  />
                  <span>启用准入策略</span>
                </label>
                <Select value={policyMode} onValueChange={(v) => setPolicyMode(normalizePlayerAccessMode(v))}>
                  <SelectTrigger aria-label="准入策略模式" className="h-8 w-40 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="whitelist">白名单模式</SelectItem>
                    <SelectItem value="blacklist">黑名单模式</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <AsyncActionButton
                size="sm"
                pending={savePolicyMutation.isPending}
                onClick={() => savePolicyMutation.mutate()}
              >
                保存准入策略
              </AsyncActionButton>
            </CardContent>
          </Card>

          <Card data-testid="saved-ua-rules-card">
            <CardHeader>
              <CardTitle>已保存 UA 规则管理</CardTitle>
              <CardDescription>
                查看、手动新增或删除白名单 / 黑名单播放器 User-Agent 匹配规则。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                className="grid grid-cols-1 gap-2 sm:grid-cols-5"
                onSubmit={(e) => {
                  e.preventDefault()
                  const pat = manualRulePattern.trim()
                  if (!pat) return
                  const curWhite = [...(accessPolicyQuery.data?.rules ?? [])]
                  const curBlack = [...(accessPolicyQuery.data?.blacklistRules ?? [])]
                  const newRule = {
                    id: '',
                    label: manualRuleLabel.trim() || pat,
                    userAgent: pat,
                    matchType: manualRuleMatchType,
                    enabled: true,
                  }
                  if (manualRuleList === 'whitelist') curWhite.push(newRule)
                  else curBlack.push(newRule)
                  mutateSavedUaRulesMutation.mutate({ rules: curWhite, blacklistRules: curBlack })
                }}
              >
                <Select
                  value={manualRuleList}
                  onValueChange={(v) => setManualRuleList(v === 'blacklist' ? 'blacklist' : 'whitelist')}
                >
                  <SelectTrigger aria-label="规则归属名单" className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="whitelist">白名单规则</SelectItem>
                    <SelectItem value="blacklist">黑名单规则</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={manualRuleMatchType}
                  onValueChange={(v) => setManualRuleMatchType(v as UaMatchType)}
                >
                  <SelectTrigger aria-label="手工规则匹配方式" className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="exact">完全匹配</SelectItem>
                    <SelectItem value="prefix">前缀匹配</SelectItem>
                    <SelectItem value="contains">包含匹配</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  aria-label="UA 规则名称"
                  value={manualRuleLabel}
                  onChange={(e) => setManualRuleLabel(e.target.value)}
                  placeholder="备注名（如 Infuse）"
                  className="text-xs"
                />
                <Input
                  aria-label="UA 匹配内容"
                  value={manualRulePattern}
                  onChange={(e) => setManualRulePattern(e.target.value)}
                  placeholder="UA 文本（如 Infuse-Direct/）"
                  className="font-mono text-xs"
                />
                <AsyncActionButton
                  type="submit"
                  size="sm"
                  pending={mutateSavedUaRulesMutation.isPending}
                  disabled={!manualRulePattern.trim()}
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加 UA 规则
                </AsyncActionButton>
              </form>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {(
                  [
                    { title: '白名单规则', kind: 'whitelist' as const, list: accessPolicyQuery.data?.rules ?? [] },
                    { title: '黑名单规则', kind: 'blacklist' as const, list: accessPolicyQuery.data?.blacklistRules ?? [] },
                  ] as const
                ).map((group) => (
                  <div key={group.kind} className="space-y-2 rounded-xl border border-border p-3">
                    <div className="flex items-center justify-between text-xs font-medium text-foreground">
                      <span>{group.title}</span>
                      <Badge variant="secondary">{group.list.length} 条</Badge>
                    </div>
                    {group.list.length === 0 ? (
                      <div className="text-xs text-muted-foreground">暂无规则</div>
                    ) : (
                      <div className="divide-y divide-border rounded-lg border border-border">
                        {group.list.map((r, idx) => (
                          <div key={r.id || `${group.kind}-${idx}`} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-medium text-foreground">{r.label || r.userAgent}</span>
                                <Badge variant="outline">
                                  {r.matchType === 'prefix' ? '前缀' : r.matchType === 'contains' ? '包含' : '完全'}
                                </Badge>
                              </div>
                              <div className="truncate font-mono text-[11px] text-muted-foreground">{r.userAgent}</div>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-rose-600 dark:text-rose-400"
                              disabled={mutateSavedUaRulesMutation.isPending}
                              onClick={() => {
                                const curWhite = [...(accessPolicyQuery.data?.rules ?? [])]
                                const curBlack = [...(accessPolicyQuery.data?.blacklistRules ?? [])]
                                if (group.kind === 'whitelist') curWhite.splice(idx, 1)
                                else curBlack.splice(idx, 1)
                                mutateSavedUaRulesMutation.mutate({ rules: curWhite, blacklistRules: curBlack })
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>
                  {playersSubTab === 'observations' ? '观测到的播放器 UA' : '播放器准入访问明细'}
                </CardTitle>
                <CardDescription className="mt-1">
                  {playersSubTab === 'observations'
                    ? '将观测到的客户端 User-Agent 加入白名单或黑名单时，可自由选择完全匹配、前缀匹配或包含匹配'
                    : '查看最近播放器访问的放行/拦截决策与来源地址'}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={playersSubTab === 'observations' ? 'default' : 'outline'}
                  onClick={() => setPlayersSubTab('observations')}
                >
                  访问汇总
                </Button>
                <Button
                  size="sm"
                  variant={playersSubTab === 'events' ? 'default' : 'outline'}
                  onClick={() => setPlayersSubTab('events')}
                >
                  访问明细
                </Button>
                {playersSubTab === 'observations' && (
                  <AsyncActionButton
                    size="sm"
                    variant="outline"
                    pending={clearObservationsMutation.isPending}
                    disabled={(observationsQuery.data?.items?.length ?? 0) === 0}
                    onClick={() => clearObservationsMutation.mutate()}
                  >
                    清空观测记录
                  </AsyncActionButton>
                )}
                <Badge variant={accessPolicyQuery.data?.enabled ? 'success' : 'secondary'}>
                  {accessPolicyQuery.data?.enabled ? '策略已启用' : '策略未启用'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {playersSubTab === 'events' ? (
                playerEventsQuery.isLoading ? (
                  <LoadingSkeleton rows={4} cards={0} />
                ) : playerEventsQuery.isError ? (
                  <ErrorState title="访问明细加载失败" error={playerEventsQuery.error} />
                ) : (playerEventsQuery.data?.items?.length ?? 0) === 0 ? (
                  <EmptyState icon={Shield} title="暂无访问明细记录" description="播放器发起播放或媒体请求后，准入放行/拒绝明细将显示于此。" />
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border">
                    {(playerEventsQuery.data?.items ?? []).map((ev, idx) => (
                      <div key={ev.id || idx} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={ev.allowed ? 'success' : 'destructive'}>{ev.allowed ? '放行' : '拦截'}</Badge>
                            <span className="truncate font-mono text-foreground">{ev.userAgent || '—'}</span>
                          </div>
                          <div className="text-muted-foreground">
                            IP {ev.clientIp || '—'} · HTTP {ev.status || '—'}
                            {ev.reason ? ` · ${ev.reason}` : ''}
                          </div>
                        </div>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {ev.createdAt ? new Date(ev.createdAt).toLocaleString('zh-CN') : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              ) : observationsQuery.isLoading ? (
                <LoadingSkeleton rows={4} cards={0} />
              ) : observationsQuery.isError ? (
                <ErrorState title="UA 观测记录加载失败" error={observationsQuery.error} />
              ) : (observationsQuery.data?.items?.length ?? 0) === 0 ? (
                <EmptyState icon={Shield} title="暂无播放器 UA 观测记录" description="播放器发起访问后，其 User-Agent 将出现在这里便于一键加白或拦截。" />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(observationsQuery.data?.items ?? []).map((obs) => (
                    <div
                      key={obs.id}
                      className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-0.5 text-xs">
                        <div className="font-mono font-medium text-foreground break-all">{obs.userAgent}</div>
                        <div className="text-muted-foreground tabular-nums">
                          放行 {obs.allowedCount} 次 · 拦截 {obs.deniedCount} 次 · 最近决定：{obs.lastAllowed ? '放行' : '拦截'}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setUaMatchType('exact')
                            setUaLabel(obs.userAgent)
                            setUaDialog({ observation: obs, action: 'allow' })
                          }}
                        >
                          加入白名单
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-rose-600 dark:text-rose-400"
                          onClick={() => {
                            setUaMatchType('exact')
                            setUaLabel(obs.userAgent)
                            setUaDialog({ observation: obs, action: 'block' })
                          }}
                        >
                          加入黑名单
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 7. 预处理与保留设置（S1-25 & S1-06） */}
        <TabsContent value="processing" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* S1-25: 播放统计保留天数 */}
            <Card>
              <CardHeader>
                <CardTitle>播放统计保留策略</CardTitle>
                <CardDescription>设置播放记录与统计数据的保留天数，超期数据自动清理</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3.5">
                {saveRetentionMutation.error && <ErrorState title="保存保留天数失败" error={saveRetentionMutation.error} />}
                <div className="space-y-1.5">
                  <label htmlFor="playback-retention-days" className="text-xs font-medium text-muted-foreground">
                    播放统计保留天数
                  </label>
                  <Input
                    id="playback-retention-days"
                    type="number"
                    min={1}
                    max={3650}
                    value={retentionDaysInput}
                    onChange={(e) => setRetentionDaysInput(e.target.value)}
                  />
                </div>
                <AsyncActionButton
                  size="sm"
                  pending={saveRetentionMutation.isPending}
                  pendingLabel="保存中..."
                  onClick={() => saveRetentionMutation.mutate()}
                >
                  保存保留天数
                </AsyncActionButton>
              </CardContent>
            </Card>

            {/* 媒体探测与剧照预处理开关 */}
            <Card>
              <CardHeader>
                <CardTitle>媒体探测与剧照预处理</CardTitle>
                <CardDescription>控制入库后自动媒体信息探测（Probe）与剧照截取（Stills）</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span>启用后台媒体预处理</span>
                  <Switch checked={procEnabled} onCheckedChange={setProcEnabled} aria-label="启用后台媒体预处理" />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span>启用媒体流信息探测</span>
                  <Switch checked={probeEnabled} onCheckedChange={setProbeEnabled} aria-label="启用媒体流信息探测" />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span>启用剧照截取</span>
                  <Switch checked={stillsEnabled} onCheckedChange={setStillsEnabled} aria-label="启用剧照截取" />
                </div>
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  pending={saveProcSettingsMutation.isPending}
                  pendingLabel="保存中..."
                  onClick={() => saveProcSettingsMutation.mutate()}
                >
                  保存预处理开关
                </AsyncActionButton>
              </CardContent>
            </Card>
          </div>

          {/* 探针单资产重试与 TMDB 元数据刷新 */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>单资产探针重试</CardTitle>
                <CardDescription>输入资产 ID 重新发起媒体流探测（ffprobe）。</CardDescription>
              </CardHeader>
              <CardContent className="flex gap-2">
                <Input
                  aria-label="探针重试资产 ID"
                  value={probeAssetId}
                  onChange={(e) => setProbeAssetId(e.target.value)}
                  placeholder="输入 assetId"
                  className="font-mono text-xs"
                />
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  pending={retryProbeMutation.isPending}
                  disabled={!probeAssetId.trim()}
                  onClick={() => retryProbeMutation.mutate(probeAssetId)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  重试探针
                </AsyncActionButton>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>TMDB 元数据刷新</CardTitle>
                <CardDescription>按 TMDB ID 触发内置播放服务的元数据与海报刷新。</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2">
                <Select
                  value={tmdbRefreshType}
                  onValueChange={(v) => setTmdbRefreshType(v === 'series' ? 'series' : 'movie')}
                >
                  <SelectTrigger aria-label="刷新媒体类型" className="h-9 w-24 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="movie">电影</SelectItem>
                    <SelectItem value="series">剧集</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  aria-label="刷新 TMDB ID"
                  inputMode="numeric"
                  value={tmdbRefreshId}
                  onChange={(e) => setTmdbRefreshId(e.target.value)}
                  placeholder="TMDB ID"
                  className="w-28 text-xs"
                />
                {tmdbRefreshType === 'series' && (
                  <Input
                    aria-label="刷新季号"
                    inputMode="numeric"
                    value={tmdbRefreshSeason}
                    onChange={(e) => setTmdbRefreshSeason(e.target.value)}
                    placeholder="季号（可选）"
                    className="w-24 text-xs"
                  />
                )}
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  pending={refreshTmdbMutation.isPending}
                  disabled={!tmdbRefreshId.trim()}
                  onClick={() => refreshTmdbMutation.mutate()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  刷新 TMDB
                </AsyncActionButton>
              </CardContent>
            </Card>
          </div>

          {/* S1-06: 预处理任务列表与默认「全部状态」批量重试（无 storage 锁） */}
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>媒体预处理任务</CardTitle>
                <CardDescription className="mt-1 tabular-nums">
                  共 {processingTasksQuery.data?.total ?? 0} 项任务 · 支持在全部状态下直接批量重试失败项
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={taskKind}
                  onValueChange={(v) => setTaskKind(v === 'still' ? 'still' : 'probe')}
                >
                  <SelectTrigger aria-label="预处理任务类型" className="h-8 w-32 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="probe">媒体探测</SelectItem>
                    <SelectItem value="still">剧照截取</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={taskStateFilter} onValueChange={setTaskStateFilter}>
                  <SelectTrigger aria-label="预处理任务状态" className="h-8 w-32 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    <SelectItem value="failed">失败</SelectItem>
                    <SelectItem value="pending">待处理</SelectItem>
                    <SelectItem value="ready">已完成</SelectItem>
                    <SelectItem value="needs_action">需人工处理</SelectItem>
                  </SelectContent>
                </Select>
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  pending={gcProcessingMutation.isPending}
                  onClick={() => gcProcessingMutation.mutate()}
                >
                  清理截图缓存
                </AsyncActionButton>
                <AsyncActionButton
                  size="sm"
                  variant="outline"
                  pending={bulkRetryMutation.isPending}
                  pendingLabel="重试中..."
                  onClick={() => setBulkRetryOpen(true)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  批量重试失败任务
                </AsyncActionButton>
              </div>
            </CardHeader>
            <CardContent>
              {processingTasksQuery.isLoading ? (
                <LoadingSkeleton rows={3} cards={0} />
              ) : processingTasksQuery.isError ? (
                <ErrorState
                  title="预处理任务列表加载失败"
                  error={processingTasksQuery.error}
                  onRetry={() => void processingTasksQuery.refetch()}
                />
              ) : (processingTasksQuery.data?.items?.length ?? 0) === 0 ? (
                <div className="rounded-xl border border-border bg-secondary/40 px-4 py-5 text-center text-xs text-muted-foreground">
                  当前筛选条件下无预处理任务
                </div>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(processingTasksQuery.data?.items ?? []).map((t) => {
                    const stateLabel =
                      t.state === 'ready'
                        ? '已完成'
                        : t.state === 'failed'
                          ? '失败'
                          : t.state === 'pending'
                            ? '待处理'
                            : t.state === 'probing'
                              ? '探测中'
                              : t.state === 'grabbing'
                                ? '截图中'
                                : t.state === 'needs_action'
                                  ? '需人工处理'
                                  : t.state === 'skipped'
                                    ? '已跳过'
                                    : t.state
                    return (
                      <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                        <span className="truncate font-medium text-foreground">{t.name || t.id}</span>
                        <Badge
                          variant={
                            t.state === 'failed' || t.state === 'needs_action'
                              ? 'destructive'
                              : t.state === 'ready'
                                ? 'success'
                                : 'secondary'
                          }
                        >
                          {stateLabel}
                        </Badge>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 媒体用户活动详情弹窗（设备 + 观看历史） */}
      <Dialog open={Boolean(activityUser)} onOpenChange={(o) => !o && setActivityUser(null)}>
        <DialogContent className="max-w-[580px]">
          <DialogHeader>
            <DialogTitle>用户活动详情：{activityUser?.displayName || activityUser?.username}</DialogTitle>
            <DialogDescription>
              账号 {activityUser?.username} · 权限 {activityUser?.grants?.length ?? 0} 项
              {activityUser?.maxStreams ? ` · 同时播放上限 ${activityUser.maxStreams}` : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="max-h-[60vh] space-y-4 overflow-y-auto text-xs">
            <div className="space-y-2">
              <div className="font-medium text-foreground">登录设备</div>
              {activityDevicesQuery.isLoading ? (
                <LoadingSkeleton rows={2} cards={0} />
              ) : (activityDevicesQuery.data?.items?.length ?? 0) === 0 ? (
                <div className="rounded-lg border border-border bg-secondary/30 p-3 text-muted-foreground">暂无设备记录</div>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {(activityDevicesQuery.data?.items ?? []).map((dev) => (
                    <div key={dev.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <div className="min-w-0">
                        <div className="font-medium text-foreground">{dev.name || dev.id}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {dev.client || '未知客户端'} · {dev.lastIp || '—'}
                        </div>
                      </div>
                      <AsyncActionButton
                        size="sm"
                        variant="outline"
                        pending={
                          revokeDeviceMutation.isPending &&
                          revokeDeviceMutation.variables?.deviceId === dev.id
                        }
                        onClick={() => {
                          if (activityUser) {
                            revokeDeviceMutation.mutate({ userId: activityUser.id, deviceId: dev.id })
                          }
                        }}
                      >
                        撤销设备
                      </AsyncActionButton>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-2">
              <div className="font-medium text-foreground">近期观看历史</div>
              {activityHistoryQuery.isLoading ? (
                <LoadingSkeleton rows={2} cards={0} />
              ) : (activityHistoryQuery.data?.items?.length ?? 0) === 0 ? (
                <div className="rounded-lg border border-border bg-secondary/30 p-3 text-muted-foreground">暂无观看历史</div>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {(activityHistoryQuery.data?.items ?? []).map((h, idx) => (
                    <div key={h.itemId || idx} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span className="truncate font-medium text-foreground">{h.name || h.itemId}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                        {h.lastPlayedAt ? new Date(h.lastPlayedAt).toLocaleString('zh-CN') : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" onClick={() => setActivityUser(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 编辑媒体用户弹窗 */}
      <Dialog open={Boolean(editUserTarget)} onOpenChange={(o) => !o && setEditUserTarget(null)}>
        <DialogContent className="max-w-[440px]">
          <DialogHeader>
            <DialogTitle>编辑媒体播放用户</DialogTitle>
            <DialogDescription>修改「{editUserTarget?.username ?? ''}」的显示名称与启用状态。</DialogDescription>
          </DialogHeader>
          <DialogBody className="max-h-[65vh] space-y-3 overflow-y-auto">
            <div className="space-y-1">
              <label htmlFor="edit-media-user-display" className="text-xs text-muted-foreground">
                显示名称
              </label>
              <Input
                id="edit-media-user-display"
                value={editUserDisplayName}
                onChange={(e) => setEditUserDisplayName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="edit-media-user-streams" className="text-xs text-muted-foreground">
                  同时播放上限（1–20，留空不限）
                </label>
                <Input
                  id="edit-media-user-streams"
                  type="number"
                  min={1}
                  max={20}
                  value={editUserMaxStreams}
                  onChange={(e) => setEditUserMaxStreams(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="edit-media-user-expires" className="text-xs text-muted-foreground">
                  账号有效期（可选）
                </label>
                <Input
                  id="edit-media-user-expires"
                  type="datetime-local"
                  value={editUserExpiresAt}
                  onChange={(e) => setEditUserExpiresAt(e.target.value)}
                />
              </div>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/40 px-3 py-2 text-xs">
              <span>启用该账号</span>
              <Switch checked={editUserEnabled} onCheckedChange={setEditUserEnabled} aria-label="启用媒体用户" />
            </div>
            {(mappingsQuery.data?.items?.length ?? 0) > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-muted-foreground">媒体库访问权限</div>
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(mappingsQuery.data?.items ?? []).map((m) => {
                    const libId = String(m.id)
                    const grant = editUserGrants.find((g) => g.libraryId === libId)
                    return (
                      <div key={libId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <label className="flex items-center gap-2 font-medium text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(grant)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setEditUserGrants((prev) => [...prev, { libraryId: libId, canPlay: true, canDownload: false }])
                              } else {
                                setEditUserGrants((prev) => prev.filter((g) => g.libraryId !== libId))
                              }
                            }}
                            className="h-3.5 w-3.5 accent-[var(--accent)]"
                          />
                          <span>{m.name || m.groupName || libId}</span>
                        </label>
                        {grant && (
                          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                            <label className="flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={grant.canPlay}
                                onChange={(e) =>
                                  setEditUserGrants((prev) =>
                                    prev.map((g) => (g.libraryId === libId ? { ...g, canPlay: e.target.checked } : g)),
                                  )
                                }
                              />
                              可播放
                            </label>
                            <label className="flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={grant.canDownload}
                                onChange={(e) =>
                                  setEditUserGrants((prev) =>
                                    prev.map((g) => (g.libraryId === libId ? { ...g, canDownload: e.target.checked } : g)),
                                  )
                                }
                              />
                              可下载
                            </label>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setEditUserTarget(null)}>
              取消
            </Button>
            <AsyncActionButton
              size="sm"
              pending={updateUserMutation.isPending}
              onClick={() => updateUserMutation.mutate()}
            >
              保存修改
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 修改媒体用户密码弹窗 */}
      <Dialog open={Boolean(pwUserTarget)} onOpenChange={(o) => !o && setPwUserTarget(null)}>
        <DialogContent className="max-w-[440px]">
          <DialogHeader>
            <DialogTitle>重置媒体用户密码</DialogTitle>
            <DialogDescription>为「{pwUserTarget?.username ?? ''}」设置新登录密码。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="reset-media-user-pw" className="text-xs text-muted-foreground">
                新密码
              </label>
              <Input
                id="reset-media-user-pw"
                type="password"
                value={pwUserNext}
                onChange={(e) => setPwUserNext(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setPwUserTarget(null)}>
              取消
            </Button>
            <AsyncActionButton
              size="sm"
              pending={changeUserPwMutation.isPending}
              disabled={!pwUserNext}
              onClick={() => changeUserPwMutation.mutate()}
            >
              确认修改密码
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 编辑 IP 封禁规则弹窗 */}
      <Dialog open={Boolean(editBlockRule)} onOpenChange={(o) => !o && setEditBlockRule(null)}>
        <DialogContent className="max-w-[440px]">
          <DialogHeader>
            <DialogTitle>编辑 IP 封禁规则</DialogTitle>
            <DialogDescription>更新 IP / CIDR 网段或备注信息。</DialogDescription>
          </DialogHeader>
          {editBlockRule && (
            <DialogBody className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="edit-ip-network" className="text-xs text-muted-foreground">
                  IP 或 CIDR 网段
                </label>
                <Input
                  id="edit-ip-network"
                  value={editBlockRule.network}
                  onChange={(e) => setEditBlockRule({ ...editBlockRule, network: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="edit-ip-note" className="text-xs text-muted-foreground">
                  备注
                </label>
                <Input
                  id="edit-ip-note"
                  value={editBlockRule.note}
                  onChange={(e) => setEditBlockRule({ ...editBlockRule, note: e.target.value })}
                />
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setEditBlockRule(null)}>
              取消
            </Button>
            <AsyncActionButton
              size="sm"
              pending={updateIpBlockMutation.isPending}
              disabled={!editBlockRule?.network.trim()}
              onClick={() => updateIpBlockMutation.mutate()}
            >
              保存规则
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新建媒体用户弹窗 */}
      <Dialog open={userDialogOpen} onOpenChange={setUserDialogOpen}>
        <DialogContent className="max-w-[460px]">
          <DialogHeader>
            <DialogTitle>新建媒体播放用户</DialogTitle>
            <DialogDescription>创建用于 Emby / Infuse / SenPlayer 登录的播放账号。</DialogDescription>
          </DialogHeader>
          <DialogBody className="max-h-[65vh] space-y-3 overflow-y-auto">
            {createUserMutation.error && <ErrorState title="创建用户失败" error={createUserMutation.error} />}
            <div className="space-y-1">
              <label htmlFor="media-user-name" className="text-xs text-muted-foreground">
                用户名
              </label>
              <Input id="media-user-name" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label htmlFor="media-user-display" className="text-xs text-muted-foreground">
                显示名称
              </label>
              <Input id="media-user-display" value={newDisplayName} onChange={(e) => setNewDisplayName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label htmlFor="media-user-pass" className="text-xs text-muted-foreground">
                初始密码
              </label>
              <Input
                id="media-user-pass"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="media-user-streams" className="text-xs text-muted-foreground">
                  同时播放上限（1–20，可选）
                </label>
                <Input
                  id="media-user-streams"
                  type="number"
                  min={1}
                  max={20}
                  value={newUserMaxStreams}
                  onChange={(e) => setNewUserMaxStreams(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="media-user-expires" className="text-xs text-muted-foreground">
                  账号有效期（可选）
                </label>
                <Input
                  id="media-user-expires"
                  type="datetime-local"
                  value={newUserExpiresAt}
                  onChange={(e) => setNewUserExpiresAt(e.target.value)}
                />
              </div>
            </div>
            {(mappingsQuery.data?.items?.length ?? 0) > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-muted-foreground">媒体库访问权限</div>
                <div className="divide-y divide-border rounded-xl border border-border">
                  {(mappingsQuery.data?.items ?? []).map((m) => {
                    const libId = String(m.id)
                    const grant = newUserGrants.find((g) => g.libraryId === libId)
                    return (
                      <div key={libId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <label className="flex items-center gap-2 font-medium text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(grant)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setNewUserGrants((prev) => [...prev, { libraryId: libId, canPlay: true, canDownload: false }])
                              } else {
                                setNewUserGrants((prev) => prev.filter((g) => g.libraryId !== libId))
                              }
                            }}
                            className="h-3.5 w-3.5 accent-[var(--accent)]"
                          />
                          <span>{m.name || m.groupName || libId}</span>
                        </label>
                        {grant && (
                          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                            <label className="flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={grant.canPlay}
                                onChange={(e) =>
                                  setNewUserGrants((prev) =>
                                    prev.map((g) => (g.libraryId === libId ? { ...g, canPlay: e.target.checked } : g)),
                                  )
                                }
                              />
                              可播放
                            </label>
                            <label className="flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={grant.canDownload}
                                onChange={(e) =>
                                  setNewUserGrants((prev) =>
                                    prev.map((g) => (g.libraryId === libId ? { ...g, canDownload: e.target.checked } : g)),
                                  )
                                }
                              />
                              可下载
                            </label>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setUserDialogOpen(false)}>
              取消
            </Button>
            <AsyncActionButton
              size="sm"
              pending={createUserMutation.isPending}
              disabled={!newUsername.trim() || !newPassword}
              onClick={() => createUserMutation.mutate()}
            >
              创建用户
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* S1-32: UA 加入白/黑名单弹窗（可选 matchType） */}
      <Dialog open={Boolean(uaDialog)} onOpenChange={(o) => !o && setUaDialog(null)}>
        <DialogContent className="max-w-[500px]">
          <DialogHeader>
            <DialogTitle>{uaDialog?.action === 'allow' ? '加入播放器白名单' : '加入播放器黑名单'}</DialogTitle>
            <DialogDescription>选择 User-Agent 匹配方式并保存至访问控制策略。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            {uaRuleMutation.error && <ErrorState title="保存 UA 规则失败" error={uaRuleMutation.error} />}
            <div className="rounded-lg border border-border bg-secondary/45 px-3 py-2 font-mono text-xs break-all">
              {uaDialog?.observation.userAgent}
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">匹配方式</label>
              <Select value={uaMatchType} onValueChange={(v) => setUaMatchType(v as UaMatchType)}>
                <SelectTrigger aria-label="UA 匹配方式">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="exact">完全匹配</SelectItem>
                  <SelectItem value="prefix">前缀匹配</SelectItem>
                  <SelectItem value="contains">包含匹配</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="ua-rule-label" className="text-xs font-medium text-muted-foreground">
                规则备注名称
              </label>
              <Input id="ua-rule-label" value={uaLabel} onChange={(e) => setUaLabel(e.target.value)} />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setUaDialog(null)}>
              取消
            </Button>
            <AsyncActionButton
              size="sm"
              pending={uaRuleMutation.isPending}
              pendingLabel="保存中..."
              onClick={() => uaRuleMutation.mutate()}
            >
              确认加入
            </AsyncActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteUserTarget)}
        onOpenChange={(o) => !o && setDeleteUserTarget(null)}
        title="确认删除媒体用户？"
        description={`将删除用户「${deleteUserTarget?.username ?? ''}」并吊销其所有设备会话。`}
        confirmLabel="确认删除"
        destructive
        pending={deleteUserMutation.isPending}
        onConfirm={() => {
          if (deleteUserTarget) deleteUserMutation.mutate(deleteUserTarget)
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteBlockId)}
        onOpenChange={(o) => !o && setDeleteBlockId(null)}
        title="确认移除 IP 封禁规则？"
        description="移除后该 IP/网段将恢复访问播放服务。"
        confirmLabel="确认移除"
        destructive
        pending={deleteIpBlockMutation.isPending}
        onConfirm={() => {
          if (deleteBlockId) deleteIpBlockMutation.mutate(deleteBlockId)
        }}
      />

      <ConfirmDialog
        open={bulkRetryOpen}
        onOpenChange={setBulkRetryOpen}
        title="确认批量重试失败的预处理任务？"
        description="将把符合当前筛选条件的失败任务重新排队处理，提交后按钮自动恢复可用。"
        confirmLabel="确认批量重试"
        pending={bulkRetryMutation.isPending}
        onConfirm={() => bulkRetryMutation.mutate()}
      />
    </div>
  )
}
