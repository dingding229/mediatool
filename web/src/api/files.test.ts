import { describe, expect, it } from 'vitest'
import { buildFileBatchPreviewItems } from './files'

describe('Files batch preview validation & mapping (S11)', () => {
  it('rejects empty selection', () => {
    const res = buildFileBatchPreviewItems({
      connectionId: 'local:media',
      operation: 'delete',
      paths: [],
    })
    expect(res.error).toBeTruthy()
    expect(res.items).toEqual([])
  })

  it('requires destination directory for move', () => {
    const bad = buildFileBatchPreviewItems({
      connectionId: 'local:media',
      operation: 'move',
      paths: ['Movies/Movie.A.mkv'],
      destinationDir: '   ',
    })
    expect(bad.error).toBeTruthy()

    const ok = buildFileBatchPreviewItems({
      connectionId: 'local:media',
      operation: 'move',
      paths: ['Movies/Movie.A.mkv', 'Movies/Movie.B.mkv'],
      destinationDir: '/Archive/2026/',
    })
    expect(ok.error).toBeNull()
    expect(ok.items.map((x) => ({ source: x.source, destination: x.destination, operation: x.operation }))).toEqual([
      { source: 'Movies/Movie.A.mkv', destination: 'Archive/2026/Movie.A.mkv', operation: 'move' },
      { source: 'Movies/Movie.B.mkv', destination: 'Archive/2026/Movie.B.mkv', operation: 'move' },
    ])
  })

  it('requires positive numeric tmdbId for batch import', () => {
    const bad = buildFileBatchPreviewItems({
      connectionId: 'local:media',
      operation: 'import',
      paths: ['Movies/Movie.A.mkv'],
      tmdbId: 0,
      mediaType: 'movie',
    })
    expect(bad.error).toBeTruthy()

    const ok = buildFileBatchPreviewItems({
      connectionId: 'local:media',
      operation: 'import',
      paths: ['Movies/Movie.A.mkv'],
      tmdbId: 550,
      mediaType: 'movie',
    })
    expect(ok.error).toBeNull()
    expect(ok.items[0]).toMatchObject({
      connectionId: 'local:media',
      operation: 'import',
      source: 'Movies/Movie.A.mkv',
      mediaType: 'movie',
      tmdbId: 550,
    })
  })
})
