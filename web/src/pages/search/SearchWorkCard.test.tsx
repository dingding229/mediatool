import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SafeMarkdown } from '@/components/common/SafeMarkdown'
import { SearchWorkCard } from './SearchWorkCard'

describe('S17 SearchWorkCard', () => {
  it('renders TMDB poster, metadata badges, and expandable overview', () => {
    const longOverview =
      '一段很长的剧集简介内容，用于测试超过两三行时截断显示以及展开收起交互。主角在动荡年代中历经考验与抉择，逐步揭开尘封多年的家族秘密，并与志同道合的伙伴携手前行，最终守护心中所爱与正义。'
    render(
      <SearchWorkCard
        media={{
          id: 300146,
          mediaType: 'series',
          title: '嫁金钗',
          originalTitle: 'Jia Jin Chai',
          year: '2026',
          posterPath: '/poster-300146.jpg',
          overview: longOverview,
        }}
        onEditIdentity={vi.fn()}
      />,
    )

    const img = screen.getByAltText('嫁金钗 海报') as HTMLImageElement
    expect(img.getAttribute('src')).toBe('/api/v1/media/tmdb/image?path=%2Fposter-300146.jpg')
    expect(screen.getByText('嫁金钗')).toBeInTheDocument()
    expect(screen.getByText('剧集')).toBeInTheDocument()
    expect(screen.getByText('2026')).toBeInTheDocument()
    expect(screen.getByText('TMDB 300146')).toBeInTheDocument()

    const overview = screen.getByTestId('search-work-overview')
    expect(overview.className).toContain('line-clamp-3')
    fireEvent.click(screen.getByRole('button', { name: '展开简介' }))
    expect(overview.className).not.toContain('line-clamp-3')
    expect(screen.getByRole('button', { name: '收起简介' })).toBeInTheDocument()
  })

  it('renders placeholder when posterPath is missing', () => {
    render(
      <SearchWorkCard
        media={{
          id: 1001,
          mediaType: 'movie',
          title: '无海报影片',
          originalTitle: '',
          year: '2025',
          posterPath: '',
          overview: '简短简介',
        }}
        onEditIdentity={vi.fn()}
      />,
    )

    expect(screen.getByLabelText('暂无海报占位')).toBeInTheDocument()
    expect(screen.getByText('简短简介')).toBeInTheDocument()
  })
})

describe('S17 SafeMarkdown release notes rendering', () => {
  it('renders headings, lists, bold, code, and safe links while neutralizing unsafe HTML/URLs', () => {
    const md = [
      '## 更新内容',
      '- **生产修复**：修复 `idleupdate` 窗口校验',
      '- 查看 [安全链接](https://github.com/dingding229/mediatool) 与 [恶意链接](javascript:alert(1))',
      '<script>window.__xss=1</script>',
    ].join('\n')

    const { container } = render(<SafeMarkdown content={md} />)
    expect(screen.getByText('更新内容')).toBeInTheDocument()
    expect(screen.getByText('生产修复')).toBeInTheDocument()
    expect(screen.getByText('idleupdate')).toBeInTheDocument()
    const safeLink = screen.getByRole('link', { name: '安全链接' })
    expect(safeLink).toHaveAttribute('href', 'https://github.com/dingding229/mediatool')
    expect(screen.queryByRole('link', { name: '恶意链接' })).toBeNull()
    expect(container.querySelector('script')).toBeNull()
  })
})
