import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  allowPlayerObservation,
  describePlaybackAddress,
  retryProcessingTasks,
  savePlaybackRetentionDays,
  type ApplicationSettingsRecord,
} from './playback'

describe('Playback API addressStatus, UA matchType, retention & bulk retry (S1-06/17/25/32)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('maps missing_public_url and invalid_fallback to user-facing Chinese labels and source-aware hints (S1-17)', () => {
    const missing = describePlaybackAddress({
      addressStatus: 'missing_public_url',
      addressSource: 'settings',
      publicUrl: '',
    })
    expect(missing.missingPublicUrl).toBe(true)
    expect(missing.statusLabel).toBe('未配置公网地址')
    expect(missing.hint).toContain('无需重启服务')

    const envReady = describePlaybackAddress({
      addressStatus: 'ok',
      addressSource: 'env',
      publicUrl: 'https://emby.example.com',
    })
    expect(envReady.missingPublicUrl).toBe(false)
    expect(envReady.sourceLabel).toBe('环境变量配置')
    expect(envReady.hint).toContain('重启容器')

    const fallback = describePlaybackAddress({
      addressStatus: 'invalid_fallback',
      addressSource: 'settings',
      publicUrl: 'http://127.0.0.1:8096',
      addressWarning: '公网地址格式无效，已回退默认地址',
    })
    expect(fallback.invalidFallback).toBe(true)
    expect(fallback.statusVariant).toBe('destructive')
  })

  it('sends chosen matchType (prefix) when allowing observed UA (S1-32)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ data: { enabled: true, mode: 'allowlist', revision: 2, rules: [], blacklistRules: [], updatedAt: '2026-12-02T00:00:00Z' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await allowPlayerObservation('obs-1', {
      matchType: 'prefix',
      label: 'Infuse',
      userAgent: 'Infuse/8.0',
      revision: 1,
      confirm: true,
    })
    const body = await (fetchSpy.mock.calls[0]![0] as Request).json()
    expect(body.matchType).toBe('prefix')
  })

  it('preserves unrelated application settings when updating playbackRetentionDays (S1-25)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ data: { revision: 4, value: { playbackRetentionDays: 120 } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    const current = {
      revision: 3,
      value: {
        playbackRetentionDays: 90,
        searchCacheSeconds: 600,
      },
    } as ApplicationSettingsRecord

    await savePlaybackRetentionDays(current, 120)
    const body = await (fetchSpy.mock.calls[0]![0] as Request).json()
    expect(body.revision).toBe(3)
    expect(body.value.playbackRetentionDays).toBe(120)
    expect(body.value.searchCacheSeconds).toBe(600)
  })

  it('submits bulk processing retry in default all-state cleanly (S1-06)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { queued: 3, selected: 3, skipped: 0, failed: 0, limitReached: false } }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const res = await retryProcessingTasks({ bulk: true, confirmed: true, state: '' })
    expect(res.queued).toBe(3)
    const body = await (fetchSpy.mock.calls[0]![0] as Request).json()
    expect(body).toEqual({ bulk: true, confirmed: true, state: '' })
  })
})
