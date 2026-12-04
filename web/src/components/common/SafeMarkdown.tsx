import { Fragment, type ReactNode } from 'react'

function isSafeHref(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<Fragment key={key++}>{text.slice(lastIndex, match.index)}</Fragment>)
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>,
      )
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px] text-foreground break-all"
        >
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
      if (linkMatch) {
        const [, label, href] = linkMatch
        if (isSafeHref(href)) {
          nodes.push(
            <a
              key={key++}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-2 hover:opacity-80"
            >
              {label}
            </a>,
          )
        } else {
          nodes.push(<Fragment key={key++}>{label}</Fragment>)
        }
      }
    }
    lastIndex = match.index + token.length
  }

  if (lastIndex < text.length) {
    nodes.push(<Fragment key={key++}>{text.slice(lastIndex)}</Fragment>)
  }
  return nodes
}

export function SafeMarkdown({ content, className }: { content: string; className?: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let listItems: string[] = []
  let ordered = false
  let key = 0

  const flushList = () => {
    if (listItems.length === 0) return
    const items = listItems.map((item, idx) => (
      <li key={idx} className="leading-relaxed">
        {renderInline(item)}
      </li>
    ))
    blocks.push(
      ordered ? (
        <ol key={key++} className="list-decimal space-y-1 pl-5">
          {items}
        </ol>
      ) : (
        <ul key={key++} className="list-disc space-y-1 pl-5">
          {items}
        </ul>
      ),
    )
    listItems = []
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      flushList()
      continue
    }
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line)
    if (headingMatch) {
      flushList()
      blocks.push(
        <h4 key={key++} className="pt-1 text-xs font-semibold text-foreground">
          {renderInline(headingMatch[2])}
        </h4>,
      )
      continue
    }
    const bulletMatch = /^[-*]\s+(.+)$/.exec(line)
    if (bulletMatch) {
      if (listItems.length > 0 && ordered) flushList()
      ordered = false
      listItems.push(bulletMatch[1])
      continue
    }
    const numMatch = /^\d+\.\s+(.+)$/.exec(line)
    if (numMatch) {
      if (listItems.length > 0 && !ordered) flushList()
      ordered = true
      listItems.push(numMatch[1])
      continue
    }
    flushList()
    blocks.push(
      <p key={key++} className="leading-relaxed">
        {renderInline(line)}
      </p>,
    )
  }
  flushList()

  return <div className={className ?? 'space-y-1.5 text-xs text-muted-foreground'}>{blocks}</div>
}
