import { describe, expect, it } from 'vitest'
import { computePosterWallColumns, POSTER_WALL_GRID_CLASS, validateSubtitleFile } from './library'
import { isDrillableSeries } from '@/pages/LibraryPage'

describe('Library poster wall & series hierarchy navigation (S1-14 / S7 #1)', () => {
  it('defines compact auto-fill poster wall grid matching 1440/1280/768/375 column targets', () => {
    expect(POSTER_WALL_GRID_CLASS).toContain('repeat(auto-fill,minmax(')
    expect(computePosterWallColumns(1440)).toBe(8)
    expect(computePosterWallColumns(1280)).toBe(7)
    expect(computePosterWallColumns(768)).toBe(4)
    expect(computePosterWallColumns(375)).toBe(3)
  })

  it('distinguishes drillable series/seasons from terminal movies and episodes', () => {
    expect(isDrillableSeries({ mediaType: 'series', type: 'series', season: null, episode: null })).toBe(true)
    expect(isDrillableSeries({ mediaType: 'series', type: 'season', season: 1, episode: null })).toBe(true)
    expect(isDrillableSeries({ mediaType: 'series', type: 'episode', season: 1, episode: 3 })).toBe(false)
    expect(isDrillableSeries({ mediaType: 'movie', type: 'movie', season: null, episode: null })).toBe(false)
  })

  it('validates subtitle upload extension and 5MiB size limit (S11)', () => {
    expect(validateSubtitleFile({ name: 'movie.zh.srt', size: 1024 })).toBeNull()
    expect(validateSubtitleFile({ name: 'movie.ass', size: 5 * 1024 * 1024 })).toBeNull()
    expect(validateSubtitleFile({ name: 'movie.ssa', size: 512 })).toBeNull()
    expect(validateSubtitleFile({ name: 'movie.vtt', size: 512 })).toBeNull()
    expect(validateSubtitleFile({ name: 'movie.txt', size: 100 })).toBeTruthy()
    expect(validateSubtitleFile({ name: 'movie.srt', size: 0 })).toBeTruthy()
    expect(validateSubtitleFile({ name: 'movie.srt', size: 5 * 1024 * 1024 + 1 })).toBeTruthy()
  })
})
