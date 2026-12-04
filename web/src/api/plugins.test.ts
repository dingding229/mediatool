import { describe, expect, it } from 'vitest'
import {
  buildPluginConfigModel,
  staticPluginForm,
  validatePluginConfigForm,
} from './plugins'

describe('plugins config form mapping and validation (S10)', () => {
  it('loads built-in plugin form schema from pinned library inventory', () => {
    const helloForm = staticPluginForm('hello-go')
    expect(helloForm).not.toBeNull()
    expect(helloForm?.defaults.greeting).toBe('Hello')
    expect(helloForm?.content.some((n) => n.model === 'greeting')).toBe(true)
    expect(staticPluginForm('non-existent-plugin')).toBeNull()
  })

  it('merges plugin schema defaults with saved config values', () => {
    const merged = buildPluginConfigModel('hello-go', { greeting: '你好 S10' })
    expect(merged.greeting).toBe('你好 S10')
    expect(merged.scheduled).toBe(true)
  })

  it('validates cron expression fields on scheduled plugins', () => {
    const checkinForm = staticPluginForm('site-checkin')
    expect(checkinForm).not.toBeNull()
    const badCronErr = validatePluginConfigForm('site-checkin', { cron: 'invalid-cron' })
    expect(badCronErr).toContain('Cron')
    const okErr = validatePluginConfigForm('site-checkin', { cron: '0 8 * * *' })
    expect(okErr).toBe('')
  })
})
