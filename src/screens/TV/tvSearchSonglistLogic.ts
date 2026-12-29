import type { ListInfoItem } from '@/store/songlist/state'

export interface TVSonglistGridLayout {
  columns: number
  gap: number
  rowGap: number
  cardPad: number
  cardWidth: number
  coverWidth: number
  coverHeight: number
  cardHeight: number
  rowStride: number
}

export interface TVSonglistGridNeighbors {
  prevColIndex: number | null
  nextColIndex: number | null
  upIndex: number | null
  downIndex: number | null
  isFirstRow: boolean
  isLastRow: boolean
  isFirstCol: boolean
}

/**
 * 归一化歌单封面 URL：
 * - 修复 KG 搜索接口返回的 `{size}` 占位符（替换为 400）
 * - 去除首尾空白，空串返回 undefined
 */
export const normalizeSonglistCoverUrl = (url?: string | null): string | undefined => {
  if (!url) return undefined
  const trimmed = url.trim()
  if (!trimmed) return undefined
  return trimmed.replace(/\{size\}/gi, '400')
}

export const getSonglistItemKey = (item: Pick<ListInfoItem, 'source' | 'id'>): string => `${item.source}__${item.id}`

export const normalizeSonglistItem = (item: ListInfoItem): ListInfoItem => ({
  ...item,
  name: (item.name ?? '').trim(),
  author: (item.author ?? '').trim(),
  desc: item.desc ? item.desc.trim() : item.desc,
  img: normalizeSonglistCoverUrl(item.img),
})

/**
 * 清洗并按 `source__id` 去重歌单列表，保持首次出现顺序。
 */
export const dedupeSonglistItems = (
  items: readonly ListInfoItem[],
  existingKeys?: ReadonlySet<string>,
): ListInfoItem[] => {
  const seen = new Set<string>(existingKeys ?? [])
  const out: ListInfoItem[] = []
  for (const raw of items) {
    if (!raw?.id || !raw?.source) continue
    const normalized = normalizeSonglistItem(raw)
    if (!normalized.name) continue
    const key = getSonglistItemKey(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(normalized)
  }
  return out
}

/**
 * 构造紧凑单行副标题（供 3 列海报卡片展示）：
 * 优先显示「曲目数 · 播放量」，缺失时回退到作者名，避免与封面角标重复堆叠源名。
 */
export const formatSonglistCardMeta = (
  item: Pick<ListInfoItem, 'author' | 'total' | 'play_count' | 'source'>,
  sourceLabel?: string,
): string => {
  const parts: string[] = []
  const totalRaw = item.total != null ? String(item.total).trim() : ''
  if (totalRaw && totalRaw !== '0') {
    parts.push(/^\d+$/.test(totalRaw) ? `${totalRaw}首` : totalRaw)
  }
  const playRaw = item.play_count ? String(item.play_count).trim() : ''
  if (playRaw && playRaw !== '0') {
    parts.push(playRaw)
  }
  if (!parts.length && item.author?.trim()) {
    parts.push(item.author.trim())
  }
  if (!parts.length) {
    parts.push(sourceLabel ?? item.source.toUpperCase())
  }
  return parts.join(' · ')
}

/**
 * 优化 B1（竖屏车机自适应修正版）：根据结果容器实测宽度动态计算歌单海报墙网格几何。
 * - 严格保证 `columns * cardWidth + (columns - 1) * gap <= containerWidth`（先扣掉列表内容内边距 8*scale），
 *   任何窄面板（如 13.2 寸 3:4 竖屏车机）、分屏或超宽屏都不会再因卡宽下限撑破面板被裁切；
 * - 按目标卡宽（默认 150 缩放单位）自动求最佳列数，支持 1~6 列：
 *   内宽 ~260dp 排 1~2 列完整卡片，全宽 ~760dp（上下分栏）排 4 列，超宽屏自动 5~6 列。
 */
export const computeSonglistGridLayout = (
  containerWidth: number,
  scale: (n: number) => number = n => n,
  targetCardWidth?: number,
): TVSonglistGridLayout => {
  const contentInset = Math.max(2, Math.round(scale(4))) * 2
  const rawWidth = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : scale(640)
  const usableWidth = Math.max(Math.round(scale(100)), Math.floor(rawWidth) - contentInset)
  const gap = Math.max(6, Math.round(scale(12)))
  const rowGap = Math.max(8, Math.round(scale(12)))
  const cardPad = Math.max(4, Math.round(scale(7)))

  const idealCard = targetCardWidth && targetCardWidth > 0
    ? targetCardWidth
    : (usableWidth >= scale(852) ? 156 : 148)
  const maxCols = usableWidth < scale(240) ? 3 : 6
  let columns = Math.floor((usableWidth + gap) / (scale(idealCard) + gap))
  columns = Math.max(1, Math.min(maxCols, columns))

  // 卡宽严格由可用宽度反算（向下取整），绝不设置会导致横向溢出的硬下限
  const cardWidth = Math.max(
    24,
    Math.floor((usableWidth - gap * (columns - 1)) / columns),
  )
  // 扣除 cardPad * 2 与 borderWidth * 2（4px），与卡片内部 width: '100%' 严格一致
  const coverWidth = Math.max(20, cardWidth - cardPad * 2 - 4)
  // 4:3 海报比例：上下分栏后一屏可同时看到 2~3 整行歌单封面与标题
  const coverHeight = Math.round(coverWidth * 0.78)
  const textBlockHeight = Math.round(scale(56))
  const cardHeight = cardPad + coverHeight + textBlockHeight
  const rowStride = cardHeight + rowGap

  return {
    columns,
    gap,
    rowGap,
    cardPad,
    cardWidth,
    coverWidth,
    coverHeight,
    cardHeight,
    rowStride,
  }
}

export const chunkSonglistRows = <T,>(items: readonly T[], columns: number): T[][] => {
  const safeCols = Math.max(1, Math.floor(columns))
  const rows: T[][] = []
  for (let i = 0; i < items.length; i += safeCols) {
    rows.push(items.slice(i, i + safeCols))
  }
  return rows
}

/**
 * 计算海报墙网格某格的四向遥控焦点索引：
 * - 非末行按下时若下一行对应列为空（末行不满列），自动落到末行最后一张卡，避免焦点死角。
 */
export const getSonglistGridNeighbors = (
  rowIndex: number,
  colIndex: number,
  totalCount: number,
  columns: number,
): TVSonglistGridNeighbors => {
  const safeCols = Math.max(1, Math.floor(columns))
  const index = rowIndex * safeCols + colIndex
  const totalRows = Math.ceil(totalCount / safeCols)
  const isFirstRow = rowIndex <= 0
  const isLastRow = rowIndex >= totalRows - 1
  const isFirstCol = colIndex <= 0

  return {
    prevColIndex: colIndex > 0 ? index - 1 : null,
    nextColIndex: (colIndex < safeCols - 1 && index + 1 < totalCount) ? index + 1 : null,
    upIndex: rowIndex > 0 ? index - safeCols : null,
    downIndex: isLastRow ? null : Math.min(totalCount - 1, index + safeCols),
    isFirstRow,
    isLastRow,
    isFirstCol,
  }
}

/**
 * 计算歌单搜索是否还有下一页：
 * - `all` 模式依据各源 `maxPages` 最大值；
 * - 单源模式依据 `Math.ceil(total / limit)`；
 * - 若翻页（page > 1）没有产生任何新增去重项，强制返回 false 防止死循环翻页。
 */
export const computeSonglistHasMore = (params: {
  source: string
  page: number
  total: number
  limit: number
  maxPages?: Partial<Record<string, number>>
  lastAddedCount?: number
}): boolean => {
  const { source, page, total, limit, maxPages, lastAddedCount } = params
  if (page > 1 && lastAddedCount === 0) return false
  if (source === 'all') {
    const pages = Object.values(maxPages ?? {}).filter((v): v is number => typeof v === 'number' && v > 0)
    const maxPage = pages.length ? Math.max(...pages) : 0
    return maxPage > 0 && page < maxPage
  }
  if (limit <= 0 || total <= 0) return false
  return page < Math.ceil(total / limit)
}
