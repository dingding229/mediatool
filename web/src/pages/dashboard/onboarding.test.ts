import { describe, expect, it } from 'vitest'
import { mapOnboardingSteps } from './onboarding'

describe('Dashboard onboarding step mapper (S1-01)', () => {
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
