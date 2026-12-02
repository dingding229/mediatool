import { describe, expect, it } from 'vitest'
import { POSTER_WALL_GRID_CLASS } from './library'
import { isDrillableSeries } from '@/pages/LibraryPage'

describe('Library poster wall & series hierarchy navigation (S1-14)', () => {
  it('defines responsive poster wall column breakpoints for mobile, 1280, and 1440', () => {
    expect(POSTER_WALL_GRID_CLASS).toContain('grid-cols-2')
    expect(POSTER_WALL_GRID_CLASS).toContain('lg:grid-cols-5')
    expect(POSTER_WALL_GRID_CLASS).toContain('xl:grid-cols-6')
  })

  it('distinguishes drillable series/seasons from terminal movies and episodes', () => {
    expect(isDrillableSeries({ mediaType: 'series', type: 'series', season: null, episode: null })).toBe(true)
    expect(isDrillableSeries({ mediaType: 'series', type: 'season', season: 1, episode: null })).toBe(true)
    expect(isDrillableSeries({ mediaType: 'series', type: 'episode', season: 1, episode: 3 })).toBe(false)
    expect(isDrillableSeries({ mediaType: 'movie', type: 'movie', season: null, episode: null })).toBe(false)
  })
})
