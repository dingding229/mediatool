import { describe, expect, it } from 'vitest'
import {
  buildSubscriptionUpsertInput,
  bytesToGbInput,
  formatEpisodeList,
  gbToBytes,
  parseEpisodeList,
  parseKeywordList,
} from './subscriptions'

describe('subscriptions form mapping and validation (S10)', () => {
  it('parses keywords, episodes, and GB size boundaries accurately', () => {
    expect(parseKeywordList('HDR, Atmos\nHDR，DV')).toEqual(['HDR', 'Atmos', 'DV'])
    expect(parseEpisodeList('1-3, 5, 2')).toEqual({ episodes: [1, 2, 3, 5], error: null })
    expect(formatEpisodeList([1, 2, 3, 5, 7, 8])).toBe('1-3, 5, 7-8')
    expect(parseEpisodeList('10-2').error).toContain('集数区间无效')
    expect(gbToBytes('2.5')).toEqual({ bytes: Math.round(2.5 * 1024 * 1024 * 1024), error: null })
    expect(bytesToGbInput(2 * 1024 * 1024 * 1024)).toBe('2')
  })

  it('persists cron, site selection, keywords, size range, and episodes in save payload', () => {
    const built = buildSubscriptionUpsertInput({
      tmdbId: 1396,
      mediaType: 'series',
      titleFallback: '绝命毒师',
      enabled: true,
      intervalMinutes: 30,
      source: 'search',
      revision: 2,
      cron: '*/20 * * * *',
      accountIds: ['pt-1', 'pt-2'],
      availableAccountCount: 2,
      keyword: 'Breaking Bad',
      resolution: '2160p',
      freeOnly: true,
      includeText: 'HDR, Atmos',
      excludeText: 'CAM, TC',
      minSizeGb: '2',
      maxSizeGb: '40',
      minSeeders: 3,
      season: 1,
      episodesText: '1-3, 5',
      includeHistory: false,
    })
    expect(built.error).toBeNull()
    expect(built.input?.cron).toBe('*/20 * * * *')
    expect(built.input?.rules?.cron).toBe('*/20 * * * *')
    expect(built.input?.rules?.accountIds).toEqual(['pt-1', 'pt-2'])
    expect(built.input?.rules?.include).toEqual(['HDR', 'Atmos'])
    expect(built.input?.rules?.exclude).toEqual(['CAM', 'TC'])
    expect(built.input?.rules?.minSize).toBe(2 * 1024 * 1024 * 1024)
    expect(built.input?.rules?.maxSize).toBe(40 * 1024 * 1024 * 1024)
    expect(built.input?.rules?.episodes).toEqual([1, 2, 3, 5])
  })

  it('rejects empty site selection when sites exist and invalid size range', () => {
    const noSite = buildSubscriptionUpsertInput({
      tmdbId: 693134,
      mediaType: 'movie',
      titleFallback: '沙丘2',
      enabled: true,
      intervalMinutes: 30,
      source: 'search',
      revision: 0,
      cron: '',
      accountIds: [],
      availableAccountCount: 2,
      keyword: '',
      resolution: 'any',
      freeOnly: false,
      includeText: '',
      excludeText: '',
      minSizeGb: '',
      maxSizeGb: '',
      minSeeders: 0,
      season: 0,
      episodesText: '',
      includeHistory: false,
    })
    expect(noSite.error).toContain('至少勾选 1 个')

    const badSize = buildSubscriptionUpsertInput({
      tmdbId: 693134,
      mediaType: 'movie',
      titleFallback: '沙丘2',
      enabled: true,
      intervalMinutes: 30,
      source: 'search',
      revision: 0,
      cron: '',
      accountIds: ['pt-1'],
      availableAccountCount: 1,
      keyword: '',
      resolution: 'any',
      freeOnly: false,
      includeText: '',
      excludeText: '',
      minSizeGb: '50',
      maxSizeGb: '10',
      minSeeders: 0,
      season: 0,
      episodesText: '',
      includeHistory: false,
    })
    expect(badSize.error).toContain('最大体积不能小于最小体积')
  })
})
