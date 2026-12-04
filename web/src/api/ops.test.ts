import { describe, expect, it } from 'vitest'
import {
  backupDeleteGuard,
  matchesConfirmPhrase,
  normalizeTrendRows,
  splitTrendSegments,
  TREND_METRIC_DEFS,
} from './ops'

describe('Ops trends & backup lifecycle helpers (S11)', () => {
  it('defines all 9 required trend metrics', () => {
    expect(TREND_METRIC_DEFS.map((m) => m.key)).toEqual([
      'memoryPercent',
      'diskFreeGB',
      'load1',
      'loadPerCPU',
      'jobSeconds',
      'pendingJobs',
      'processMiB',
      'failedJobs10m',
      'successRate',
    ])
  })

  it('normalizes trend rows (both backend "at" and "createdAt") and splits segments without zero-fill', () => {
    const rows = normalizeTrendRows([
      { at: '2026-12-04T00:00:00+08:00', memoryPercent: 40, diskFreeGB: 120 },
      { at: '2026-12-04T00:05:00+08:00', memoryPercent: null, diskFreeGB: 118 },
      { createdAt: '2026-12-04T00:10:00+08:00', memoryPercent: 45, diskFreeGB: 117 },
    ])
    expect(rows).toHaveLength(3)
    expect(rows[1].memoryPercent).toBeNull()

    const segs = splitTrendSegments(rows, 'memoryPercent', 10 * 60 * 1000)
    expect(segs).toHaveLength(2)
    expect(segs[0]).toHaveLength(1)
    expect(segs[0][0].value).toBe(40)
    expect(segs[1]).toHaveLength(1)
    expect(segs[1][0].value).toBe(45)
  })

  it('guards pinned backups and latest verified rollback backup from deletion', () => {
    const backups = [
      { id: 'b-pinned', pinned: true, state: 'verified', createdAt: '2026-12-04T01:00:00Z' },
      { id: 'b-latest-ok', pinned: false, state: 'verified', createdAt: '2026-12-04T03:00:00Z' },
      { id: 'b-older-ok', pinned: false, state: 'verified', createdAt: '2026-12-04T02:00:00Z' },
    ]
    expect(backupDeleteGuard(backups[0], backups).allowed).toBe(false)
    expect(backupDeleteGuard(backups[1], backups).allowed).toBe(false)
    expect(backupDeleteGuard(backups[2], backups).allowed).toBe(true)
  })

  it('requires exact non-empty confirmation phrase match for web restore', () => {
    expect(matchesConfirmPhrase('', 'RESTORE b-1')).toBe(false)
    expect(matchesConfirmPhrase('RESTORE b-1', '')).toBe(false)
    expect(matchesConfirmPhrase('RESTORE b-2', 'RESTORE b-1')).toBe(false)
    expect(matchesConfirmPhrase('  RESTORE b-1  ', 'RESTORE b-1')).toBe(true)
  })
})
