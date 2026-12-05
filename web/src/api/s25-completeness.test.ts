import { describe, expect, it } from 'vitest'
import * as downloadsApi from './downloads'
import * as filesApi from './files'
import * as opsApi from './ops'
import * as playbackApi from './playback'
import * as settingsApi from './settings'

describe('S25 API 接线完整性契约', () => {
  it('exposes all S25 newly wired OpenAPI endpoint wrappers in web/src/api/', () => {
    expect(typeof settingsApi.checkIdleUpdateConditions).toBe('function')
    expect(typeof settingsApi.dismissUpdateNotice).toBe('function')
    expect(typeof playbackApi.clearPlayerObservations).toBe('function')
    expect(typeof opsApi.resumeOpsMaintenance).toBe('function')
    expect(typeof downloadsApi.inspectManualDownload).toBe('function')
    expect(typeof filesApi.getLibraryOutputContent).toBe('function')
  })
})
