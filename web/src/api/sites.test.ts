import { describe, expect, it } from 'vitest'
import { aggregateSiteMetrics, mapSiteMetricRecord, siteStatusMeta, type SiteMetricRecord } from './sites'

describe('Sites metrics mapping & actionable status (S9)', () => {
  const baseRec: SiteMetricRecord = {
    accountId: 'acc-1',
    name: 'CHDBITS',
    iconUrl: '',
    enabled: true,
    state: 'failed',
    message: '登录失效，请更新 Cookie 或站点凭据',
    stale: false,
    collectedAt: '2026-11-25T07:00:49Z',
    attemptedAt: '2026-12-03T23:00:00Z',
    metrics: {
      username: 'owner',
      uploaded: 2 * 1024 ** 4,
      downloaded: 500 * 1024 ** 3,
      ratio: 4.1,
      bonus: 12000,
      level: 'Nexus Master',
      seeding: 0,
      seedingBytes: 0,
      seedingPages: 1,
      seedingComplete: true,
      partial: false,
      notes: [],
    },
  }

  it('preserves zero seeding count and bytes alongside actionable failure reason', () => {
    const mapped = mapSiteMetricRecord(baseRec)
    expect(mapped.synced).toBe(true)
    expect(mapped.seeding).toBe(0)
    expect(mapped.seedingBytes).toBe(0)

    const st = siteStatusMeta({ enabled: true, lastCheckMessage: '' }, mapped)
    expect(st.label).toBe('采集失败')
    expect(st.variant).toBe('destructive')
    expect(st.detail).toContain('登录失效')
  })

  it('handles disabled, partial, stale, and healthy states', () => {
    const mapped = mapSiteMetricRecord({ ...baseRec, state: 'succeeded', message: '' })
    expect(siteStatusMeta({ enabled: false, lastCheckMessage: '' }, mapped).label).toBe('已停用')
    expect(siteStatusMeta({ enabled: true, lastCheckMessage: '' }, mapped).label).toBe('正常')
    expect(siteStatusMeta({ enabled: true, lastCheckMessage: '' }, { ...mapped, stale: true }).label).toBe('待更新')
    expect(
      siteStatusMeta({ enabled: true, lastCheckMessage: '' }, { ...mapped, partial: true, notes: ['等级读取失败'] }).detail,
    ).toContain('等级读取失败')
  })

  it('shows a failed login check for the state the backend stores (unavailable) and the legacy one', () => {
    const mapped = mapSiteMetricRecord({ ...baseRec, state: 'succeeded', message: '' })
    for (const lastCheckState of ['unavailable', 'failed']) {
      const st = siteStatusMeta({ enabled: true, lastCheckMessage: '站点登录已失效', lastCheckState }, mapped)
      expect(st).toMatchObject({ label: '登录失效', variant: 'destructive', needsCookieUpdate: true })
    }
    for (const lastCheckState of ['ready', 'unchecked', '']) {
      expect(siteStatusMeta({ enabled: true, lastCheckMessage: '', lastCheckState }, mapped).label).toBe('正常')
    }
  })

  it('aggregates total uploaded, downloaded, seeding, and failed counts', () => {
    const m1 = mapSiteMetricRecord(baseRec)
    const m2 = mapSiteMetricRecord({
      ...baseRec,
      accountId: 'acc-2',
      state: 'succeeded',
      message: '',
      metrics: { ...baseRec.metrics!, uploaded: 1024, downloaded: 512, seeding: 5, seedingBytes: 2048 },
    })
    const sum = aggregateSiteMetrics([m1, m2])
    expect(sum.failedCount).toBe(1)
    expect(sum.syncedCount).toBe(2)
    expect(sum.totalSeeding).toBe(5)
    expect(sum.totalSeedingBytes).toBe(2048)
    expect(sum.totalUploaded).toBe(2 * 1024 ** 4 + 1024)
  })
})
