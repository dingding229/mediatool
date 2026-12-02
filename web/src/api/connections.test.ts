import { afterEach, describe, expect, it, vi } from 'vitest'
import { createConnection, describeConnectReason } from './connections'

describe('Connections API & reason mapping (S1-02 / S1-12)', () => {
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

  it('creates new connections enabled by default (S1-12)', async () => {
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
          },
        }),
        { status: 201 },
      ),
    )

    await createConnection({ kind: 'qbittorrent', name: 'qB', enabled: true, settings: { endpoint: 'http://127.0.0.1:8080' } })
    const sent = JSON.parse(String(fetchSpy.mock.calls[0]![1]?.body))
    expect(sent.enabled).toBe(true)
  })
})
