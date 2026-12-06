import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = path.resolve(__dirname, '..')
const ATTR_RE = /\b(id|name|className|data-testid)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/g
const RISKY_RE = /(cookie|consent|gdpr|banner|(?<![a-zA-Z0-9])ad(?![a-zA-Z0-9])|advert|adsbox)/i

function collectTsxFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...collectTsxFiles(full))
    } else if (entry.isFile() && entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) {
      out.push(full)
    }
  }
  return out
}

describe('S27 Cosmetic Ad/Cookie Blocker Attribute Guard', () => {
  it('forbids blocker-prone words (cookie/consent/gdpr/banner/ad) in JSX id/name/className/data-testid', () => {
    const violations: string[] = []
    for (const file of collectTsxFiles(SRC_ROOT)) {
      const rel = path.relative(SRC_ROOT, file)
      const lines = fs.readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, idx) => {
        for (const m of line.matchAll(ATTR_RE)) {
          const attr = m[1]
          const val = m[2] ?? m[3] ?? m[4] ?? ''
          const hit = RISKY_RE.exec(val)
          if (hit) {
            violations.push(`${rel}:${idx + 1} ${attr}="${val}" (matched "${hit[0]}")`)
          }
        }
      })
    }
    expect(violations).toEqual([])
  })
})
