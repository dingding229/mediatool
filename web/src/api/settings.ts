import { CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'

export type AccessSettings = components['schemas']['modules_settings_Access']
export type ExternalApiKey = components['schemas']['modules_externalapi_Key']
export type ApplicationSettingsRecord = components['schemas']['modules_settings_Record']

export type AccessSettingsRecord = NonNullable<
  paths['/api/v1/settings/access']['get']['responses']['200']['content']['application/json']['data']
>
export type ClassificationRecord = NonNullable<
  paths['/api/v1/classification']['get']['responses']['200']['content']['application/json']['data']
>
export type OnlineUpdateStatus = NonNullable<
  paths['/api/v1/system/online-update']['get']['responses']['200']['content']['application/json']['data']
>
export type IdleUpdateStatus = NonNullable<
  paths['/api/v1/system/online-update/idle']['get']['responses']['200']['content']['application/json']['data']
>
export type UpdateCheckStatus = NonNullable<
  paths['/api/v1/system/updates']['get']['responses']['200']['content']['application/json']['data']
>
export type SystemVersionInfo = NonNullable<
  paths['/api/v1/system/version']['get']['responses']['200']['content']['application/json']['data']
>

export async function getAccessSettings(): Promise<AccessSettingsRecord> {
  const res = await openapiClient.GET('/api/v1/settings/access')
  return unwrap(res)
}

export async function saveAccessSettings(
  body: paths['/api/v1/settings/access']['put']['requestBody']['content']['application/json'],
): Promise<AccessSettingsRecord> {
  const res = await openapiClient.PUT('/api/v1/settings/access', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function getClassificationConfig(): Promise<ClassificationRecord> {
  const res = await openapiClient.GET('/api/v1/classification')
  return unwrap(res)
}

export type ExternalApiKeyItem = NonNullable<
  paths['/api/v1/external-api/keys']['get']['responses']['200']['content']['application/json']['data']
>[number]

export async function listExternalApiKeys(): Promise<ExternalApiKeyItem[]> {
  const res = await openapiClient.GET('/api/v1/external-api/keys')
  return unwrap(res) ?? []
}

export async function createExternalApiKey(
  body: paths['/api/v1/external-api/keys']['post']['requestBody']['content']['application/json'],
): Promise<ExternalApiKey> {
  const res = await openapiClient.POST('/api/v1/external-api/keys', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function revokeExternalApiKey(id: string): Promise<void> {
  const res = await openapiClient.POST('/api/v1/external-api/keys/{id}/revoke', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  unwrap(res)
}

export async function deleteExternalApiKey(id: string): Promise<void> {
  const res = await openapiClient.DELETE('/api/v1/external-api/keys/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  unwrap(res)
}

export async function listExternalApiCalls() {
  const res = await openapiClient.GET('/api/v1/external-api/calls')
  return unwrap(res)
}

export async function changeAdminPassword(body: {
  currentPassword: string
  newPassword: string
}): Promise<void> {
  const res = await openapiClient.POST('/api/v1/auth/password', {
    params: { header: CSRF_HEADER },
    body,
  })
  unwrap(res)
}

export async function getSystemVersion(): Promise<SystemVersionInfo> {
  const res = await openapiClient.GET('/api/v1/system/version')
  return unwrap(res)
}

export async function getUpdateStatus(): Promise<UpdateCheckStatus> {
  const res = await openapiClient.GET('/api/v1/system/updates')
  return unwrap(res)
}

export async function triggerUpdateCheck(): Promise<UpdateCheckStatus> {
  const res = await openapiClient.POST('/api/v1/system/updates/check', {
    params: { header: CSRF_HEADER },
  })
  return unwrap(res)
}

export async function getOnlineUpdateStatus(): Promise<OnlineUpdateStatus> {
  const res = await openapiClient.GET('/api/v1/system/online-update')
  return unwrap(res)
}

export async function getIdleUpdateStatus(): Promise<IdleUpdateStatus> {
  const res = await openapiClient.GET('/api/v1/system/online-update/idle')
  return unwrap(res)
}

export async function saveIdleUpdateSettings(
  body: paths['/api/v1/system/online-update/idle']['put']['requestBody']['content']['application/json'],
): Promise<IdleUpdateStatus> {
  const res = await openapiClient.PUT('/api/v1/system/online-update/idle', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}
