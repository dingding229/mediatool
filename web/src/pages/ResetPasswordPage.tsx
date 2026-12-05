import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { KeyRound, LogOut } from 'lucide-react'
import { changeAdministratorPassword, logoutAdministrator } from '@/api/auth'
import { queryKeys } from '@/api/query-client'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { ErrorState } from '@/components/common/StateViews'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, '请输入当前密码'),
    newPassword: z.string().min(6, '新密码至少 6 位').max(64, '新密码不超过 64 位'),
    confirmPassword: z.string().min(6, '请再次输入新密码'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: '两次输入的新密码不一致',
    path: ['confirmPassword'],
  })

type PasswordValues = z.infer<typeof passwordSchema>

export function ResetPasswordPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const form = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  })

  const mutation = useMutation({
    mutationFn: (values: PasswordValues) =>
      changeAdministratorPassword(values.currentPassword, values.newPassword, values.confirmPassword),
    onSuccess: async () => {
      queryClient.setQueryData(queryKeys.auth.session, null)
      await navigate({ to: '/login', search: { passwordChanged: '1' } as never, replace: true })
    },
  })

  const logoutMutation = useMutation({
    mutationFn: () => logoutAdministrator(),
    onSettled: async () => {
      queryClient.setQueryData(queryKeys.auth.session, null)
      await navigate({ to: '/login', replace: true })
    },
  })

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <Card className="w-full max-w-[420px]">
        <CardHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <KeyRound className="h-5 w-5" />
          </div>
          <CardTitle>请修改管理员密码</CardTitle>
          <CardDescription>为保障系统安全，当前账号需要设置新密码后才能继续使用。</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {mutation.error && <ErrorState title="修改密码失败" error={mutation.error} />}
          <form className="space-y-3.5" onSubmit={form.handleSubmit((v) => mutation.mutate(v))} noValidate>
            <div className="space-y-1.5">
              <label htmlFor="cur-pwd" className="text-xs font-medium text-muted-foreground">
                当前密码
              </label>
              <Input id="cur-pwd" type="password" autoComplete="current-password" {...form.register('currentPassword')} />
              {form.formState.errors.currentPassword && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{form.formState.errors.currentPassword.message}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <label htmlFor="new-pwd" className="text-xs font-medium text-muted-foreground">
                新密码
              </label>
              <Input id="new-pwd" type="password" autoComplete="new-password" {...form.register('newPassword')} />
              {form.formState.errors.newPassword && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{form.formState.errors.newPassword.message}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <label htmlFor="confirm-pwd" className="text-xs font-medium text-muted-foreground">
                确认新密码
              </label>
              <Input id="confirm-pwd" type="password" autoComplete="new-password" {...form.register('confirmPassword')} />
              {form.formState.errors.confirmPassword && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{form.formState.errors.confirmPassword.message}</p>
              )}
            </div>
            <AsyncActionButton
              type="submit"
              size="lg"
              className="w-full"
              pending={mutation.isPending}
              pendingLabel="正在保存..."
            >
              保存并重新登录
            </AsyncActionButton>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
            >
              <LogOut className="h-3.5 w-3.5" />
              退出当前账号
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
