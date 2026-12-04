import { describe, expect, it } from 'vitest'
import { APIError } from './client'
import {
  buildPlayerAccessPolicyPayload,
  formatPlayerAccessError,
  normalizePlayerAccessMode,
} from './playback'
import {
  buildIdleUpdatePayload,
  DEFAULT_IDLE_END_TIME,
  DEFAULT_IDLE_QUIET_MINUTES,
  DEFAULT_IDLE_START_TIME,
  validateIdleUpdateWindow,
} from './settings'

describe('S17 idle update window validation and payload', () => {
  it('fills default window when omitted and preserves explicit values', () => {
    const defaulted = buildIdleUpdatePayload({
      enabled: true,
      password: 'admin-password',
      confirm: true,
    })
    expect(defaulted).toEqual({
      enabled: true,
      startTime: DEFAULT_IDLE_START_TIME,
      endTime: DEFAULT_IDLE_END_TIME,
      quietMinutes: DEFAULT_IDLE_QUIET_MINUTES,
      revision: 1,
      password: 'admin-password',
      confirm: true,
    })

    const disabled = buildIdleUpdatePayload({
      enabled: false,
      startTime: '01:30',
      endTime: '04:30',
      quietMinutes: 45,
      revision: 3,
      password: 'should-not-send',
      confirm: true,
    })
    expect(disabled).toEqual({
      enabled: false,
      startTime: '01:30',
      endTime: '04:30',
      quietMinutes: 45,
      revision: 3,
      password: '',
      confirm: false,
    })
  })

  it('rejects equal times, malformed HH:mm, and out-of-range quietMinutes', () => {
    expect(validateIdleUpdateWindow({ startTime: '02:00', endTime: '05:00', quietMinutes: 60 })).toBeNull()
    expect(validateIdleUpdateWindow({ startTime: '02:00', endTime: '02:00', quietMinutes: 60 })).toContain('HH:mm')
    expect(validateIdleUpdateWindow({ startTime: '25:00', endTime: '05:00', quietMinutes: 60 })).toContain('HH:mm')
    expect(validateIdleUpdateWindow({ startTime: '02:00', endTime: '05:00', quietMinutes: 14 })).toContain('15–360')
    expect(validateIdleUpdateWindow({ startTime: '02:00', endTime: '05:00', quietMinutes: 361 })).toContain('15–360')
  })
})

describe('S17 player access policy payload and error mapping', () => {
  it('maps UI modes to backend whitelist/blacklist/off and preserves rules', () => {
    expect(normalizePlayerAccessMode('whitelist')).toBe('whitelist')
    expect(normalizePlayerAccessMode('allowlist')).toBe('whitelist')
    expect(normalizePlayerAccessMode('blacklist')).toBe('blacklist')
    expect(normalizePlayerAccessMode('blocklist')).toBe('blacklist')

    const rules = [{ id: '1', label: 'Lavf', matchType: 'prefix', userAgent: 'Lavf', enabled: true }]
    const enabledPayload = buildPlayerAccessPolicyPayload({
      enabled: true,
      mode: 'whitelist',
      rules,
      blacklistRules: [],
      revision: 5,
    })
    expect(enabledPayload).toEqual({
      enabled: true,
      mode: 'whitelist',
      rules,
      blacklistRules: [],
      revision: 5,
    })

    const disabledPayload = buildPlayerAccessPolicyPayload({
      enabled: false,
      mode: 'whitelist',
      rules,
      blacklistRules: [],
      revision: 5,
    })
    expect(disabledPayload.mode).toBe('off')
    expect(disabledPayload.rules).toEqual(rules)
  })

  it('maps English invalid player UA policy and API codes to Chinese messages', () => {
    expect(formatPlayerAccessError(new APIError(400, 'invalid_player_ua', 'invalid player UA policy'))).toContain(
      '白名单模式至少需要一条启用规则',
    )
    expect(
      formatPlayerAccessError(
        new APIError(400, 'invalid_player_ua', '启用播放器限制前，请先添加至少一条启用的UA白名单规则'),
      ),
    ).toBe('启用播放器限制前，请先添加至少一条启用的UA白名单规则')
    expect(formatPlayerAccessError(new APIError(409, 'player_ua_conflict', 'conflict'))).toContain('刷新页面')
  })
})
