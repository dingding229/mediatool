import { afterEach, describe, expect, it, vi } from 'vitest'
import { APIError } from './client'
import {
  buildBatchConfirmPlan,
  canRemoveHistory,
  classifyScanSubmitError,
  historyAction,
  startLibraryScan,
  type LibraryCandidate,
  type LibraryRecognition,
} from './organize'

function makeCandidate(overrides: Partial<LibraryCandidate> = {}): LibraryCandidate {
  return {
    id: 'cand-1',
    filename: 'Dune.Part.Two.2024.2160p.mkv',
    path: '/115/Dune.Part.Two.2024.2160p.mkv',
    size: 1024,
    state: 'pending',
    revision: 1,
    source: 'scan',
    ...overrides,
  } as LibraryCandidate
}

describe('Organize ScanPanel mutation error state machine (S1-04)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('classifies 5xx, network errors, and missing id receipts as unknownOutcome without locking', () => {
    expect(classifyScanSubmitError(new APIError(500, 'internal', 'boom')).unknownOutcome).toBe(true)
    expect(classifyScanSubmitError(new TypeError('Failed to fetch')).unknownOutcome).toBe(true)
    expect(classifyScanSubmitError(new APIError(400, 'invalid_root', '目录不存在')).unknownOutcome).toBe(false)
  })

  it('throws invalid_response when /api/v1/library/scans returns empty id', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { id: '' } }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    await expect(startLibraryScan('/115/Media')).rejects.toThrow('未收到扫描编号回执')
  })
})

describe('Organize batch confirm identity guard (S10)', () => {
  it('blocks batch confirm when any selected candidate lacks a valid TMDB identity', () => {
    const c1 = makeCandidate({ id: 'c1' })
    const c2 = makeCandidate({ id: 'c2' })
    const recognized: Record<string, LibraryRecognition | undefined> = {
      c2: {
        selected: { id: 0, mediaType: 'movie', title: 'Unknown', overview: '', posterPath: '', year: '' },
      } as LibraryRecognition,
    }
    const plan = buildBatchConfirmPlan([c1, c2], recognized)
    expect(plan.canSubmit).toBe(false)
    expect(plan.missingIds).toEqual(['c1', 'c2'])
    expect(plan.blockedReason).toContain('尚未识别出有效 TMDB 身份')
  })

  it('maps recognized candidates to real tmdbId/mediaType/season/episodes without hardcoding 0', () => {
    const movie = makeCandidate({ id: 'c-movie', revision: 2 })
    const series = makeCandidate({ id: 'c-series', revision: 3 })
    const recognized: Record<string, LibraryRecognition | undefined> = {
      'c-movie': {
        selected: { id: 693134, mediaType: 'movie', title: '沙丘2', overview: '', posterPath: '', year: '2024' },
      } as LibraryRecognition,
      'c-series': {
        selected: { id: 1396, mediaType: 'series', title: '绝命毒师', overview: '', posterPath: '', year: '2008' },
        hint: { season: 2, episodes: [1, 2] },
      } as LibraryRecognition,
    }
    const plan = buildBatchConfirmPlan([movie, series], recognized)
    expect(plan.canSubmit).toBe(true)
    expect(plan.blockedReason).toBe('')
    expect(plan.readyItems).toEqual([
      {
        id: 'c-movie',
        confirmation: {
          revision: 2,
          tmdbId: 693134,
          mediaType: 'movie',
          season: 0,
          episodes: [],
          fileDigest: undefined,
          migrateOutputs: false,
        },
      },
      {
        id: 'c-series',
        confirmation: {
          revision: 3,
          tmdbId: 1396,
          mediaType: 'series',
          season: 2,
          episodes: [1, 2],
          fileDigest: undefined,
          migrateOutputs: false,
        },
      },
    ])
  })

  const seriesRecognition = (hint: Record<string, unknown>): LibraryRecognition =>
    ({
      selected: { id: 1396, mediaType: 'series', title: '绝命毒师', overview: '', posterPath: '', year: '2008' },
      hint,
    }) as unknown as LibraryRecognition

  it('keeps season 0 for specials instead of rewriting it to season 1', () => {
    const plan = buildBatchConfirmPlan([makeCandidate({ id: 'sp' })], {
      sp: seriesRecognition({ mediaType: 'series', season: 0, episode: 3, episodes: [3] }),
    })
    expect(plan.canSubmit).toBe(true)
    expect(plan.readyItems[0]?.confirmation).toMatchObject({ season: 0, episodes: [3] })
  })

  it('blocks series without explicit season/episode evidence instead of guessing', () => {
    const plan = buildBatchConfirmPlan([makeCandidate({ id: 'a' }), makeCandidate({ id: 'b' })], {
      a: seriesRecognition({ mediaType: 'unknown', season: 0, episode: 0, episodes: [] }),
      b: seriesRecognition({ mediaType: 'series', season: 2, episode: 0, episodes: null }),
    })
    expect(plan.canSubmit).toBe(false)
    expect(plan.readyItems).toEqual([])
    expect(plan.missingEpisodeIds).toEqual(['a', 'b'])
    expect(plan.blockedReason).toContain('季集')
  })
})

describe('Organize history actions', () => {
  it('offers only operations the backend accepts for the record kind and state', () => {
    expect(historyAction('output', 'conflict')?.type).toBe('retryOutput')
    expect(historyAction('file', 'needs_reconcile')?.type).toBe('reconcileFile')
    expect(historyAction('batch', 'needs_reconcile')?.type).toBe('reconcileBatch')
    expect(historyAction('cleanup', 'uncertain')?.type).toBe('reconcileCleanup')
    expect(historyAction('scan', 'paused')?.type).toBe('resumeScan')
    for (const [kind, state] of [
      ['output', 'failed'],
      ['file', 'failed'],
      ['batch', 'partial'],
      ['transfer', 'imported'],
      ['unknown', 'failed'],
    ] as const) {
      expect(historyAction(kind, state)).toBeNull()
    }
  })

  it('mirrors the removal rules of the backend', () => {
    expect(canRemoveHistory('scan', 'failed')).toBe(true)
    expect(canRemoveHistory('batch', 'partial')).toBe(true)
    expect(canRemoveHistory('transfer', 'imported')).toBe(true)
    expect(canRemoveHistory('transfer', 'failed')).toBe(false)
    expect(canRemoveHistory('scan', 'running')).toBe(false)
    expect(canRemoveHistory('output', 'applied')).toBe(false)
  })
})
