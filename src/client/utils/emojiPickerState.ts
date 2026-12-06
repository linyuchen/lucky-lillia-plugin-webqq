import { getCurrentUin } from './currentUin'

export type EmojiPickerTab = 'qq' | 'emoji' | 'fav'
export type EmojiPickerScope = 'chat' | 'reaction'

export interface EmojiPickerMemory {
  tab: EmojiPickerTab
  scrollTop: Record<EmojiPickerTab, number>
}

const STATE_BASE_KEY = 'webqq_emoji_picker_state'
const VALID_TABS: ReadonlySet<EmojiPickerTab> = new Set(['qq', 'emoji', 'fav'])

const memoryCache = new Map<string, EmojiPickerMemory>()

function createDefaultState(): EmojiPickerMemory {
  return {
    tab: 'qq',
    scrollTop: { qq: 0, emoji: 0, fav: 0 },
  }
}

function getStorageKey(scope: EmojiPickerScope): string | null {
  const uin = getCurrentUin()
  return uin ? `${uin}-${STATE_BASE_KEY}_${scope}` : null
}

function getCacheKey(scope: EmojiPickerScope): string {
  return `${getCurrentUin() || '__anon__'}:${scope}`
}

function sanitizeScrollTop(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0
  return Math.round(value)
}

function normalizeState(raw: unknown): EmojiPickerMemory {
  const fallback = createDefaultState()
  if (!raw || typeof raw !== 'object') return fallback
  const obj = raw as Record<string, unknown>
  const tab = VALID_TABS.has(obj.tab as EmojiPickerTab) ? (obj.tab as EmojiPickerTab) : 'qq'
  const rawScroll = (obj.scrollTop && typeof obj.scrollTop === 'object')
    ? (obj.scrollTop as Record<string, unknown>)
    : {}
  return {
    tab,
    scrollTop: {
      qq: sanitizeScrollTop(rawScroll.qq),
      emoji: sanitizeScrollTop(rawScroll.emoji),
      fav: sanitizeScrollTop(rawScroll.fav),
    },
  }
}

function loadRawState(scope: EmojiPickerScope): EmojiPickerMemory {
  const cacheKey = getCacheKey(scope)
  const cached = memoryCache.get(cacheKey)
  if (cached) return cached

  const storageKey = getStorageKey(scope)
  let state = createDefaultState()
  if (storageKey) {
    try {
      const stored = localStorage.getItem(storageKey)
      if (stored) state = normalizeState(JSON.parse(stored))
    } catch {
      state = createDefaultState()
    }
  }
  memoryCache.set(cacheKey, state)
  return state
}

function writeStorage(scope: EmojiPickerScope, state: EmojiPickerMemory): void {
  const storageKey = getStorageKey(scope)
  if (!storageKey) return
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
  } catch { /* ignore quota errors */ }
}

export function getEmojiPickerState(scope: EmojiPickerScope, allowFav: boolean): EmojiPickerMemory {
  const state = loadRawState(scope)
  return {
    tab: !allowFav && state.tab === 'fav' ? 'qq' : state.tab,
    scrollTop: { ...state.scrollTop },
  }
}

export function saveEmojiPickerTab(scope: EmojiPickerScope, tab: EmojiPickerTab): void {
  const state = loadRawState(scope)
  const next: EmojiPickerMemory = {
    tab,
    scrollTop: { ...state.scrollTop },
  }
  memoryCache.set(getCacheKey(scope), next)
  writeStorage(scope, next)
}

export function saveEmojiPickerScrollTop(
  scope: EmojiPickerScope,
  tab: EmojiPickerTab,
  scrollTop: number,
  persist = true,
): void {
  const state = loadRawState(scope)
  const next: EmojiPickerMemory = {
    tab: state.tab,
    scrollTop: {
      ...state.scrollTop,
      [tab]: sanitizeScrollTop(scrollTop),
    },
  }
  memoryCache.set(getCacheKey(scope), next)
  if (persist) writeStorage(scope, next)
}

export function flushEmojiPickerState(scope: EmojiPickerScope): void {
  const state = memoryCache.get(getCacheKey(scope))
  if (state) writeStorage(scope, state)
}

export function resetEmojiPickerMemoryCache(): void {
  memoryCache.clear()
}
