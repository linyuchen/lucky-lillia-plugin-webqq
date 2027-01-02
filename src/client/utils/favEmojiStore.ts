import { fetchFavEmojiList } from './webqqApi'
import { getCurrentUin } from './currentUin'

export interface FavEmoji {
  emoId: number
  resId: string
  url: string
  desc: string
}

const RECENT_FAV_EMOJI_BASE_KEY = 'webqq_recent_fav_emojis'
export const MAX_RECENT_FAV_EMOJIS = 8

let cachedUin: string | null = null
let cachedEmojis: FavEmoji[] | null = null

export function isSameFavEmoji(
  a: Pick<FavEmoji, 'emoId' | 'resId'>,
  b: Pick<FavEmoji, 'emoId' | 'resId'>
): boolean {
  if (a.resId && b.resId) return a.resId === b.resId
  return a.emoId === b.emoId
}

export function getCachedFavEmojis(): FavEmoji[] | null {
  const uin = getCurrentUin()
  if (!uin || cachedUin !== uin) return null
  return cachedEmojis
}

export function setCachedFavEmojis(list: FavEmoji[], expectedUin?: string | null): void {
  const currentUin = getCurrentUin()
  const targetUin = expectedUin === undefined ? currentUin : expectedUin
  if (!currentUin || !targetUin || targetUin !== currentUin) return
  cachedUin = currentUin
  cachedEmojis = list
}

export function clearFavEmojiCache(): void {
  cachedUin = null
  cachedEmojis = null
}

// 未登录时返回 null: 不能退化成无前缀的共享桶, 那会让不同账号的最近表情混在一起
function getRecentFavEmojiKey(): string | null {
  const uin = getCurrentUin()
  return uin ? `${uin}-${RECENT_FAV_EMOJI_BASE_KEY}` : null
}

export function getRecentFavEmojis(): FavEmoji[] {
  const key = getRecentFavEmojiKey()
  if (!key) return []
  try {
    const stored = localStorage.getItem(key)
    if (!stored) return []
    const parsed = JSON.parse(stored)
    if (!Array.isArray(parsed)) return []
    return parsed.slice(0, MAX_RECENT_FAV_EMOJIS)
  } catch {
    return []
  }
}

export function addRecentFavEmoji(emoji: FavEmoji): FavEmoji[] {
  const key = getRecentFavEmojiKey()
  if (!key) return []
  const recent = getRecentFavEmojis().filter(e => !isSameFavEmoji(e, emoji))
  recent.unshift(emoji)
  const next = recent.slice(0, MAX_RECENT_FAV_EMOJIS)
  localStorage.setItem(key, JSON.stringify(next))
  return next
}

export function removeRecentFavEmoji(target: Pick<FavEmoji, 'emoId' | 'resId'>): FavEmoji[] {
  const key = getRecentFavEmojiKey()
  if (!key) return []
  const next = getRecentFavEmojis().filter(e => !isSameFavEmoji(e, target))
  localStorage.setItem(key, JSON.stringify(next))
  return next
}

/** 用服务端最新列表校正本地最近使用，刷新链接并剔除已删除项 */
export function syncRecentFavEmojis(latest: FavEmoji[]): FavEmoji[] {
  const key = getRecentFavEmojiKey()
  if (!key) return []
  const current = getRecentFavEmojis()
  if (current.length === 0) return []
  const synced: FavEmoji[] = []
  for (const item of current) {
    const matched = latest.find(e => isSameFavEmoji(e, item))
    if (matched && !synced.some(e => isSameFavEmoji(e, matched))) {
      synced.push(matched)
    }
  }
  localStorage.setItem(key, JSON.stringify(synced))
  return synced
}

export async function loadFavEmojiList(force = false): Promise<{ list: FavEmoji[]; stale: boolean }> {
  const requestUin = getCurrentUin()
  if (!force) {
    const cached = getCachedFavEmojis()
    if (cached) return { list: cached, stale: false }
  }

  const rawList = await fetchFavEmojiList()
  const list: FavEmoji[] = rawList.map((item, idx) => ({
    emoId: item.emoId ?? idx,
    resId: item.resId || item.emojiId || '',
    url: item.url,
    desc: item.desc || '',
  }))

  const currentUin = getCurrentUin()
  if (!requestUin || currentUin !== requestUin) {
    return { list: [], stale: true }
  }

  setCachedFavEmojis(list, requestUin)
  return { list, stale: false }
}
