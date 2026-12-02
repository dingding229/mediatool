import { del, post, put, request } from './client'

export type ConnectionKind = 'open115' | 'clouddrive2' | 'qbittorrent' | 'tmdb' | 'telegram'

export interface ConnectionRecord {
  id: string
  kind: string
  name: string
  enabled: boolean
  settings: Record<string, unknown>
  secretFields: string[]
  revision: number
  lastCheckState: string
  lastCheckMessage: string
  lastCheckedAt?: string
  readiness?: {
    state: string
    nextAction: string
    reason: string
  }
}

export interface ConnectionCheckResult {
  passed: boolean
  state: string
  message: string
  reason?: string
  reused?: boolean
}

export interface ConnectionUpsertInput {
  kind: string
  name: string
  enabled: boolean
  settings: Record<string, unknown>
  secrets?: Record<string, string>
  revision?: number
}

export interface CloudAccountInfo {
  provider?: string
  accountName?: string
  usedBytes?: number
  totalBytes?: number
  vipExpireAt?: string
  authorized?: boolean
  state?: string
  message?: string
}

export interface Open115AuthSession {
  sessionId: string
  state: 'waiting' | 'scanned' | 'exchanging' | 'authorized' | 'expired' | 'cancelled' | 'failed' | string
  qrCodeImage?: string
  expiresAt: string
}

export interface ProxySettings {
  protocol: 'http' | 'socks5' | ''
  host: string
  port: number
  username: string
  tmdb: boolean
  sites: boolean
  revision: number
  configured: boolean
  hasPassword: boolean
  needsInput: boolean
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

export interface ProxyTestInput {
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

/**
 * Maps structured backend connect error reasons (S1-02) to user-facing Chinese copy.
 * Internal reason codes are never shown as raw English labels in primary UI text.
 */
export function describeConnectReason(reason?: string): ConnectReasonCopy {
  const key = (reason || '').trim().toLowerCase()
  return REASON_COPY[key] ?? REASON_COPY.unreachable!
}

export const listConnections = () => request<ConnectionRecord[]>('/integrations')

export const createConnection = (input: ConnectionUpsertInput) =>
  post<ConnectionRecord>('/integrations', {
    ...input,
    enabled: input.enabled ?? true,
  })

export const updateConnection = (id: string, input: ConnectionUpsertInput) =>
  put<ConnectionRecord>(`/integrations/${encodeURIComponent(id)}`, input)

export const deleteConnection = (id: string) =>
  del<{ deleted?: boolean }>(`/integrations/${encodeURIComponent(id)}`)

export const testConnection = (id: string) =>
  post<ConnectionCheckResult>(`/integrations/${encodeURIComponent(id)}/test`, {})

export const getCloudAccountInfo = () => request<CloudAccountInfo>('/cloud/accounts/info')

export const start115Auth = (integrationId: string) =>
  post<Open115AuthSession>(`/integrations/${encodeURIComponent(integrationId)}/115/auth/start`, {})

export const poll115Auth = (integrationId: string, sessionId: string) =>
  post<Open115AuthSession>(`/integrations/${encodeURIComponent(integrationId)}/115/auth/poll`, { sessionId })

export const cancel115Auth = (integrationId: string, sessionId: string) =>
  post<{ cancelled?: boolean }>(`/integrations/${encodeURIComponent(integrationId)}/115/auth/cancel`, { sessionId })

export const getNetworkProxy = () => request<ProxySettings>('/settings/network-proxy')

export const saveNetworkProxy = (input: ProxyUpdateInput) =>
  put<ProxySettings>('/settings/network-proxy', input)

export const testNetworkProxy = (input: ProxyTestInput = {}) =>
  post<ProxyTestResult>('/settings/network-proxy/test', input)
