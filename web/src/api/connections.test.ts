import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createConnection,
  describeConnectReason,
  isRawTechnicalMessage,
  mapCloudAccountInfo,
  splitConnectErrorDisplay,
  type CloudAccountInfoPayload,
} from './connections'

describe('Connections API, reason mapping & A2 error copy split (S1-02 / S1-12 / A2)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('maps every structured backend connect reason to distinct Chinese guidance', () => {
    const reasons = ['refused', 'timeout', 'unauthorized', 'proxy', 'dns', 'tls', 'unreachable', 'invalid'] as const
    const titles = new Set<string>()
    for (const r of reasons) {
      const copy = describeConnectReason(r)
      expect(copy.title.length).toBeGreaterThan(2)
      expect(copy.suggestion.length).toBeGreaterThan(5)
      titles.add(copy.title)
    }
    expect(titles.size).toBe(reasons.length)
    expect(describeConnectReason('unknown_code').title).toBe('目标地址不可达')
  })

  it('keeps raw English transport errors out of primary copy and inside diagnosticMessage (A2)', () => {
    const raw = 'dial tcp 192.168.1.10:19798: connect: connection refused'
    expect(isRawTechnicalMessage(raw)).toBe(true)

    const display = splitConnectErrorDisplay({
      reason: 'refused',
      message: raw,
      code: 'connect_failed',
      state: 'unavailable',
      requestId: 'req-123',
    })
    expect(display.title).toBe('目标端口拒绝连接')
    expect(display.suggestion).toContain('端口')
    expect(display.primaryDetail).toBeUndefined()
    expect(display.diagnosticMessage).toBe(raw)
    expect(display.reason).toBe('refused')
    expect(display.requestId).toBe('req-123')
  })

  it('allows Chinese business messages in primary copy while keeping diagnostics available (A2)', () => {
    const cn = '目标服务返回未授权，请重新生成访问令牌'
    expect(isRawTechnicalMessage(cn)).toBe(false)

    const display = splitConnectErrorDisplay({
      reason: 'unauthorized',
      message: cn,
    })
    expect(display.title).toBe('身份认证失败')
    expect(display.primaryDetail).toBe(cn)
    expect(display.diagnosticMessage).toBe(cn)
  })

  it('maps /api/v1/cloud/accounts/info nested info.space fields accurately (A1)', () => {
    const payload: CloudAccountInfoPayload = {
      connectionId: 'conn-115',
      connectionRevision: 3,
      note: 'ok',
      info: {
        checkedAt: '2026-12-02T04:00:00Z',
        path: '/',
        source: 'open115',
        userId: 'u1',
        userName: '测试网盘号',
        memberships: [{ identity: 'vip', level: 'VIP', expiresAt: '2027-01-01T00:00:00Z' }],
        space: { used: 1000, total: 5000, free: 4000 },
      },
    }
    const mapped = mapCloudAccountInfo(payload)
    expect(mapped.accountName).toBe('测试网盘号')
    expect(mapped.usedBytes).toBe(1000)
    expect(mapped.totalBytes).toBe(5000)
    expect(mapped.freeBytes).toBe(4000)
  })

  it('creates new connections enabled by default via openapiClient (S1-12)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            id: 'c1',
            kind: 'qbittorrent',
            name: 'qB',
            enabled: true,
            settings: {},
            secretFields: [],
            revision: 1,
            lastCheckState: '',
            lastCheckMessage: '',
            updatedAt: '2026-12-02T04:00:00Z',
            readiness: { state: 'ready', reason: '', nextAction: '' },
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await createConnection({
      kind: 'qbittorrent',
      name: 'qB',
      enabled: true,
      settings: { endpoint: 'http://127.0.0.1:8080' },
    })
    const req = fetchSpy.mock.calls[0]![0] as Request
    expect(req.headers.get('X-Requested-With')).toBe('media-tool')
    const sent = await req.json()
    expect(sent.enabled).toBe(true)
  })
})
