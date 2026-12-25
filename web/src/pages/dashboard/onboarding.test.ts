import { describe, expect, it } from 'vitest'
import { evaluateDependencyStatus, mapOnboardingSteps } from './onboarding'

describe('Dashboard onboarding step mapper (S1-01 / S12)', () => {
  it('maps unconfigured summary to 0/5 incomplete with exact target routes', () => {
    const res = mapOnboardingSteps(null)
    expect(res.completed).toBe(0)
    expect(res.total).toBe(5)
    expect(res.complete).toBe(false)
    expect(res.steps.map((s) => ({ key: s.key, to: s.to, tab: s.tab }))).toEqual([
      { key: 'storage', to: '/connections', tab: 'storage' },
      { key: 'downloader', to: '/connections', tab: 'downloader' },
      { key: 'tmdb', to: '/connections', tab: 'aux' },
      { key: 'sites', to: '/sites', tab: 'templates' },
      { key: 'classification', to: '/settings', tab: 'naming' },
    ])
  })

  it('evaluates dependency card status consistently with backend onboarding rules', () => {
    expect(evaluateDependencyStatus([], ['open115', 'clouddrive2'])).toEqual({
      done: false,
      status: '待配置',
      variant: 'warning',
    })
    expect(
      evaluateDependencyStatus([{ kind: 'open115', enabled: false, lastCheckState: 'ready' }], ['open115']),
    ).toEqual({ done: false, status: '待配置', variant: 'warning' })
    expect(
      evaluateDependencyStatus([{ kind: 'qbittorrent', enabled: true, lastCheckState: 'unavailable' }], ['qbittorrent']),
    ).toEqual({ done: false, status: '连接异常', variant: 'destructive' })
    expect(
      evaluateDependencyStatus([{ kind: 'tmdb', enabled: true, lastCheckState: 'ready' }], ['tmdb']),
    ).toEqual({ done: true, status: '已配置', variant: 'success' })
    // Fallback when summary is null uses live connection health
    const fallback = mapOnboardingSteps(null, [
      { kind: 'open115', enabled: true, lastCheckState: 'ready' },
      { kind: 'qbittorrent', enabled: true, lastCheckState: 'unavailable' },
      { kind: 'tmdb', enabled: true, lastCheckState: 'unchecked' },
    ])
    expect(fallback.steps.find((s) => s.key === 'storage')?.done).toBe(true)
    expect(fallback.steps.find((s) => s.key === 'downloader')?.done).toBe(false)
    expect(fallback.steps.find((s) => s.key === 'tmdb')?.done).toBe(true)
  })

  it('treats probe failures as failures but not a pending first probe, and still reads legacy values', () => {
    const one = (extra: Record<string, unknown>) =>
      evaluateDependencyStatus([{ kind: 'qbittorrent', enabled: true, lastCheckState: 'unavailable', ...extra }], ['qbittorrent'])
        .status
    expect(one({ readiness: { state: 'unavailable', reason: 'last_probe_failed' } })).toBe('连接异常')
    expect(one({ readiness: { state: 'unavailable', reason: 'official_grant_missing' } })).toBe('连接异常')
    expect(one({ readiness: { state: 'unavailable', reason: 'probe_missing_or_stale' } })).toBe('已配置')
    expect(one({ lastCheckState: 'failed' })).toBe('连接异常')
    expect(one({ lastCheckState: 'passed' })).toBe('已配置')
  })

  it('maps partial and fully completed summaries accurately', () => {
    const partial = mapOnboardingSteps({
      onboarding: {
        steps: [
          { key: 'storage', done: true },
          { key: 'downloader', done: true },
          { key: 'tmdb', done: false },
          { key: 'sites', done: false },
          { key: 'classification', done: false },
        ],
        completed: 2,
        total: 5,
        complete: false,
      },
      counts: { sites: 0, subscriptions: 0, downloads: 0, mediaFiles: 0, todaySearches: 0 },
      pending: { failedJobs: 0, candidates: 0, alerts: 0, pendingTransfers: 0, manualDownloads: 0 },
    })
    expect(partial.completed).toBe(2)
    expect(partial.complete).toBe(false)

    const full = mapOnboardingSteps({
      onboarding: {
        steps: [
          { key: 'storage', done: true },
          { key: 'downloader', done: true },
          { key: 'tmdb', done: true },
          { key: 'sites', done: true },
          { key: 'classification', done: true },
        ],
        completed: 5,
        total: 5,
        complete: true,
      },
      counts: { sites: 2, subscriptions: 1, downloads: 3, mediaFiles: 10, todaySearches: 4 },
      pending: { failedJobs: 0, candidates: 0, alerts: 0, pendingTransfers: 0, manualDownloads: 0 },
    })
    expect(full.completed).toBe(5)
    expect(full.complete).toBe(true)
  })
})
