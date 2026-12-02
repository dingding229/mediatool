import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppQueryClient } from '@/api/query-client'
import { LoginPage } from './LoginPage'

const mockNavigate = vi.fn()
let mockSearch: Record<string, string | undefined> = {}

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useRouterState: ({ select }: { select: (s: { location: { search: Record<string, string | undefined> } }) => unknown }) =>
    select({ location: { search: mockSearch } }),
}))

describe('LoginPage auth flows', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    mockNavigate.mockReset()
    mockSearch = {}
  })

  it('shows passwordChanged banner and submits login credentials', async () => {
    mockSearch = { passwordChanged: '1', redirect: '/sites?tab=templates' }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input)
      if (url.includes('/auth/setup')) {
        return new Response(
          JSON.stringify({ data: { registrationOpen: false, passwordMinLength: 8, passwordMaxLength: 128 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({ data: { authenticated: true, account: { id: '1', username: 'admin', mustChangePassword: false } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const qc = createAppQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <LoginPage />
      </QueryClientProvider>,
    )

    expect(screen.getByText('密码已修改成功，请使用新密码重新登录。')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('用户名'), 'admin')
    await user.type(screen.getByLabelText('密码'), 'secret123')
    await user.click(screen.getByRole('button', { name: '登录工作台' }))

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({
        to: '/sites',
        search: { tab: 'templates' },
        hash: undefined,
        replace: true,
      })
    })
    expect(fetchSpy).toHaveBeenCalled()
  })
})
