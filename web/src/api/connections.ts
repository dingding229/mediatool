import { CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'

export type ConnectionKind = 'open115' | 'clouddrive2' | 'qbittorrent' | 'tmdb' | 'telegram'

export type ConnectionRecord = components['schemas']['modules_integrations_Record']
export type ConnectionCheckResult = components['schemas']['modules_integrations_CheckResult'] & {
  reason?: string
}
export type Open115AuthSession = components['schemas']['modules_integrations_OfficialAuthorization']
export type ProxySettings = components['schemas']['modules_networkproxy_Record']
export type CloudAccountInfoPayload =
  paths['/api/v1/cloud/accounts/info']['get']['responses'][200]['content']['application/json']['data']
export type ProxyTestPayload =
  paths['/api/v1/settings/network-proxy/test']['post']['responses'][200]['content']['application/json']['data']

/** What a connection's saved check means to the user, independent of storage wording. */
export type ConnectionHealth = 'healthy' | 'failed' | 'unknown' | 'disabled'

export interface ConnectionHealthLike {
  enabled: boolean
  lastCheckState?: string | null
  readiness?: { state?: string; reason?: string } | null
}

/**
 * Single reading of the backend check state for every page.
 * Probes store `ready` / `unavailable` (`unchecked` before the first one);
 * `passed` / `failed` are only kept for rows written by older versions.
 * Heartbeat kinds also report `unavailable` while no valid probe exists yet,
 * which is "not checked", not a failure.
 */
export function connectionHealth(conn: ConnectionHealthLike): ConnectionHealth {
  if (!conn.enabled) return 'disabled'
  const state = conn.lastCheckState ?? ''
  const pending = conn.readiness?.reason === 'probe_missing_or_stale'
  if (state === 'failed') return 'failed'
  if (state === 'unavailable') {
    return pending && conn.readiness?.state === 'unavailable' ? 'unknown' : 'failed'
  }
  if (state === 'ready' || state === 'passed') return pending ? 'unknown' : 'healthy'
  return 'unknown'
}

export interface ConnectionUpsertInput {
  kind: string
  name: string
  enabled: boolean
  settings: Record<string, string | number | boolean | null>
  secrets?: Record<string, string>
  revision?: number
}

export interface CloudAccountInfo {
  connectionId: string
  accountName: string
  userId: string
  usedBytes: number
  totalBytes: number
  freeBytes: number
  vipExpireAt?: string | null
  note: string
}

export interface ProxyUpdateInput {
  protocol: 'http' | 'socks5'
  host: string
  port: number
  username: string
  password: string
  clearPassword: boolean
  clear: boolean
  tmdb: boolean
  sites: boolean
  revision: number
}

export type ProxyTestInput = {
  protocol?: 'http' | 'socks5' | ''
  host?: string
  port?: number
}

export interface ProxyTestResult {
  passed: boolean
  latencyMs: number
  message: string
  reason?: string
}

export interface ConnectReasonCopy {
  title: string
  suggestion: string
}

export interface ConnectErrorDisplay {
  title: string
  suggestion: string
  /** Optional Chinese business hint safe to show in primary area (never raw English technical trace). */
  primaryDetail?: string
  /** Raw backend message shown only inside collapsible「诊断信息」. */
  diagnosticMessage?: string
  reason?: string
  code?: string
  state?: string
  requestId?: string
}

const REASON_COPY: Record<string, ConnectReasonCopy> = {
  refused: {
    title: '目标端口拒绝连接',
    suggestion: '请确认目标服务已启动、端口号正确，且容器/宿主机防火墙未拦截。',
  },
  timeout: {
    title: '连接超时',
    suggestion: '请检查目标地址是否可达、内网路由或代理延迟是否过高。',
  },
  unauthorized: {
    title: '身份认证失败',
    suggestion: '请核对用户名、密码、API Token 或重新扫码授权。',
  },
  proxy: {
    title: '代理连接异常',
    suggestion: '请检查代理协议（HTTP/SOCKS5）、主机端口与代理账号密码。',
  },
  dns: {
    title: '域名解析失败',
    suggestion: '请核对填写的主机名拼写及容器 DNS 解析配置。',
  },
  tls: {
    title: 'TLS 证书校验失败',
    suggestion: '请检查 HTTPS 证书有效期或配置自定义 CA 证书路径。',
  },
  unreachable: {
    title: '目标地址不可达',
    suggestion: '请检查目标 IP、网段互通性以及服务运行状态。',
  },
  invalid: {
    title: '配置参数无效',
    suggestion: '请核对地址格式、端口范围与必填字段后重新保存。',
  },
}

const RAW_TECHNICAL_PATTERN =
  /\b(dial tcp|dial udp|connect:|connection refused|i\/o timeout|context deadline exceeded|no such host|x509:|tls:|unexpected eof|broken pipe|reset by peer|proxyconnect|lookup |errno|rpc error|grpc|http \d{3}|status \d{3}|get "|post "|put "|delete ")\b/i

/**
 * Returns true when a message looks like a raw technical / English transport error
 * that must be tucked into collapsible「诊断信息」rather than shown as primary copy (A2).
 */
export function isRawTechnicalMessage(message?: string): boolean {
  const trimmed = (message ?? '').trim()
  if (!trimmed) return true
  if (RAW_TECHNICAL_PATTERN.test(trimmed)) return true
  // Pure non-CJK messages (e.g. raw English error strings) belong in diagnostics.
  if (!/[\u4e00-\u9fff]/.test(trimmed)) return true
  return false
}

/**
 * Maps structured backend connect error reasons (S1-02) to user-facing Chinese copy.
 * Internal reason codes are never shown as raw English labels in primary UI text.
 */
export function describeConnectReason(reason?: string): ConnectReasonCopy {
  const key = (reason || '').trim().toLowerCase()
  return REASON_COPY[key] ?? REASON_COPY.unreachable!
}

/**
 * Splits a connection error into primary Chinese guidance (title + suggestion + optional Chinese
 * business hint) vs collapsible diagnostic fields (raw technical message, reason, state, code, requestId).
 */
export function splitConnectErrorDisplay(input: {
  reason?: string
  message?: string
  code?: string
  state?: string
  requestId?: string
}): ConnectErrorDisplay {
  const copy = describeConnectReason(input.reason)
  const raw = (input.message ?? '').trim()
  const showInPrimary = Boolean(raw) && !isRawTechnicalMessage(raw) && raw !== copy.title
  return {
    title: copy.title,
    suggestion: copy.suggestion,
    primaryDetail: showInPrimary ? raw : undefined,
    diagnosticMessage: raw || undefined,
    reason: input.reason || undefined,
    code: input.code || undefined,
    state: input.state || undefined,
    requestId: input.requestId || undefined,
  }
}

export function mapCloudAccountInfo(payload: CloudAccountInfoPayload): CloudAccountInfo {
  const info = payload.info
  const space = info.space
  const firstMembership = info.memberships && info.memberships.length > 0 ? info.memberships[0] : undefined
  return {
    connectionId: payload.connectionId,
    accountName: info.userName,
    userId: info.userId,
    usedBytes: space?.used ?? 0,
    totalBytes: space?.total ?? 0,
    freeBytes: space?.free ?? 0,
    vipExpireAt: firstMembership?.expiresAt ?? null,
    note: payload.note,
  }
}

export function mapProxyTestResult(payload: ProxyTestPayload): ProxyTestResult {
  return {
    passed: payload.passed,
    latencyMs: payload.latencyMs,
    message: payload.message,
    reason: 'reason' in payload && typeof payload.reason === 'string' ? payload.reason : undefined,
  }
}

export async function listConnections(): Promise<ConnectionRecord[]> {
  const res = await openapiClient.GET('/api/v1/integrations')
  return unwrap(res) ?? []
}

export async function createConnection(input: ConnectionUpsertInput): Promise<ConnectionRecord> {
  const res = await openapiClient.POST('/api/v1/integrations', {
    params: { header: CSRF_HEADER },
    body: {
      kind: input.kind,
      name: input.name,
      enabled: input.enabled ?? true,
      settings: input.settings,
      secrets: input.secrets,
      revision: input.revision,
    },
  })
  return unwrap(res)
}

export async function updateConnection(
  id: string,
  input: ConnectionUpsertInput,
): Promise<ConnectionRecord> {
  const res = await openapiClient.PUT('/api/v1/integrations/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
    body: {
      kind: input.kind,
      name: input.name,
      enabled: input.enabled,
      settings: input.settings,
      secrets: input.secrets,
      revision: input.revision,
    },
  })
  return unwrap(res)
}

export async function deleteConnection(id: string): Promise<{ deleted: boolean }> {
  const res = await openapiClient.DELETE('/api/v1/integrations/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
  })
  return unwrap(res)
}

export async function testConnection(id: string): Promise<ConnectionCheckResult> {
  const res = await openapiClient.POST('/api/v1/integrations/{id}/test', {
    params: { path: { id }, header: CSRF_HEADER },
  })
  return unwrap(res)
}

export async function getCloudAccountInfo(): Promise<CloudAccountInfo> {
  const res = await openapiClient.GET('/api/v1/cloud/accounts/info')
  return mapCloudAccountInfo(unwrap(res))
}

export async function start115Auth(integrationId: string): Promise<Open115AuthSession> {
  const res = await openapiClient.POST('/api/v1/integrations/{id}/115/auth/start', {
    params: { path: { id: integrationId }, header: CSRF_HEADER },
    body: {},
  })
  return unwrap(res)
}

export async function poll115Auth(
  integrationId: string,
  sessionId: string,
): Promise<Open115AuthSession> {
  const res = await openapiClient.POST('/api/v1/integrations/{id}/115/auth/poll', {
    params: { path: { id: integrationId }, header: CSRF_HEADER },
    body: { sessionId },
  })
  return unwrap(res)
}

export async function cancel115Auth(
  integrationId: string,
  sessionId: string,
): Promise<Open115AuthSession> {
  const res = await openapiClient.POST('/api/v1/integrations/{id}/115/auth/cancel', {
    params: { path: { id: integrationId }, header: CSRF_HEADER },
    body: { sessionId },
  })
  return unwrap(res)
}

export async function getNetworkProxy(): Promise<ProxySettings> {
  const res = await openapiClient.GET('/api/v1/settings/network-proxy')
  return unwrap(res)
}

export async function saveNetworkProxy(input: ProxyUpdateInput): Promise<ProxySettings> {
  const res = await openapiClient.PUT('/api/v1/settings/network-proxy', {
    params: { header: CSRF_HEADER },
    body: input,
  })
  return unwrap(res)
}

export async function testNetworkProxy(input: ProxyTestInput = {}): Promise<ProxyTestResult> {
  const res = await openapiClient.POST('/api/v1/settings/network-proxy/test', {
    params: { header: CSRF_HEADER },
    body: input,
  })
  return mapProxyTestResult(unwrap(res))
}

export async function revealConnectionSecrets(
  id: string,
  revision: number,
  fields: string[],
): Promise<Record<string, string>> {
  const res = await openapiClient.POST('/api/v1/integrations/{id}/secrets/reveal', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { revision, fields, confirm: true },
  })
  const data = unwrap(res) as { values?: Record<string, string> } | Record<string, string>
  if (data && typeof data === 'object' && 'values' in data && data.values && typeof data.values === 'object') {
    return data.values
  }
  return data && typeof data === 'object' ? (data as Record<string, string>) : {}
}

export interface NotificationDeliveryRow {
  id: string
  deliveryId?: string
  title: string
  body?: string
  state: string
  error?: string
  createdAt?: string
}

export function formatNotificationState(state: string): string {
  switch (state) {
    case 'sent':
    case 'succeeded':
      return '已发送'
    case 'failed':
      return '投递失败'
    case 'pending':
      return '待投递'
    case 'not_configured':
      return '未配置通知渠道'
    case 'uncertain':
      return '状态待核对'
    default:
      return state || '未知'
  }
}

export async function listNotificationHistory(page = 1, pageSize = 25): Promise<NotificationDeliveryRow[]> {
  const res = await openapiClient.GET('/api/v1/notifications', {
    params: { query: { page, pageSize } },
  })
  const data = unwrap(res)
  const rawList = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { items?: unknown[] }).items)
      ? (data as { items: unknown[] }).items
      : []
  const out: NotificationDeliveryRow[] = []
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const deliveries = Array.isArray(rec.deliveries) ? (rec.deliveries as Array<Record<string, unknown>>) : []
    const firstDel = deliveries[0]
    const deliveryId =
      typeof rec.deliveryId === 'string' && rec.deliveryId
        ? rec.deliveryId
        : typeof firstDel?.id === 'string' && firstDel.id
          ? firstDel.id
          : undefined
    const state =
      typeof rec.telegramState === 'string' && rec.telegramState
        ? rec.telegramState
        : typeof firstDel?.state === 'string' && firstDel.state
          ? firstDel.state
          : typeof rec.state === 'string' && rec.state
            ? rec.state
            : 'pending'
    const error =
      typeof rec.deliveryError === 'string' && rec.deliveryError
        ? rec.deliveryError
        : typeof firstDel?.lastError === 'string' && firstDel.lastError
          ? firstDel.lastError
          : typeof rec.lastError === 'string' && rec.lastError
            ? rec.lastError
            : undefined
    out.push({
      id: typeof rec.id === 'string' ? rec.id : String(out.length),
      deliveryId,
      title: typeof rec.title === 'string' ? rec.title : typeof rec.event === 'string' ? rec.event : '系统通知',
      body: typeof rec.body === 'string' ? rec.body : typeof rec.message === 'string' ? rec.message : undefined,
      state,
      error,
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : undefined,
    })
  }
  return out
}

export async function retryNotificationDelivery(deliveryId: string) {
  const res = await openapiClient.POST('/api/v1/notification-deliveries/{id}/retry', {
    params: { path: { id: deliveryId }, header: CSRF_HEADER },
    body: { acceptDuplicateRisk: true },
  })
  return unwrap(res)
}
