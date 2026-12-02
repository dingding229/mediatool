import { SESSION_EXPIRED_EVENT } from './client'

export interface JobEventOptions {
  onTick: (event: { id?: string; data: string }) => void
  onStateChange?: (connected: boolean) => void
  initialLastEventId?: string
  baseRetryMs?: number
  maxRetryMs?: number
}

export interface JobEventSubscription {
  close: () => void
  getLastEventId: () => string | undefined
}

/**
 * Connects to GET /api/v1/jobs/events over fetch streaming so reconnects send
 * Last-Event-ID and 401 responses cleanly trigger session expiry.
 */
export function subscribeJobEvents(options: JobEventOptions): JobEventSubscription {
  let closed = false
  let lastEventId = options.initialLastEventId
  let retryMs = options.baseRetryMs ?? 1500
  const maxRetryMs = options.maxRetryMs ?? 30000
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let controller: AbortController | undefined

  const scheduleReconnect = () => {
    if (closed) return
    options.onStateChange?.(false)
    const wait = retryMs
    retryMs = Math.min(maxRetryMs, Math.round(retryMs * 1.8))
    retryTimer = setTimeout(() => {
      void connect()
    }, wait)
  }

  const parseChunk = (buffer: string): string => {
    const blocks = buffer.split(/\r?\n\r?\n/)
    const remainder = blocks.pop() ?? ''
    for (const block of blocks) {
      if (!block.trim()) continue
      let eventName = 'message'
      let eventId: string | undefined
      const dataLines: string[] = []
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith(':')) continue
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim()
        } else if (line.startsWith('id:')) {
          eventId = line.slice(3).trim()
          if (eventId) lastEventId = eventId
        } else if (line.startsWith('retry:')) {
          const parsed = Number.parseInt(line.slice(6).trim(), 10)
          if (Number.isFinite(parsed) && parsed >= 500) {
            retryMs = Math.min(maxRetryMs, parsed)
          }
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart())
        }
      }
      if (eventName === 'tick' || dataLines.length > 0) {
        options.onTick({ id: eventId, data: dataLines.join('\n') })
      }
    }
    return remainder
  }

  const connect = async () => {
    if (closed) return
    controller = new AbortController()
    const headers = new Headers({ Accept: 'text/event-stream' })
    if (lastEventId) {
      headers.set('Last-Event-ID', lastEventId)
    }

    try {
      const response = await fetch('/api/v1/jobs/events', {
        method: 'GET',
        headers,
        credentials: 'same-origin',
        signal: controller.signal,
      })

      if (response.status === 401) {
        options.onStateChange?.(false)
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
        }
        closed = true
        return
      }

      if (!response.ok || !response.body) {
        scheduleReconnect()
        return
      }

      retryMs = options.baseRetryMs ?? 1500
      options.onStateChange?.(true)

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (!closed) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        buffer = parseChunk(buffer)
      }
      if (!closed) scheduleReconnect()
    } catch {
      if (!closed) scheduleReconnect()
    }
  }

  void connect()

  return {
    close() {
      closed = true
      if (retryTimer) clearTimeout(retryTimer)
      controller?.abort()
      options.onStateChange?.(false)
    },
    getLastEventId() {
      return lastEventId
    },
  }
}
