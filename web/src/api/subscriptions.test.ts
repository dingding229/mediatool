import { describe, expect, it } from 'vitest'
import {
  buildSubscriptionUpsertInput,
  formatEpisodeList,
  parseEpisodeList,
  parseKeywordList,
} from './subscriptions'

describe('subscriptions form mapping and validation (S10)', () => {
  it('parses keywords and episode ranges accurately', () => {
    expect(parseKeywordList('HDR, Atmos\nHDR，DV')).toEqual(['HDR', 'Atmos', 'DV'])
    expect(parseEpisodeList('1-3, 5, 2')).toEqual({ episodes: [1, 2, 3, 5], error: null })
    expect(formatEpisodeList([1, 2, 3, 5, 7, 8])).toBe('1-3, 5, 7-8')
    expect(parseEpisodeList('10-2').error).toContain('集数区间无效')
  })

  it('builds payload with sites, RE2 regex mode, keywords, and episodes while zeroing size/seeder limits', () => {
    const built = buildSubscriptionUpsertInput({
      tmdbId: 1396,
      mediaType: 'series',
      titleFallback: '绝命毒师',
      enabled: true,
      source: 'search',
      revision: 2,
      accountIds: ['pt-1', 'pt-2'],
      availableAccountCount: 2,
      keyword: 'Breaking Bad',
      resolution: '2160p',
      freeOnly: true,
      regexKeywords: true,
      includeText: 'HDR|DV, Atmos',
      excludeText: 'CAM, TC',
      season: 1,
      episodesText: '1-3, 5',
      includeHistory: false,
    })
    expect(built.error).toBeNull()
    expect(built.input?.rules?.accountIds).toEqual(['pt-1', 'pt-2'])
    expect(built.input?.rules?.regexKeywords).toBe(true)
    expect(built.input?.rules?.include).toEqual(['HDR|DV', 'Atmos'])
    expect(built.input?.rules?.exclude).toEqual(['CAM', 'TC'])
    expect(built.input?.rules?.episodes).toEqual([1, 2, 3, 5])
    expect(built.input?.rules?.minSize).toBe(0)
    expect(built.input?.rules?.maxSize).toBe(0)
    expect(built.input?.rules?.minSeeders).toBe(0)
  })

  it('rejects empty site selection when enabled PT sites exist', () => {
    const noSite = buildSubscriptionUpsertInput({
      tmdbId: 693134,
      mediaType: 'movie',
      titleFallback: '沙丘2',
      enabled: true,
      source: 'search',
      revision: 0,
      accountIds: [],
      availableAccountCount: 2,
      keyword: '',
      resolution: 'any',
      freeOnly: false,
      regexKeywords: false,
      includeText: '',
      excludeText: '',
      season: 0,
      episodesText: '',
      includeHistory: false,
    })
    expect(noSite.error).toContain('至少勾选 1 个')
  })
})
