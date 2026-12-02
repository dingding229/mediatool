import { APIError, post, request } from './client'

export interface Administrator {
  id: string
  username: string
  mustChangePassword?: boolean
}

export interface AuthSessionResponse {
  authenticated: boolean
  account: Administrator
}

export interface AuthSetupResponse {
  initialized: boolean
  registrationOpen: boolean
  requiresInitializationToken?: boolean
}

export async function getAuthSetup(): Promise<AuthSetupResponse> {
  return request<AuthSetupResponse>('/auth/setup')
}

export async function getAuthSession(): Promise<AuthSessionResponse | null> {
  try {
    return await request<AuthSessionResponse>('/auth/session')
  } catch (error) {
    if (error instanceof APIError && error.status === 401) {
      return null
    }
    throw error
  }
}

export async function loginAdministrator(username: string, password: string): Promise<AuthSessionResponse> {
  return post<AuthSessionResponse>('/auth/login', { username, password })
}

export async function registerAdministrator(
  username: string,
  password: string,
  confirmPassword: string,
  initializationToken?: string,
): Promise<AuthSessionResponse> {
  return post<AuthSessionResponse>('/auth/register', {
    username,
    password,
    confirmPassword,
    initializationToken: initializationToken?.trim() || undefined,
  })
}

export async function logoutAdministrator(): Promise<void> {
  await post('/auth/logout', {})
}

export async function changeAdministratorPassword(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string,
): Promise<void> {
  await post('/auth/password', { currentPassword, newPassword, confirmPassword })
}
