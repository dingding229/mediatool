import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, Moon, ShieldCheck, Sun, User } from 'lucide-react'
import { getAuthSetup, loginAdministrator, registerAdministrator } from '@/api/auth'
import { APIError, formatApiError } from '@/api/client'
import { queryKeys } from '@/api/query-client'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { ErrorState } from '@/components/common/StateViews'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { sanitizeRedirectPath } from '@/router/redirects'
import { useUIPrefs } from '@/stores/ui-prefs'

const loginSchema = z.object({
  username: z.string().trim().min(1, '请输入管理员用户名'),
  password: z.string().min(1, '请输入密码'),
})

const registerSchema = z
  .object({
    username: z.string().trim().min(3, '用户名至少 3 个字符').max(32, '用户名不超过 32 个字符'),
    password: z.string().min(6, '密码至少 6 位').max(64, '密码不超过 64 位'),
    confirmPassword: z.string().min(6, '请再次输入密码'),
    initializationToken: z.string().optional(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: '两次输入的密码不一致',
    path: ['confirmPassword'],
  })

type LoginValues = z.infer<typeof loginSchema>
type RegisterValues = z.infer<typeof registerSchema>

export function LoginPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { theme, toggleTheme } = useUIPrefs()
  const location = useRouterState({ select: (s) => s.location })
  const search = (location.search ?? {}) as Record<string, unknown>

  const passwordChanged = String(search.passwordChanged ?? '') === '1'
  const sessionExpired = String(search.expired ?? '') === '1' || String(search.sessionRevoked ?? '') === '1'
  const restoreId = typeof search.restore === 'string' && search.restore.trim() ? search.restore.trim() : ''
  const redirectTarget = sanitizeRedirectPath(
    typeof search.redirect === 'string'
      ? search.redirect
      : restoreId
        ? `/ops?tab=maintenance&restore=${encodeURIComponent(restoreId)}`
        : undefined,
    '/dashboard',
  )
  const [showLoginPw, setShowLoginPw] = useState(false)

  const setupQuery = useQuery({
    queryKey: queryKeys.auth.setup,
    queryFn: getAuthSetup,
    staleTime: 30_000,
  })

  const registrationOpen = setupQuery.data?.registrationOpen ?? false
  const [mode, setMode] = useState<'login' | 'register'>('login')

  useEffect(() => {
    if (setupQuery.data?.registrationOpen) {
      setMode('register')
    } else if (setupQuery.data && !setupQuery.data.registrationOpen) {
      setMode('login')
    }
  }, [setupQuery.data])

  const loginForm = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: '', password: '' },
  })

  const registerForm = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { username: '', password: '', confirmPassword: '', initializationToken: '' },
  })

  const loginMutation = useMutation({
    mutationFn: (values: LoginValues) => loginAdministrator(values.username, values.password),
    onSuccess: async (res) => {
      queryClient.setQueryData(queryKeys.auth.session, res)
      if (res.account.mustChangePassword) {
        await navigate({ to: '/reset-password', replace: true })
        return
      }
      const parsed = new URL(redirectTarget, window.location.origin)
      const nextSearch = Object.fromEntries(parsed.searchParams.entries())
      await navigate({
        to: parsed.pathname as never,
        search: nextSearch as never,
        hash: parsed.hash ? parsed.hash.slice(1) : undefined,
        replace: true,
      })
    },
  })

  const registerMutation = useMutation({
    mutationFn: (values: RegisterValues) =>
      registerAdministrator(values.username, values.password, values.confirmPassword, values.initializationToken),
    onSuccess: async (res) => {
      queryClient.setQueryData(queryKeys.auth.session, res)
      await queryClient.invalidateQueries({ queryKey: queryKeys.auth.setup })
      if (res.account.mustChangePassword) {
        await navigate({ to: '/reset-password', replace: true })
        return
      }
      await navigate({ to: '/dashboard', replace: true })
    },
    onError: (err) => {
      if (err instanceof APIError && err.code === 'registration_closed') {
        setMode('login')
        void queryClient.invalidateQueries({ queryKey: queryKeys.auth.setup })
      }
    },
  })

  const activeError = mode === 'login' ? loginMutation.error : registerMutation.error

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="absolute right-4 top-4">
        <Button variant="outline" size="icon" aria-label={theme === 'dark' ? '切换浅色模式' : '切换深色模式'} onClick={toggleTheme}>
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>

      <div className="mb-6 flex flex-col items-center text-center">
        <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-primary text-xl font-bold text-primary-foreground shadow-sm">
          M
        </div>
        <h1 className="text-xl font-semibold tracking-tight">Media Tool</h1>
        <p className="mt-1 text-sm text-muted-foreground">资源获取到内置播放，私人影院自动化工作台</p>
      </div>

      <Card className="w-full max-w-[420px]">
        <CardHeader className="pb-4">
          {passwordChanged && (
            <div
              role="status"
              className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>密码已修改成功，请使用新密码重新登录。</span>
            </div>
          )}

          {sessionExpired && !passwordChanged && (
            <div
              role="status"
              className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300"
            >
              登录会话已过期或已注销，请重新登录。登录后将返回您此前访问的页面。
            </div>
          )}

          {restoreId && (
            <div
              role="status"
              className="mb-3 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2.5 text-xs text-foreground"
            >
              数据库恢复已完成（任务 {restoreId.slice(0, 12)}…），既有会话已注销，请重新登录以核对恢复结果。
            </div>
          )}

          {registrationOpen ? (
            <Tabs value={mode} onValueChange={(v) => setMode(v as 'login' | 'register')}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="login">管理员登录</TabsTrigger>
                <TabsTrigger value="register">首次初始化注册</TabsTrigger>
              </TabsList>

              <TabsContent value="login" className="mt-5">
                <CardTitle className="text-base">管理员登录</CardTitle>
                <CardDescription className="mt-1">使用管理员账号登录工作台。</CardDescription>
              </TabsContent>
              <TabsContent value="register" className="mt-5">
                <CardTitle className="text-base">创建唯一管理员账号</CardTitle>
                <CardDescription className="mt-1">首次启动需填写初始化令牌并设置管理员账号。</CardDescription>
              </TabsContent>
            </Tabs>
          ) : (
            <div>
              <CardTitle className="text-base">管理员登录</CardTitle>
              <CardDescription className="mt-1">使用管理员账号登录，系统将在登录后返回您此前访问的页面。</CardDescription>
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-4">
          {activeError && <ErrorState title={mode === 'login' ? '登录失败' : '注册失败'} error={activeError} />}

          {mode === 'login' ? (
            <form
              className="space-y-4"
              onSubmit={loginForm.handleSubmit((values) => loginMutation.mutate(values))}
              noValidate
            >
              <div className="space-y-1.5">
                <label htmlFor="login-username" className="text-xs font-medium text-muted-foreground">
                  用户名
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="login-username"
                    autoComplete="username"
                    className="pl-9"
                    placeholder="请输入管理员用户名"
                    {...loginForm.register('username')}
                  />
                </div>
                {loginForm.formState.errors.username && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{loginForm.formState.errors.username.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-password" className="text-xs font-medium text-muted-foreground">
                  密码
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="login-password"
                    type={showLoginPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    className="pl-9 pr-9"
                    placeholder="请输入密码"
                    {...loginForm.register('password')}
                  />
                  <button
                    type="button"
                    aria-label={showLoginPw ? '隐藏明文' : '显示明文'}
                    title={showLoginPw ? '隐藏明文' : '显示明文'}
                    onClick={() => setShowLoginPw((v) => !v)}
                    className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {showLoginPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {loginForm.formState.errors.password && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{loginForm.formState.errors.password.message}</p>
                )}
              </div>

              <AsyncActionButton
                type="submit"
                size="lg"
                className="w-full"
                pending={loginMutation.isPending}
                pendingLabel="正在登录..."
              >
                登录工作台
              </AsyncActionButton>
            </form>
          ) : (
            <form
              className="space-y-3.5"
              onSubmit={registerForm.handleSubmit((values) => registerMutation.mutate(values))}
              noValidate
            >
              <div className="space-y-1.5">
                <label htmlFor="reg-token" className="text-xs font-medium text-muted-foreground">
                  初始化令牌
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="reg-token"
                    className="pl-9 font-mono text-xs"
                    placeholder="请粘贴首次启动生成的初始化令牌"
                    {...registerForm.register('initializationToken')}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-username" className="text-xs font-medium text-muted-foreground">
                  管理员用户名
                </label>
                <Input
                  id="reg-username"
                  autoComplete="username"
                  placeholder="3–32 位字符"
                  {...registerForm.register('username')}
                />
                {registerForm.formState.errors.username && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{registerForm.formState.errors.username.message}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="reg-password" className="text-xs font-medium text-muted-foreground">
                    设置密码
                  </label>
                  <Input
                    id="reg-password"
                    type="password"
                    autoComplete="new-password"
                    placeholder="至少 6 位"
                    {...registerForm.register('password')}
                  />
                  {registerForm.formState.errors.password && (
                    <p className="text-xs text-rose-600 dark:text-rose-400">{registerForm.formState.errors.password.message}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="reg-confirm" className="text-xs font-medium text-muted-foreground">
                    确认密码
                  </label>
                  <Input
                    id="reg-confirm"
                    type="password"
                    autoComplete="new-password"
                    placeholder="再次输入密码"
                    {...registerForm.register('confirmPassword')}
                  />
                  {registerForm.formState.errors.confirmPassword && (
                    <p className="text-xs text-rose-600 dark:text-rose-400">
                      {registerForm.formState.errors.confirmPassword.message}
                    </p>
                  )}
                </div>
              </div>

              <AsyncActionButton
                type="submit"
                size="lg"
                className="w-full"
                pending={registerMutation.isPending}
                pendingLabel="正在初始化..."
              >
                <ShieldCheck className="h-4 w-4" />
                完成初始化并进入
              </AsyncActionButton>
            </form>
          )}

          {setupQuery.isError && (
            <p className="text-center text-xs text-muted-foreground">
              {formatApiError(setupQuery.error).message}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
