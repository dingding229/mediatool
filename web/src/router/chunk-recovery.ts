const STORAGE_KEY = 'media-tool:chunk-recovery:v1'
const COOLDOWN_MS = 30_000

type SessionStore = Pick<Storage, 'getItem' | 'setItem'>

export function isChunkLoadError(error: unknown): boolean {
  const message = typeof error === 'string' ? error : (error as { message?: unknown } | null)?.message
  return (
    typeof message === 'string' &&
    /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|failed to load module script|loading (?:css )?chunk .+ failed|unable to preload css/i.test(
      message,
    )
  )
}

export function reserveChunkReload(storage: SessionStore, target: string, now = Date.now()): boolean {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    const saved = raw ? JSON.parse(raw) : {}
    const entries = Object.fromEntries(
      Object.entries(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}).filter(
        ([, at]) => typeof at === 'number' && Number.isFinite(at) && now - at < COOLDOWN_MS,
      ),
    )
    if (Object.hasOwn(entries, target)) return false
    entries[target] = now
    storage.setItem(STORAGE_KEY, JSON.stringify(entries))
    return true
  } catch {
    return false
  }
}

export function installChunkRecovery(onExhausted: () => void, browser: Window = window): () => void {
  let reloading = ''

  const recover = (error: unknown, targetHref?: string): boolean => {
    if (!isChunkLoadError(error)) return false
    const target = targetHref || browser.location.href
    if (reloading === target) return true
    try {
      if (reserveChunkReload(browser.sessionStorage, target)) {
        reloading = target
        browser.location.reload()
        return true
      }
    } catch {
      reloading = ''
    }
    onExhausted()
    return true
  }

  const onPreloadError = (event: Event) => {
    const payload = (event as Event & { payload?: unknown }).payload
    if (recover(payload)) {
      event.preventDefault()
    }
  }

  const onWindowError = (event: ErrorEvent) => {
    recover(event.error ?? event.message)
  }

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    recover(event.reason)
  }

  browser.addEventListener('vite:preloadError', onPreloadError)
  browser.addEventListener('error', onWindowError)
  browser.addEventListener('unhandledrejection', onUnhandledRejection)

  return () => {
    browser.removeEventListener('vite:preloadError', onPreloadError)
    browser.removeEventListener('error', onWindowError)
    browser.removeEventListener('unhandledrejection', onUnhandledRejection)
  }
}
