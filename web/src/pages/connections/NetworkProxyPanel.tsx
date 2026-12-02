import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Globe, Wifi } from 'lucide-react'
import {
  getNetworkProxy,
  saveNetworkProxy,
  splitConnectErrorDisplay,
  testNetworkProxy,
  type ProxyTestResult,
} from '@/api/connections'
import { queryKeys } from '@/api/query-client'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { ErrorState, LoadingSkeleton } from '@/components/common/StateViews'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from '@/components/ui/sonner'

export function NetworkProxyPanel() {
  const queryClient = useQueryClient()
  const proxyQuery = useQuery({
    queryKey: queryKeys.connections.networkProxy,
    queryFn: getNetworkProxy,
  })

  const [protocol, setProtocol] = useState<'http' | 'socks5'>('http')
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [clearPassword, setClearPassword] = useState(false)
  const [tmdb, setTmdb] = useState(false)
  const [sites, setSites] = useState(false)
  const [clearAll, setClearAll] = useState(false)
  const [testResult, setTestResult] = useState<ProxyTestResult | null>(null)
  const [showTestDiag, setShowTestDiag] = useState(false)

  useEffect(() => {
    const d = proxyQuery.data
    if (!d) return
    setProtocol(d.protocol === 'socks5' ? 'socks5' : 'http')
    setHost(d.host || '')
    setPort(d.port > 0 ? String(d.port) : '')
    setUsername(d.username || '')
    setPassword('')
    setClearPassword(false)
    setTmdb(Boolean(d.tmdb))
    setSites(Boolean(d.sites))
    setClearAll(false)
  }, [proxyQuery.data])

  const saved = proxyQuery.data
  const portNum = Number.parseInt(port, 10)
  const hostChanged = Boolean(saved && saved.host && host.trim() !== saved.host)
  const needsReenterPassword = hostChanged && Boolean(saved?.hasPassword) && !password && !clearPassword && !clearAll
  const canSave =
    clearAll ||
    (host.trim().length > 0 && Number.isFinite(portNum) && portNum >= 1 && portNum <= 65535 && !needsReenterPassword)

  const saveMutation = useMutation({
    mutationFn: () =>
      saveNetworkProxy({
        protocol,
        host: clearAll ? '' : host.trim(),
        port: clearAll ? 0 : portNum,
        username: clearAll ? '' : username.trim(),
        password: clearAll || clearPassword ? '' : password,
        clearPassword: clearAll ? false : clearPassword,
        clear: clearAll,
        tmdb: clearAll ? false : tmdb,
        sites: clearAll ? false : sites,
        revision: saved?.revision ?? 0,
      }),
    onSuccess: async (updated) => {
      queryClient.setQueryData(queryKeys.connections.networkProxy, updated)
      setPassword('')
      setClearPassword(false)
      setClearAll(false)
      toast.success('网络代理配置已保存')
    },
  })

  const testMutation = useMutation({
    mutationFn: () =>
      testNetworkProxy(
        host.trim() && Number.isFinite(portNum) && portNum >= 1 && portNum <= 65535
          ? { protocol, host: host.trim(), port: portNum }
          : {},
      ),
    onSuccess: (res) => {
      setTestResult(res)
      setShowTestDiag(false)
      if (res.passed) {
        toast.success(`代理连通正常（${res.latencyMs} ms）`)
      }
    },
  })

  if (proxyQuery.isLoading) {
    return <LoadingSkeleton rows={3} cards={0} />
  }

  if (proxyQuery.isError) {
    return <ErrorState title="网络代理配置加载失败" error={proxyQuery.error} onRetry={() => void proxyQuery.refetch()} />
  }

  const testErrorDisplay =
    testResult && !testResult.passed
      ? splitConnectErrorDisplay({
          reason: testResult.reason,
          message: testResult.message,
        })
      : null

  return (
    <section aria-label="网络代理">
      <Card>
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-primary" />
              网络代理
            </CardTitle>
            <CardDescription className="mt-1">
              为 TMDB 元数据刮削或 PT 站点请求配置 HTTP / SOCKS5 代理，密码加密保存不回显
            </CardDescription>
          </div>
          <Badge variant={saved?.configured ? 'success' : 'secondary'}>
            {saved?.configured ? '已配置' : '未配置'}
          </Badge>
        </CardHeader>

        <CardContent className="space-y-4">
          {saved?.needsInput && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>旧格式或无法识别的配置已保留，请重新填写代理主机与端口后再保存。</span>
            </div>
          )}

          {saveMutation.error && <ErrorState title="保存代理设置失败" error={saveMutation.error} />}
          {testMutation.error && <ErrorState title="代理连通性测试失败" error={testMutation.error} />}

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">代理协议</label>
              <Select value={protocol} onValueChange={(v) => setProtocol(v as 'http' | 'socks5')}>
                <SelectTrigger aria-label="代理协议">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="http">HTTP</SelectItem>
                  <SelectItem value="socks5">SOCKS5</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="proxy-host" className="text-xs font-medium text-muted-foreground">
                代理主机
              </label>
              <Input
                id="proxy-host"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="例如 192.168.1.2 或 proxy.local"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="proxy-port" className="text-xs font-medium text-muted-foreground">
                代理端口
              </label>
              <Input
                id="proxy-port"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="例如 7890"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="proxy-username" className="text-xs font-medium text-muted-foreground">
                代理用户名
              </label>
              <Input
                id="proxy-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="可选"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="proxy-password" className="text-xs font-medium text-muted-foreground">
                代理密码
              </label>
              <Input
                id="proxy-password"
                type="password"
                autoComplete="new-password"
                value={password}
                disabled={clearPassword}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={saved?.hasPassword ? '留空表示保留已保存密码' : '可选'}
              />
              {needsReenterPassword && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  修改代理主机后需重新填写代理密码，或勾选下方「清除已保存的代理密码」。
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1 rounded-xl border border-border bg-secondary/35 p-3 text-xs">
            <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={tmdb}
                onChange={(e) => setTmdb(e.target.checked)}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              <span>TMDB查询与海报使用代理</span>
            </label>
            <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={sites}
                onChange={(e) => setSites(e.target.checked)}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              <span>PT站点请求使用代理</span>
            </label>
            {saved?.hasPassword && (
              <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={clearPassword}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setClearPassword(checked)
                    if (checked) setPassword('')
                  }}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                <span>清除已保存的代理密码</span>
              </label>
            )}
            <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-rose-700 dark:text-rose-300">
              <input
                type="checkbox"
                checked={clearAll}
                onChange={(e) => setClearAll(e.target.checked)}
                className="h-4 w-4 rounded border-border accent-rose-600"
              />
              <span>清空全部代理配置</span>
            </label>
          </div>

          {testResult && (
            <div
              role="status"
              className={
                testResult.passed
                  ? 'rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300'
                  : 'rounded-xl border border-rose-500/30 bg-rose-500/[0.06] p-3 text-xs text-rose-700 dark:text-rose-300 space-y-1.5'
              }
            >
              {testResult.passed ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {testResult.message}
                  </span>
                  <span className="font-mono tabular-nums">{testResult.latencyMs} ms</span>
                </div>
              ) : testErrorDisplay ? (
                <>
                  <div className="font-semibold">{testErrorDisplay.title}</div>
                  {testErrorDisplay.primaryDetail && <div>{testErrorDisplay.primaryDetail}</div>}
                  <div className="text-muted-foreground">{testErrorDisplay.suggestion}</div>
                  {(testErrorDisplay.reason || testErrorDisplay.diagnosticMessage) && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowTestDiag((v) => !v)}
                        className="text-[11px] text-muted-foreground underline cursor-pointer"
                      >
                        {showTestDiag ? '收起诊断信息' : '诊断信息'}
                      </button>
                      {showTestDiag && (
                        <div className="mt-1.5 space-y-0.5 rounded-lg border border-border bg-card px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground break-all">
                          {testErrorDisplay.reason && <div>原因分类：{testErrorDisplay.reason}</div>}
                          <div>探测耗时：{testResult.latencyMs} ms</div>
                          {testErrorDisplay.diagnosticMessage && (
                            <div>原始信息：{testErrorDisplay.diagnosticMessage}</div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : null}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <AsyncActionButton
              size="sm"
              disabled={!canSave}
              pending={saveMutation.isPending}
              pendingLabel="保存中..."
              onClick={() => saveMutation.mutate()}
            >
              保存代理设置
            </AsyncActionButton>
            <AsyncActionButton
              size="sm"
              variant="outline"
              disabled={!host.trim() && !saved?.configured}
              pending={testMutation.isPending}
              pendingLabel="测试中..."
              onClick={() => testMutation.mutate()}
            >
              <Wifi className="h-3.5 w-3.5" />
              测试代理连通性
            </AsyncActionButton>
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
