import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('../../src/client/utils/webqqApi', () => ({
  fetchFavEmojiList: vi.fn(async () => []),
}))

import { fetchFavEmojiList } from '../../src/client/utils/webqqApi'
import { setCurrentUin } from '../../src/client/utils/currentUin'
import {
  type FavEmoji,
  MAX_RECENT_FAV_EMOJIS,
  getCachedFavEmojis,
  setCachedFavEmojis,
  clearFavEmojiCache,
  getRecentFavEmojis,
  addRecentFavEmoji,
  removeRecentFavEmoji,
  syncRecentFavEmojis,
  loadFavEmojiList,
} from '../../src/client/utils/favEmojiStore'

const store = new Map<string, string>()
const g = globalThis as unknown as { localStorage: Storage }
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size },
} as Storage

const emoji = (id: number, overrides: Partial<FavEmoji> = {}): FavEmoji => ({
  emoId: id,
  resId: `res_${id}`,
  url: `https://example.com/${id}.png`,
  desc: `emoji-${id}`,
  ...overrides,
})

describe('favEmojiStore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    store.clear()
    clearFavEmojiCache()
  })

  it('未登录时不读写缓存和最近使用', async () => {
    setCachedFavEmojis([emoji(1)])
    expect(getCachedFavEmojis()).toBeNull()
    expect(addRecentFavEmoji(emoji(1))).toEqual([])
    expect(getRecentFavEmojis()).toEqual([])

    vi.mocked(fetchFavEmojiList).mockResolvedValueOnce([emoji(1)])
    const res = await loadFavEmojiList()
    expect(res).toEqual({ list: [], stale: true })
    expect(getCachedFavEmojis()).toBeNull()
  })

  it('内存缓存按账号隔离，切号不会串号', () => {
    setCurrentUin('10001')
    setCachedFavEmojis([emoji(1)])
    expect(getCachedFavEmojis()).toEqual([emoji(1)])

    setCurrentUin('10002')
    expect(getCachedFavEmojis()).toBeNull()
  })

  it('loadFavEmojiList 命中缓存时不重复请求，force 时重新拉取', async () => {
    setCurrentUin('10001')
    vi.mocked(fetchFavEmojiList)
      .mockResolvedValueOnce([emoji(1)])
      .mockResolvedValueOnce([emoji(1), emoji(2)])

    expect(await loadFavEmojiList()).toEqual({ list: [emoji(1)], stale: false })
    expect(await loadFavEmojiList()).toEqual({ list: [emoji(1)], stale: false })
    expect(fetchFavEmojiList).toHaveBeenCalledTimes(1)

    expect(await loadFavEmojiList(true)).toEqual({ list: [emoji(1), emoji(2)], stale: false })
    expect(fetchFavEmojiList).toHaveBeenCalledTimes(2)
    expect(getCachedFavEmojis()).toEqual([emoji(1), emoji(2)])
  })

  it('请求进行中切换账号时丢弃旧账号结果且不污染新账号缓存', async () => {
    const pending = Promise.withResolvers<FavEmoji[]>()
    vi.mocked(fetchFavEmojiList).mockReturnValueOnce(pending.promise)

    setCurrentUin('10001')
    const loading = loadFavEmojiList()

    setCurrentUin('10002')
    setCachedFavEmojis([emoji(2)])

    pending.resolve([emoji(1)])
    expect(await loading).toEqual({ list: [], stale: true })
    expect(getCachedFavEmojis()).toEqual([emoji(2)])
  })

  it('最近使用按账号隔离、去重置顶、截断上限并支持删除', () => {
    setCurrentUin('10001')
    for (let i = 1; i <= MAX_RECENT_FAV_EMOJIS + 2; i++) {
      addRecentFavEmoji(emoji(i))
    }
    const recent = getRecentFavEmojis()
    expect(recent).toHaveLength(MAX_RECENT_FAV_EMOJIS)
    expect(recent[0].emoId).toBe(MAX_RECENT_FAV_EMOJIS + 2)

    addRecentFavEmoji(emoji(5))
    expect(getRecentFavEmojis()[0].emoId).toBe(5)
    expect(getRecentFavEmojis().filter(e => e.emoId === 5)).toHaveLength(1)

    removeRecentFavEmoji(emoji(5))
    expect(getRecentFavEmojis().some(e => e.emoId === 5)).toBe(false)

    setCurrentUin('10002')
    expect(getRecentFavEmojis()).toEqual([])
  })

  it('syncRecentFavEmojis 刷新链接并剔除服务端已删除的表情', () => {
    setCurrentUin('10001')
    addRecentFavEmoji(emoji(1, { url: 'https://old/1.png' }))
    addRecentFavEmoji(emoji(2, { url: 'https://old/2.png' }))

    const latest = [emoji(2, { url: 'https://new/2.png', desc: 'updated' }), emoji(3)]
    const synced = syncRecentFavEmojis(latest)
    expect(synced).toEqual([emoji(2, { url: 'https://new/2.png', desc: 'updated' })])
    expect(getRecentFavEmojis()).toEqual(synced)
  })
})
