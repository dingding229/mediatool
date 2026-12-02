import { describe, expect, it } from 'vitest'
import { buildDailyCron, detectPresetMode } from './CronScheduleField'

describe('CronScheduleField helpers (i5 / i6 / t9)', () => {
  it('detects standard presets and daily HH:mm schedules', () => {
    expect(detectPresetMode('*/15 * * * *').mode).toBe('every15m')
    expect(detectPresetMode('*/30 * * * *').mode).toBe('every30m')
    expect(detectPresetMode('0 * * * *').mode).toBe('hourly')
    expect(detectPresetMode('35 10 * * *')).toEqual({ mode: 'daily', time: '10:35' })
    expect(detectPresetMode('0 0 0 1 1 * 2199').mode).toBe('custom')
  })

  it('builds valid daily cron expressions and rejects malformed HH:mm', () => {
    expect(buildDailyCron('10:35')).toBe('35 10 * * *')
    expect(buildDailyCron('00:05')).toBe('5 0 * * *')
    expect(buildDailyCron('25:00')).toBeNull()
    expect(buildDailyCron('abc')).toBeNull()
  })
})
