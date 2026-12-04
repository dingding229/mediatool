import { describe, expect, it } from 'vitest'
import {
  backupDeleteGuard,
  backupStateMeta,
  formatOpsLocalTime,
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

  it('guards in-progress, pinned, and latest verified rollback backups from deletion (S11 / S12)', () => {
    const backups = [
      { id: 'b-pending', pinned: false, state: 'pending', createdAt: '2026-12-04T04:00:00Z' },
      { id: 'b-pinned', pinned: true, state: 'verified', createdAt: '2026-12-04T01:00:00Z' },
      { id: 'b-latest-ok', pinned: false, state: 'verified', createdAt: '2026-12-04T03:00:00Z' },
      { id: 'b-older-ok', pinned: false, state: 'verified', createdAt: '2026-12-04T02:00:00Z' },
    ]
    expect(backupDeleteGuard(backups[0], backups).allowed).toBe(false)
    expect(backupDeleteGuard(backups[1], backups).allowed).toBe(false)
    expect(backupDeleteGuard(backups[2], backups).allowed).toBe(false)
    expect(backupDeleteGuard(backups[3], backups).allowed).toBe(true)

    expect(backupStateMeta('pending', null)).toEqual({ label: '排队中', variant: 'warning', inProgress: true })
    expect(backupStateMeta('running', null)).toEqual({ label: '备份中', variant: 'info', inProgress: true })
    expect(backupStateMeta('failed', null)).toEqual({ label: '失败', variant: 'destructive', inProgress: false })
    expect(backupStateMeta('succeeded', '2026-12-04T03:00:00Z')).toEqual({
      label: '已校验归档',
      variant: 'success',
      inProgress: false,
    })
    expect(formatOpsLocalTime('2026-12-04T15:42:11.073749+08:00')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(formatOpsLocalTime(null)).toBe('—')
  })

  it('requires exact non-empty confirmation phrase match for web restore', () => {
    expect(matchesConfirmPhrase('', 'RESTORE b-1')).toBe(false)
    expect(matchesConfirmPhrase('RESTORE b-1', '')).toBe(false)
    expect(matchesConfirmPhrase('RESTORE b-2', 'RESTORE b-1')).toBe(false)
    expect(matchesConfirmPhrase('  RESTORE b-1  ', 'RESTORE b-1')).toBe(true)
  })
})
