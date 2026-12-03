import { describe, expect, it } from 'vitest'
import {
  mapReadiness,
  mapSystemRuntime,
  resolveHeroImages,
  type ReadinessPayload,
  type SystemRuntimePayload,
} from './system'

describe('System API OpenAPI mappers (A1)', () => {
  it('maps real /api/v1/system/runtime server metrics from generated OpenAPI shape', () => {
    const payload: SystemRuntimePayload = {
      daily: { media: 12 },
      unavailableCounts: [],
      server: {
        scope: 'host',
        timezone: 'Asia/Shanghai',
        sampledAt: '2026-12-02T04:00:00Z',
        procAvailable: true,
        loadAverage: [0.42, 0.31, 0.25],
        memoryTotal: 8 * 1024 ** 3,
        memoryAvailable: 5 * 1024 ** 3,
        memoryUsed: 3 * 1024 ** 3,
        diskTotal: 500 * 1024 ** 3,
        diskAvailable: 210 * 1024 ** 3,
        diskScope: 'STRM 数据目录所在文件系统',
        uptimeSeconds: 93780,
      },
    }

    const mapped = mapSystemRuntime(payload)
    expect(mapped.procAvailable).toBe(true)
    expect(mapped.load1).toBe(0.42)
    expect(mapped.memoryUsedBytes).toBe(3 * 1024 ** 3)
    expect(mapped.memoryTotalBytes).toBe(8 * 1024 ** 3)
    expect(mapped.diskAvailableBytes).toBe(210 * 1024 ** 3)
    expect(mapped.diskTotalBytes).toBe(500 * 1024 ** 3)
    expect(mapped.uptimeSeconds).toBe(93780)
  })

  it('preserves procAvailable=false when host proc metrics are unavailable', () => {
    const payload: SystemRuntimePayload = {
      daily: null,
      unavailableCounts: [],
      server: {
        scope: 'host',
        timezone: 'Asia/Shanghai',
        sampledAt: '2026-12-02T04:00:00Z',
        procAvailable: false,
      },
    }
    const mapped = mapSystemRuntime(payload)
    expect(mapped.procAvailable).toBe(false)
    expect(mapped.load1).toBeUndefined()
  })

  it('maps /api/v1/readiness components map into ReadinessItem list', () => {
    const payload: ReadinessPayload = {
      delivery: 'strm_302',
      resolverPath: '/strm',
      scope: 'all',
      components: {
        strm: {
          state: 'ready',
          reason: 'ok',
          nextAction: '',
          message: 'STRM 入口正常',
        },
        qbittorrent: {
          state: 'not_configured',
          reason: 'missing',
          nextAction: 'configure',
        },
      },
    }
    const items = mapReadiness(payload)
    expect(items).toHaveLength(2)
    expect(items.find((i) => i.key === 'strm')?.ready).toBe(true)
    expect(items.find((i) => i.key === 'qbittorrent')?.ready).toBe(false)
  })

  it('resolves dashboard hero backdrop, blurred poster fallback, and gradient fallback (S7 #5)', () => {
    const withBoth = resolveHeroImages({
      backdrop: '/api/v1/media/tmdb/image?path=%2Fbd.jpg',
      poster: '/api/v1/media/tmdb/image?path=%2Fps.jpg',
    })
    expect(withBoth).toEqual({
      backgroundSrc: '/api/v1/media/tmdb/image?path=%2Fbd.jpg',
      isBlurredPosterFallback: false,
      posterSrc: '/api/v1/media/tmdb/image?path=%2Fps.jpg',
    })

    const backdropFailed = resolveHeroImages(
      {
        backdrop: '/api/v1/media/tmdb/image?path=%2Fbd.jpg',
        poster: '/api/v1/media/tmdb/image?path=%2Fps.jpg',
      },
      new Set(['/api/v1/media/tmdb/image?path=%2Fbd.jpg']),
    )
    expect(backdropFailed).toEqual({
      backgroundSrc: '/api/v1/media/tmdb/image?path=%2Fps.jpg',
      isBlurredPosterFallback: true,
      posterSrc: '/api/v1/media/tmdb/image?path=%2Fps.jpg',
    })

    const allFailed = resolveHeroImages(
      {
        backdrop: '/api/v1/media/tmdb/image?path=%2Fbd.jpg',
        poster: '/api/v1/media/tmdb/image?path=%2Fps.jpg',
      },
      new Set([
        '/api/v1/media/tmdb/image?path=%2Fbd.jpg',
        '/api/v1/media/tmdb/image?path=%2Fps.jpg',
      ]),
    )
    expect(allFailed).toEqual({
      backgroundSrc: undefined,
      isBlurredPosterFallback: false,
      posterSrc: undefined,
    })
  })
})
