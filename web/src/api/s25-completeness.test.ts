import { describe, expect, it } from 'vitest'
import * as downloadsApi from './downloads'
import * as filesApi from './files'
import * as opsApi from './ops'
import * as playbackApi from './playback'
import * as pluginsApi from './plugins'
import * as settingsApi from './settings'

describe('S25 API 接线完整性契约', () => {
  it('exposes all S25 & S25b newly wired OpenAPI endpoint wrappers in web/src/api/', () => {
    expect(typeof settingsApi.checkIdleUpdateConditions).toBe('function')
    expect(typeof settingsApi.dismissUpdateNotice).toBe('function')
    expect(typeof playbackApi.clearPlayerObservations).toBe('function')
    expect(typeof opsApi.resumeOpsMaintenance).toBe('function')
    expect(typeof opsApi.listSystemOperations).toBe('function')
    expect(typeof downloadsApi.inspectManualDownload).toBe('function')
    expect(typeof downloadsApi.getDownloadSourcePreview).toBe('function')
    expect(typeof downloadsApi.reconfirmDownloadSource).toBe('function')
    expect(typeof downloadsApi.retryPipelineItem).toBe('function')
    expect(typeof downloadsApi.getTransferOutputPreview).toBe('function')
    expect(typeof filesApi.getLibraryOutputContent).toBe('function')
    expect(typeof filesApi.listFileOperations).toBe('function')
    expect(typeof filesApi.reconcileFileOperation).toBe('function')
    expect(typeof pluginsApi.createPluginApiKey).toBe('function')
    expect(typeof pluginsApi.revokePluginApiKey).toBe('function')
  })
})
