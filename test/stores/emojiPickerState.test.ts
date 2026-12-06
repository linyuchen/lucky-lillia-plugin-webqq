import { describe, it, expect, beforeEach } from 'vitest'
import { setCurrentUin } from '../../src/client/utils/currentUin'
import {
  getEmojiPickerState,
  saveEmojiPickerTab,
  saveEmojiPickerScrollTop,
  flushEmojiPickerState,
  resetEmojiPickerMemoryCache,
} from '../../src/client/utils/emojiPickerState'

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

describe('emojiPickerState', () => {
  beforeEach(() => {
    store.clear()
    resetEmojiPickerMemoryCache()
  })

  it('记住选中的标签页与各标签页的滚动位置，并持久化到 localStorage', () => {
    setCurrentUin('10001')
    saveEmojiPickerScrollTop('chat', 'qq', 240.6, false)
    saveEmojiPickerTab('chat', 'fav')
    saveEmojiPickerScrollTop('chat', 'fav', 520, false)
    flushEmojiPickerState('chat')

    // 模拟刷新页面后清空内存缓存
    resetEmojiPickerMemoryCache()

    expect(getEmojiPickerState('chat', true)).toEqual({
      tab: 'fav',
      scrollTop: { qq: 241, emoji: 0, fav: 520 },
    })
  })

  it('按账号和场景 (chat / reaction) 隔离状态', () => {
    setCurrentUin('10001')
    saveEmojiPickerTab('chat', 'fav')
    saveEmojiPickerScrollTop('chat', 'fav', 300)
    saveEmojiPickerTab('reaction', 'emoji')
    saveEmojiPickerScrollTop('reaction', 'emoji', 120)

    expect(getEmojiPickerState('chat', true).tab).toBe('fav')
    expect(getEmojiPickerState('reaction', false)).toEqual({
      tab: 'emoji',
      scrollTop: { qq: 0, emoji: 120, fav: 0 },
    })

    setCurrentUin('10002')
    expect(getEmojiPickerState('chat', true)).toEqual({
      tab: 'qq',
      scrollTop: { qq: 0, emoji: 0, fav: 0 },
    })
  })

  it('不允许收藏 tab 时从 fav 自动回退到 qq', () => {
    setCurrentUin('10001')
    saveEmojiPickerTab('reaction', 'fav')
    expect(getEmojiPickerState('reaction', false).tab).toBe('qq')
  })

  it('对负数和损坏的存档安全兜底', () => {
    setCurrentUin('10001')
    saveEmojiPickerScrollTop('chat', 'qq', -50)
    expect(getEmojiPickerState('chat', true).scrollTop.qq).toBe(0)

    store.set('10001-webqq_emoji_picker_state_chat', '{bad json')
    resetEmojiPickerMemoryCache()
    expect(getEmojiPickerState('chat', true)).toEqual({
      tab: 'qq',
      scrollTop: { qq: 0, emoji: 0, fav: 0 },
    })
  })
})
