import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatBackendTotalLabel,
  formatCleanupStatus,
  formatDownloadTmdbLabel,
  getDownloadCleanupEligibility,
  listDownloadTasks,
  listTransferTasks,
} from './downloads'

describe('Downloads API totals & TMDB label (S1-16)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('formats complete TMDB <id> label in download confirmation dialog', () => {
    expect(formatDownloadTmdbLabel({ id: 693134 })).toBe('TMDB 693134')
    expect(formatDownloadTmdbLabel({ id: 0 })).toBe('TMDB 未指定')
    expect(formatDownloadTmdbLabel(null)).toBe('TMDB 未指定')
  })

  it('formats backend total count instead of current page items length', () => {
    expect(formatBackendTotalLabel(32, false)).toBe('共 32 项')
    expect(formatBackendTotalLabel(undefined, true)).toBe('共 — 项')
    expect(formatBackendTotalLabel(0, false)).toBe('共 0 项')
  })

  it('preserves paginated backend total (> 25) from /api/v1/downloads and /api/v1/transfers', async () => {
    const pageItems = Array.from({ length: 25 }, (_, i) => ({ id: `t-${i + 1}` }))
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { items: pageItems, total: 37, page: 1, pageSize: 25 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { items: pageItems.slice(0, 10), total: 29, page: 1, pageSize: 25 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )

    const dl = await listDownloadTasks({ page: 1, pageSize: 25 })
    expect(dl.items).toHaveLength(25)
    expect(dl.total).toBe(37)

    const tr = await listTransferTasks({ page: 1, pageSize: 25 })
    expect(tr.items).toHaveLength(10)
    expect(tr.total).toBe(29)
  })

  it('enforces cleanup eligibility and displays blocked/uncertain/pending states (S9)', () => {
    expect(
      getDownloadCleanupEligibility({ state: 'downloading', infoHash: 'abc', cleanupState: 'disabled' }),
    ).toMatchObject({ eligible: false, reason: expect.stringContaining('尚未入库') })

    expect(
      getDownloadCleanupEligibility({ state: 'imported', infoHash: '', cleanupState: 'disabled' }),
    ).toMatchObject({ eligible: false, reason: expect.stringContaining('Hash') })

    expect(
      getDownloadCleanupEligibility({ state: 'imported', infoHash: 'abc', cleanupState: 'blocked' }),
    ).toMatchObject({ eligible: true, isRetry: true, needsReconcile: false })

    expect(
      getDownloadCleanupEligibility({ state: 'imported', infoHash: 'abc', cleanupState: 'uncertain' }),
    ).toMatchObject({ eligible: false, needsReconcile: true })

    expect(formatCleanupStatus('blocked', '云端校验不完整')).toMatchObject({
      label: '清理被阻止',
      variant: 'destructive',
      detail: '云端校验不完整',
    })
    expect(formatCleanupStatus('disabled', '')).toBeNull()
  })
})
