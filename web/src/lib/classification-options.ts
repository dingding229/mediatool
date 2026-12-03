import languageCatalog from './classification-languages.json'

export interface Choice<T extends string | number = string | number> {
  value: T
  label: string
}

export const GENRES: Array<{ value: number; label: string; type: 'movie' | 'series' | 'both' }> = [
  { value: 28, label: '动作', type: 'movie' },
  { value: 12, label: '冒险', type: 'movie' },
  { value: 16, label: '动画', type: 'both' },
  { value: 35, label: '喜剧', type: 'both' },
  { value: 80, label: '犯罪', type: 'both' },
  { value: 99, label: '纪录片', type: 'both' },
  { value: 18, label: '剧情', type: 'both' },
  { value: 10751, label: '家庭', type: 'both' },
  { value: 14, label: '奇幻', type: 'movie' },
  { value: 36, label: '历史', type: 'movie' },
  { value: 27, label: '恐怖', type: 'movie' },
  { value: 10402, label: '音乐', type: 'movie' },
  { value: 9648, label: '悬疑', type: 'both' },
  { value: 10749, label: '爱情', type: 'movie' },
  { value: 878, label: '科幻', type: 'movie' },
  { value: 10770, label: '电视电影', type: 'movie' },
  { value: 53, label: '惊悚', type: 'movie' },
  { value: 10752, label: '战争', type: 'movie' },
  { value: 37, label: '西部', type: 'both' },
  { value: 10759, label: '动作与冒险', type: 'series' },
  { value: 10762, label: '儿童', type: 'series' },
  { value: 10763, label: '新闻', type: 'series' },
  { value: 10764, label: '真人秀', type: 'series' },
  { value: 10765, label: '科幻与奇幻', type: 'series' },
  { value: 10766, label: '肥皂剧', type: 'series' },
  { value: 10767, label: '脱口秀', type: 'series' },
  { value: 10768, label: '战争与政治', type: 'series' },
]

const REGION_CODES =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(
    ' ',
  )

const regionDisplay = new Intl.DisplayNames(['zh-CN'], { type: 'region' })

export const COUNTRIES: Choice<string>[] = REGION_CODES.map((value) => ({
  value,
  label: regionDisplay.of(value) || value,
}))

const languageDisplay = new Intl.DisplayNames(['zh-CN'], { type: 'language', fallback: 'none' })
const languageLabels: Record<string, string> = {
  ...languageCatalog,
  cmn: '汉语（普通话）',
}

export function languageLabel(value: string): string {
  try {
    return languageLabels[value] || languageDisplay.of(value) || `已保存语言 ${value}`
  } catch {
    return `已保存语言 ${value}`
  }
}

export const LANGUAGES: Choice<string>[] = Object.keys(languageCatalog).map((value) => ({
  value,
  label: languageLabel(value),
}))

export function genreChoices(type: string, selected: number[]): Choice<number>[] {
  const options: Choice<number>[] = GENRES.filter((g) => g.type === 'both' || g.type === type).map(
    (g) => ({ value: g.value, label: g.label }),
  )
  for (const value of selected) {
    if (!options.some((o) => o.value === value)) {
      options.push({
        value,
        label: GENRES.find((g) => g.value === value)?.label || `已保存题材 ${value}`,
      })
    }
  }
  return options
}

export function countryChoices(selected: string[]): Choice<string>[] {
  return [
    ...COUNTRIES,
    ...selected
      .filter((v) => !COUNTRIES.some((c) => c.value === v))
      .map((value) => ({ value, label: `已保存地区 ${value}` })),
  ]
}

export function languageChoices(selected: string[]): Choice<string>[] {
  return [
    ...LANGUAGES,
    ...[...new Set(selected)]
      .filter((v) => !LANGUAGES.some((l) => l.value === v))
      .map((value) => ({ value, label: languageLabel(value) })),
  ]
}

export function genreSummary(ids: number[] | null | undefined): string {
  if (!ids || ids.length === 0) return '不限题材'
  return ids.map((id) => GENRES.find((g) => g.value === id)?.label || `#${id}`).join(' / ')
}

export function countrySummary(codes: string[] | null | undefined): string {
  if (!codes || codes.length === 0) return '不限地区'
  const labels = codes.map((c) => COUNTRIES.find((x) => x.value === c)?.label || c)
  return labels.length <= 4 ? labels.join(' / ') : `${labels.slice(0, 4).join(' / ')} 等 ${labels.length} 项`
}

export function languageSummary(codes: string[] | null | undefined): string {
  if (!codes || codes.length === 0) return '不限语言'
  const labels = codes.map((c) => languageLabel(c))
  return labels.length <= 4 ? labels.join(' / ') : `${labels.slice(0, 4).join(' / ')} 等 ${labels.length} 项`
}

export function mediaTypeLabel(type: string): string {
  if (type === 'movie') return '电影'
  if (type === 'series') return '电视剧'
  if (type === 'anime') return '动漫'
  return type || '—'
}
