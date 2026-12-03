import { describe, expect, it } from 'vitest'
import {
  insertNamingField,
  NAMING_FIELDS,
  validateAutomationSettings,
  validateNamingTemplates,
} from './settings'

describe('Settings naming & automation validation (S9)', () => {
  it('inserts naming variable tokens at cursor position', () => {
    const res = insertNamingField('{title}/movie.{ext}', 'year', 7, 7)
    expect(res.value).toBe('{title}{year}/movie.{ext}')
    expect(res.cursor).toBe(13)
    expect(NAMING_FIELDS).toContain('season_episode')
  })

  it('rejects blank, absolute, and parent-traversal naming templates', () => {
    expect(validateNamingTemplates({ movieTemplate: '', seriesTemplate: '{title}' }).valid).toBe(false)
    expect(validateNamingTemplates({ movieTemplate: '/abs/{title}', seriesTemplate: '{title}' }).movieTemplate).toContain('绝对路径')
    expect(validateNamingTemplates({ movieTemplate: '{title}', seriesTemplate: '../{title}' }).seriesTemplate).toContain('上级目录')
    expect(
      validateNamingTemplates({
        movieTemplate: '{title} ({year})/{title} ({year}).{ext}',
        seriesTemplate: '{title}/Season {season}/{title} - {season_episode}.{ext}',
      }).valid,
    ).toBe(true)
  })

  it('validates search cache, TMDB cache bounds and 5-field cron', () => {
    expect(
      validateAutomationSettings({
        searchCacheSeconds: '600',
        tmdbCacheSeconds: '86400',
        subscriptionCron: '*/30 * * * *',
      }).valid,
    ).toBe(true)

    const bad = validateAutomationSettings({
      searchCacheSeconds: '90000',
      tmdbCacheSeconds: '-1',
      subscriptionCron: '*/30 * *',
    })
    expect(bad.valid).toBe(false)
    expect(bad.searchCacheSeconds).toContain('86400')
    expect(bad.tmdbCacheSeconds).toContain('整数')
    expect(bad.subscriptionCron).toContain('5 段')
  })
})
