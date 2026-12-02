import { APIError, CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'

export type Administrator = components['schemas']['modules_accounts_Account']

export type AuthSessionResponse =
  paths['/api/v1/auth/session']['get']['responses'][200]['content']['application/json']['data']

export type AuthSetupPayload =
  paths['/api/v1/auth/setup']['get']['responses'][200]['content']['application/json']['data']

export interface AuthSetupResponse {
  registrationOpen: boolean
  passwordMinLength: number
  passwordMaxLength: number
  initialized: boolean
}

export function mapAuthSetup(payload: AuthSetupPayload): AuthSetupResponse {
  return {
    registrationOpen: payload.registrationOpen,
    passwordMinLength: payload.passwordMinLength,
    passwordMaxLength: payload.passwordMaxLength,
    initialized: !payload.registrationOpen,
  }
}

export async function getAuthSetup(): Promise<AuthSetupResponse> {
  const res = await openapiClient.GET('/api/v1/auth/setup')
  return mapAuthSetup(unwrap(res))
}

export async function getAuthSession(): Promise<AuthSessionResponse | null> {
  try {
    const res = await openapiClient.GET('/api/v1/auth/session')
    return unwrap(res)
  } catch (error) {
    if (error instanceof APIError && error.status === 401) {
      return null
    }
    throw error
  }
}

export async function loginAdministrator(
  username: string,
  password: string,
): Promise<AuthSessionResponse> {
  const res = await openapiClient.POST('/api/v1/auth/login', {
    params: { header: CSRF_HEADER },
    body: { username, password },
  })
  return unwrap(res)
}

export async function registerAdministrator(
  username: string,
  password: string,
  confirmPassword: string,
  initializationToken?: string,
): Promise<AuthSessionResponse> {
  const res = await openapiClient.POST('/api/v1/auth/register', {
    params: { header: CSRF_HEADER },
    body: {
      username,
      password,
      confirmPassword,
      initializationToken: initializationToken?.trim() ?? '',
    },
  })
  return unwrap(res)
}

export async function logoutAdministrator(): Promise<void> {
  const res = await openapiClient.POST('/api/v1/auth/logout', {
    params: { header: CSRF_HEADER },
  })
  unwrap(res)
}

export async function changeAdministratorPassword(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string,
): Promise<void> {
  const res = await openapiClient.POST('/api/v1/auth/password', {
    params: { header: CSRF_HEADER },
    body: { currentPassword, newPassword, confirmPassword },
  })
  unwrap(res)
}
