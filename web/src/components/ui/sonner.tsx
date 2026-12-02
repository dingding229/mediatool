import { Toaster as SonnerToaster, toast } from 'sonner'

export function Toaster({ theme = 'light' }: { theme?: 'light' | 'dark' }) {
  return (
    <SonnerToaster
      theme={theme}
      position="top-right"
      richColors
      closeButton
      toastOptions={{
        classNames: {
          toast: 'rounded-xl border border-border bg-popover text-popover-foreground shadow-lg',
        },
      }}
    />
  )
}

export { toast }
