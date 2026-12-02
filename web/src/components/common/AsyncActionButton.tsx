import type React from 'react'
import { Loader2 } from 'lucide-react'
import { Button, type ButtonProps } from '@/components/ui/button'

export interface AsyncActionButtonProps extends ButtonProps {
  pending?: boolean
  pendingLabel?: string
  children: React.ReactNode
}

/**
 * Mutation-driven async button: prevents double-submit purely via in-memory
 * TanStack Query mutation pending state (never persists locks across reloads).
 */
export function AsyncActionButton({
  pending = false,
  pendingLabel = '提交中...',
  disabled,
  children,
  ...props
}: AsyncActionButtonProps) {
  return (
    <Button disabled={disabled || pending} aria-busy={pending} {...props}>
      {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {pending ? pendingLabel : children}
    </Button>
  )
}
