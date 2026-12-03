import { describe, expect, it } from 'vitest'
import { mapFileEntry, normalizeRelativeBrowsePath } from './files'
import { describeRestoreState, mapLogEntry } from './ops'
import { formatPluginInstanceLabel } from './plugins'
import { extractSiteAccountSettings, mapPtTemplates, mapSiteMetricRecord } from './sites'

describe('Batch 5 system helpers', () => {
  it('maps restore states including compensation and unknown reconciliation', () => {
    expect(describeRestoreState('succeeded')).toEqual({ label: '已完成', variant: 'success' })
    expect(describeRestoreState('compensated')).toEqual({ label: '已补偿回滚', variant: 'warning' })
    expect(describeRestoreState('failed')).toEqual({ label: '恢复失败', variant: 'destructive' })
    expect(describeRestoreState('unknown')).toEqual({ label: '状态待核对', variant: 'warning' })
    expect(describeRestoreState('')).toEqual({ label: '未执行', variant: 'secondary' })
  })

  it('distinguishes multi-instance plugins with displayName or short ID (S1-21)', () => {
    expect(
      formatPluginInstanceLabel({
        id: 'inst-abcdef1234',
        displayName: '主力签到实例',
        pluginId: 'site-checkin',
        metadata: { name: '站点签到' } as never,
      }),
    ).toBe('主力签到实例')

    expect(
      formatPluginInstanceLabel({
        id: 'abcdef123456',
        displayName: '',
        pluginId: 'hello-go',
        metadata: { name: 'Hello Go' } as never,
      }),
    ).toBe('Hello Go · #abcdef')
  })

  it('maps slog log entries including standard messages, HTTP access logs, and missing fields (S7 #4)', () => {
    const standard = mapLogEntry({
      time: '2026-12-03T12:34:56.789Z',
      level: 'warn',
      module: 'jobs',
      msg: 'queue worker retried job',
      jobId: 'job-1',
    })
    expect(standard.level).toBe('WARN')
    expect(standard.module).toBe('jobs')
    expect(standard.displayTime).not.toBe('—')
    expect(standard.isHttp).toBe(false)
    expect(standard.summary).toBe('queue worker retried job')
    expect(standard.hasExtra).toBe(true)

    const httpRow = mapLogEntry({
      time: '2026-12-03T12:35:00.000Z',
      level: 'INFO',
      module: 'playback',
      msg: 'HTTP request',
      method: 'GET',
      url: 'https://mt.002929.xyz/emby/Videos/123/stream?api_key=raw',
      status: 302,
      durationMs: 42,
      location: 'https://cdn.115.example/signed/movie.mkv',
    })
    expect(httpRow.isHttp).toBe(true)
    expect(httpRow.method).toBe('GET')
    expect(httpRow.url).toBe('https://mt.002929.xyz/emby/Videos/123/stream?api_key=raw')
    expect(httpRow.status).toBe(302)
    expect(httpRow.durationMs).toBe(42)
    expect(httpRow.location).toBe('https://cdn.115.example/signed/movie.mkv')
    expect(httpRow.summary).toContain('GET')
    expect(httpRow.summary).toContain('302')
    expect(httpRow.summary).toContain('42ms')

    const sparse = mapLogEntry({})
    expect(sparse.displayTime).toBe('—')
    expect(sparse.level).toBe('INFO')
    expect(sparse.module).toBe('app')
    expect(sparse.summary).toBe('(无消息正文)')
  })

  it('maps site metrics for synced and not_synced accounts and PT templates (S7 #3)', () => {
    const synced = mapSiteMetricRecord({
      accountId: 'acc-1',
      name: 'M-Team',
      iconUrl: '',
      enabled: true,
      state: 'synced',
      message: '',
      stale: false,
      collectedAt: '2026-12-03T10:00:00Z',
      attemptedAt: '2026-12-03T10:00:00Z',
      metrics: {
        username: 'cinephile',
        uploaded: 1099511627776,
        downloaded: 107374182400,
        ratio: 10.24,
        bonus: 51200.5,
        level: 'Elite User',
        seeding: 48,
        seedingBytes: 549755813888,
        seedingPages: 1,
        seedingComplete: true,
        partial: false,
        notes: [],
      },
    })
    expect(synced.synced).toBe(true)
    expect(synced.uploaded).toBe(1099511627776)
    expect(synced.ratio).toBe(10.24)
    expect(synced.seeding).toBe(48)
    expect(synced.level).toBe('Elite User')

    const unsynced = mapSiteMetricRecord({
      accountId: 'acc-2',
      name: 'HDSky',
      iconUrl: '',
      enabled: true,
      state: 'not_synced',
      message: '',
      stale: false,
      collectedAt: null,
      attemptedAt: null,
      metrics: null,
    })
    expect(unsynced.synced).toBe(false)
    expect(unsynced.collectedAt).toBeNull()

    const templates = mapPtTemplates({
      templates: [{ id: 'mteam', name: 'M-Team', domain: 'kp.m-team.cc', loaded: true }],
    })
    expect(templates).toEqual([{ id: 'mteam', name: 'M-Team', domain: 'kp.m-team.cc', loaded: true }])

    const extracted = extractSiteAccountSettings({
      id: 'acc-1',
      kind: 'ptsite',
      name: 'M-Team',
      enabled: true,
      revision: 1,
      settings: { siteId: 'mteam', userAgent: 'UA/1', rssUrl: 'https://rss.example' },
    } as never)
    expect(extracted.siteId).toBe('mteam')
    expect(extracted.userAgent).toBe('UA/1')
  })

  it('normalizes file browse paths to relative paths without leading slash and maps directory flag (S7 #2)', () => {
    expect(normalizeRelativeBrowsePath('/')).toBe('')
    expect(normalizeRelativeBrowsePath('.')).toBe('')
    expect(normalizeRelativeBrowsePath('')).toBe('')
    expect(normalizeRelativeBrowsePath('/Movies/2024/')).toBe('Movies/2024')
    expect(normalizeRelativeBrowsePath('Movies/Dune')).toBe('Movies/Dune')

    const entry = mapFileEntry({
      id: 'f-1',
      name: 'Movies',
      path: 'Movies',
      size: 0,
      directory: true,
      modified: 1700000000,
    })
    expect(entry.isDir).toBe(true)
    expect(entry.path).toBe('Movies')
    expect(entry.modifiedAt).toBe(new Date(1700000000 * 1000).toISOString())

    // Go Local backend returns UnixNano (19 digits); must not throw RangeError
    const nanoEntry = mapFileEntry({
      id: 'f-2',
      name: 'Owned Film.mkv',
      path: 'Owned Film.mkv',
      size: 4096,
      directory: false,
      modified: 1764770000123456789,
    })
    expect(nanoEntry.isDir).toBe(false)
    expect(nanoEntry.modifiedAt).toMatch(/^2025-12-/)
  })
})
