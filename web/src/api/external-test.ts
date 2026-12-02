export interface ExternalTokenTestResult {
  ok: boolean
  status: number
  bodyText: string
}

/**
 * Tests an external API bearer token strictly with credentials: 'omit'
 * so the administrator session cookie is never sent alongside external tokens.
 */
export async function testExternalToken(token: string, path: string = '/api/v1/system/status'): Promise<ExternalTokenTestResult> {
  const safePath = path.startsWith('/api/') ? path : `/api/v1${path}`
  const response = await fetch(safePath, {
    method: 'GET',
    credentials: 'omit',
    headers: {
      Authorization: `Bearer ${token.trim()}`,
      Accept: 'application/json',
    },
  })
  const bodyText = await response.text()
  return {
    ok: response.ok,
    status: response.status,
    bodyText,
  }
}
