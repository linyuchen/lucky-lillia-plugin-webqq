import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import { assetUrl } from '../../../context'
import { getCurrentUin } from '../../../utils/currentUin'
import type { FavEmoji } from '../../../utils/favEmojiStore'
import {
  type EmojiPickerTab,
  type EmojiPickerScope,
  getEmojiPickerState,
  saveEmojiPickerTab,
  saveEmojiPickerScrollTop,
  flushEmojiPickerState,
} from '../../../utils/emojiPickerState'
import { FavEmojiPanel } from './FavEmojiPanel'
import { markScrolling } from '../../../utils/scrollbar'

export type { FavEmoji, EmojiPickerTab }

// 可用的 QQ 表情 ID 列表（基于 public/face 目录）
const FACE_IDS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19,
  20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39,
  41, 42, 43, 46, 49, 53, 56, 59, 60, 63, 64, 66, 67, 74, 75, 76, 77, 78, 79,
  85, 86, 89, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109,
  110, 111, 112, 114, 116, 118, 119, 120, 121, 123, 124, 125, 129, 137, 144, 146, 147,
  169, 171, 172, 173, 174, 175, 176, 177, 178, 179, 181, 182, 183, 185, 187,
  201, 212, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, 272, 273, 277,
  281, 282, 283, 284, 285, 286, 287, 289, 293, 294, 295, 297, 298, 299,
  300, 302, 303, 305, 306, 307, 311, 312, 314, 317, 318, 319, 320, 323, 324, 325, 326,
  332, 333, 334, 336, 337, 338, 339, 341, 342, 343, 344, 345, 346, 347, 349,
  350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368, 369,
  370, 371, 372, 373, 374, 375, 376, 377, 378, 379, 380, 381, 382, 383, 384, 385, 386, 387, 388, 389,
  390, 391, 392, 393, 394, 395, 396, 397, 398, 399, 400, 401, 402, 403, 404, 405, 406, 407, 408, 409,
  410, 411, 412, 413, 415, 416, 417, 419, 420, 421, 422, 423, 424, 425, 426, 427, 428, 429, 430, 431, 432,
  451, 453, 454, 458, 459, 460, 461, 462
]

// Unicode emoji 列表（码点 -> 文件名映射）
const EMOJI_LIST: { codePoint: number; char: string }[] = [
  { codePoint: 0x2600, char: '☀' },
  { codePoint: 0x2615, char: '☕' },
  { codePoint: 0x263a, char: '☺' },
  { codePoint: 0x2728, char: '✨' },
  { codePoint: 0x2754, char: '❔' },
  { codePoint: 0x1f339, char: '🌹' },
  { codePoint: 0x1f349, char: '🍉' },
  { codePoint: 0x1f34e, char: '🍎' },
  { codePoint: 0x1f353, char: '🍓' },
  { codePoint: 0x1f35c, char: '🍜' },
  { codePoint: 0x1f35e, char: '🍞' },
  { codePoint: 0x1f367, char: '🍧' },
  { codePoint: 0x1f37a, char: '🍺' },
  { codePoint: 0x1f37b, char: '🍻' },
  { codePoint: 0x1f389, char: '🎉' },
  { codePoint: 0x1f3ea, char: '🏪' },
  { codePoint: 0x1f40e, char: '🐎' },
  { codePoint: 0x1f414, char: '🐔' },
  { codePoint: 0x1f41b, char: '🐛' },
  { codePoint: 0x1f42e, char: '🐮' },
  { codePoint: 0x1f433, char: '🐳' },
  { codePoint: 0x1f435, char: '🐵' },
  { codePoint: 0x1f436, char: '🐶' },
  { codePoint: 0x1f437, char: '🐷' },
  { codePoint: 0x1f438, char: '🐸' },
  { codePoint: 0x1f440, char: '👀' },
  { codePoint: 0x1f446, char: '👆' },
  { codePoint: 0x1f44a, char: '👊' },
  { codePoint: 0x1f44c, char: '👌' },
  { codePoint: 0x1f44d, char: '👍' },
  { codePoint: 0x1f44e, char: '👎' },
  { codePoint: 0x1f44f, char: '👏' },
  { codePoint: 0x1f462, char: '👢' },
  { codePoint: 0x1f466, char: '👦' },
  { codePoint: 0x1f467, char: '👧' },
  { codePoint: 0x1f47b, char: '👻' },
  { codePoint: 0x1f489, char: '💉' },
  { codePoint: 0x1f493, char: '💓' },
  { codePoint: 0x1f49d, char: '💝' },
  { codePoint: 0x1f4a3, char: '💣' },
  { codePoint: 0x1f4a4, char: '💤' },
  { codePoint: 0x1f4a6, char: '💦' },
  { codePoint: 0x1f4a8, char: '💨' },
  { codePoint: 0x1f4a9, char: '💩' },
  { codePoint: 0x1f4aa, char: '💪' },
  { codePoint: 0x1f4eb, char: '📫' },
  { codePoint: 0x1f525, char: '🔥' },
  { codePoint: 0x1f52b, char: '🔫' },
  { codePoint: 0x1f601, char: '😁' },
  { codePoint: 0x1f602, char: '😂' },
  { codePoint: 0x1f604, char: '😄' },
  { codePoint: 0x1f60a, char: '😊' },
  { codePoint: 0x1f60c, char: '😌' },
  { codePoint: 0x1f60d, char: '😍' },
  { codePoint: 0x1f60f, char: '😏' },
  { codePoint: 0x1f612, char: '😒' },
  { codePoint: 0x1f613, char: '😓' },
  { codePoint: 0x1f614, char: '😔' },
  { codePoint: 0x1f618, char: '😘' },
  { codePoint: 0x1f61a, char: '😚' },
  { codePoint: 0x1f61c, char: '😜' },
  { codePoint: 0x1f61d, char: '😝' },
  { codePoint: 0x1f62d, char: '😭' },
  { codePoint: 0x1f630, char: '😰' },
  { codePoint: 0x1f631, char: '😱' },
  { codePoint: 0x1f633, char: '😳' },
  { codePoint: 0x1f64f, char: '🙏' },
  { codePoint: 0x1f6ac, char: '🚬' },
]

const RECENT_EMOJI_BASE_KEY = 'webqq_recent_emojis'
// 未登录时返回 null: 不能退化成无前缀的共享桶, 那会让不同账号的最近表情混在一起
function getRecentEmojiKey(): string | null {
  const uin = getCurrentUin()
  return uin ? `${uin}-${RECENT_EMOJI_BASE_KEY}` : null
}
const MAX_RECENT = 8

// 缓存已加载过的 QQ 表情，避免重开时闪烁
const loadedFaceCache = new Set<number>()

// 最近表情项：type='face' 是 QQ 表情，type='emoji' 是 Unicode emoji
export interface RecentEmojiItem {
  type: 'face' | 'emoji'
  faceId?: number
  codePoint?: number
  char?: string
}

function getRecentEmojis(): RecentEmojiItem[] {
  const key = getRecentEmojiKey()
  if (!key) return []
  try {
    const stored = localStorage.getItem(key)
    if (!stored) return []
    const parsed = JSON.parse(stored)
    if (!Array.isArray(parsed)) return []
    // 兼容旧格式（纯数字数组）
    if (parsed.length > 0 && typeof parsed[0] === 'number') {
      return parsed.slice(0, MAX_RECENT).map((id: number) => ({ type: 'face' as const, faceId: id }))
    }
    return parsed.slice(0, MAX_RECENT)
  } catch {
    return []
  }
}

function addRecentEmoji(item: RecentEmojiItem) {
  const key = getRecentEmojiKey()
  if (!key) return
  const recent = getRecentEmojis().filter(r => {
    if (r.type !== item.type) return true
    if (r.type === 'face') return r.faceId !== item.faceId
    return r.codePoint !== item.codePoint
  })
  recent.unshift(item)
  localStorage.setItem(key, JSON.stringify(recent.slice(0, MAX_RECENT)))
}

interface EmojiPickerProps {
  onSelect: (faceId: number) => void
  onSelectEmoji?: (emoji: string) => void  // Unicode emoji 回调
  onSelectFavEmoji?: (emoji: FavEmoji) => void // 收藏表情回调（提供时显示「收藏」标签页）
  onClose: () => void
  position?: { x: number; y: number }
  inline?: boolean // 内联模式，不使用 absolute 定位
  triggerRef?: React.RefObject<HTMLElement | null> // 触发按钮 ref，防止点击按钮切换时先触发 click-outside
}

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  onSelect,
  onSelectEmoji,
  onSelectFavEmoji,
  onClose,
  position,
  inline,
  triggerRef,
}) => {
  const hasFavTab = Boolean(onSelectFavEmoji)
  const scope: EmojiPickerScope = hasFavTab ? 'chat' : 'reaction'
  const [loadedFaces, setLoadedFaces] = useState<Set<number>>(() => new Set(loadedFaceCache))
  const [recentEmojis, setRecentEmojis] = useState<RecentEmojiItem[]>(() => getRecentEmojis())
  const [activeTab, setActiveTab] = useState<EmojiPickerTab>(() => getEmojiPickerState(scope, hasFavTab).tab)
  const pickerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const contextMenuOpenRef = useRef(false)
  const pendingRestoreTabRef = useRef<EmojiPickerTab | null>(activeTab)
  const persistTimerRef = useRef<number | null>(null)

  const effectiveTab: EmojiPickerTab = activeTab === 'fav' && !hasFavTab ? 'qq' : activeTab
  const effectiveTabRef = useRef<EmojiPickerTab>(effectiveTab)
  effectiveTabRef.current = effectiveTab

  const handleContextMenuOpenChange = useCallback((open: boolean) => {
    contextMenuOpenRef.current = open
  }, [])

  const restoreScrollForTab = useCallback((tab: EmojiPickerTab) => {
    const el = contentRef.current
    if (!el) return
    const saved = getEmojiPickerState(scope, hasFavTab)
    el.scrollTop = saved.scrollTop[tab] || 0
    pendingRestoreTabRef.current = null
  }, [scope, hasFavTab])

  const persistCurrentScroll = useCallback(() => {
    const tab = effectiveTabRef.current
    if (pendingRestoreTabRef.current === tab) return
    const el = contentRef.current
    if (el) {
      saveEmojiPickerScrollTop(scope, tab, el.scrollTop, false)
    }
    flushEmojiPickerState(scope)
  }, [scope])

  useLayoutEffect(() => {
    if (effectiveTab === 'fav') {
      return
    }
    restoreScrollForTab(effectiveTab)
  }, [effectiveTab, restoreScrollForTab])

  const handleFavReady = useCallback(() => {
    if (effectiveTabRef.current === 'fav') {
      restoreScrollForTab('fav')
    }
  }, [restoreScrollForTab])

  const handleScroll = useCallback(() => {
    const el = contentRef.current
    if (!el) return
    markScrolling(el)
    const tab = effectiveTabRef.current
    if (pendingRestoreTabRef.current === tab) return
    saveEmojiPickerScrollTop(scope, tab, el.scrollTop, false)
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current)
    }
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null
      flushEmojiPickerState(scope)
    }, 150)
  }, [scope])

  useEffect(() => {
    return () => {
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current)
        persistTimerRef.current = null
      }
      persistCurrentScroll()
    }
  }, [persistCurrentScroll])

  const handleTabChange = useCallback((tab: EmojiPickerTab) => {
    if (tab === effectiveTabRef.current) return
    if (pendingRestoreTabRef.current !== effectiveTabRef.current && contentRef.current) {
      saveEmojiPickerScrollTop(scope, effectiveTabRef.current, contentRef.current.scrollTop, false)
    }
    pendingRestoreTabRef.current = tab
    saveEmojiPickerTab(scope, tab)
    setActiveTab(tab)
  }, [scope])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (contextMenuOpenRef.current) return
      const target = e.target as Node
      if (pickerRef.current?.contains(target)) return
      if (triggerRef?.current?.contains(target)) return
      onClose()
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !contextMenuOpenRef.current) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, triggerRef])

  const handleFaceLoad = useCallback((faceId: number) => {
    if (loadedFaceCache.has(faceId)) return
    loadedFaceCache.add(faceId)
    setLoadedFaces(prev => {
      const next = new Set(prev)
      next.add(faceId)
      return next
    })
  }, [])

  const handleSelectFace = (faceId: number) => {
    persistCurrentScroll()
    addRecentEmoji({ type: 'face', faceId })
    setRecentEmojis(getRecentEmojis())
    onSelect(faceId)
  }

  const handleSelectEmoji = (codePoint: number, char: string) => {
    persistCurrentScroll()
    addRecentEmoji({ type: 'emoji', codePoint, char })
    setRecentEmojis(getRecentEmojis())
    if (onSelectEmoji) {
      onSelectEmoji(char)
    }
  }

  const handleSelectFavEmoji = useCallback((emoji: FavEmoji) => {
    persistCurrentScroll()
    onSelectFavEmoji?.(emoji)
  }, [persistCurrentScroll, onSelectFavEmoji])

  const renderRecentItem = (item: RecentEmojiItem) => {
    if (item.type === 'face' && item.faceId !== undefined) {
      return (
        <button
          key={`recent-face-${item.faceId}`}
          type="button"
          onClick={() => handleSelectFace(item.faceId!)}
          className="w-full aspect-square max-w-8 mx-auto flex items-center justify-center hover:bg-theme-item rounded transition-colors cursor-pointer"
          title={`表情 ${item.faceId}`}
        >
          <img src={assetUrl(`/face/${item.faceId}.png`)} alt={`表情${item.faceId}`} className="w-6 h-6" />
        </button>
      )
    }
    if (item.type === 'emoji' && item.char) {
      return (
        <button
          key={`recent-emoji-${item.codePoint}`}
          type="button"
          onClick={() => handleSelectEmoji(item.codePoint!, item.char!)}
          className="w-full aspect-square max-w-8 mx-auto flex items-center justify-center hover:bg-theme-item rounded transition-colors text-xl cursor-pointer"
          title={item.char}
        >
          {item.char}
        </button>
      )
    }
    return null
  }

  const tabs: { id: EmojiPickerTab; label: string }[] = hasFavTab
    ? [
        { id: 'qq', label: 'QQ表情' },
        { id: 'emoji', label: 'Emoji' },
        { id: 'fav', label: '收藏' },
      ]
    : [
        { id: 'qq', label: 'QQ表情' },
        { id: 'emoji', label: 'Emoji' },
      ]

  return (
    <div
      ref={pickerRef}
      className={`${inline ? '' : 'absolute bottom-full left-0 mb-2'} glass glass-thick glass-dense r-card glass-pop origin-bottom-left z-50 w-[320px] max-w-[calc(100vw-2rem)]`}
      style={position ? { left: position.x, bottom: position.y } : undefined}
    >
      <div className="flex border-b border-theme-divider">
        {tabs.map((tab) => {
          const isActive = effectiveTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              className={`flex-1 px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors cursor-pointer ${
                isActive
                  ? 'text-pink-500 border-pink-500 font-medium'
                  : 'text-theme-secondary border-transparent hover:text-theme'
              }`}
              onClick={() => handleTabChange(tab.id)}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      <div ref={contentRef} onScroll={handleScroll} className="p-2 h-[280px] max-h-[45dvh] overflow-y-auto webqq-scroll">
        {effectiveTab === 'fav' && onSelectFavEmoji ? (
          <FavEmojiPanel
            onSelect={handleSelectFavEmoji}
            onContextMenuOpenChange={handleContextMenuOpenChange}
            onReady={handleFavReady}
          />
        ) : (
          <>
            {recentEmojis.length > 0 && (
              <>
                <div className="text-xs text-theme-hint mb-1">最近使用</div>
                <div className="grid grid-cols-8 gap-1 mb-2 pb-2 border-b border-theme-divider">
                  {recentEmojis.map((item) => renderRecentItem(item))}
                </div>
              </>
            )}
            {effectiveTab === 'qq' ? (
              <>
                {recentEmojis.length > 0 && (
                  <div className="text-xs text-theme-hint mb-1">全部</div>
                )}
                <div className="grid grid-cols-8 gap-1">
                  {FACE_IDS.map(faceId => (
                    <button
                      key={faceId}
                      type="button"
                      onClick={() => handleSelectFace(faceId)}
                      className="w-full aspect-square max-w-8 mx-auto flex items-center justify-center hover:bg-theme-item rounded transition-colors cursor-pointer"
                      title={`表情 ${faceId}`}
                    >
                      <img
                        src={assetUrl(`/face/${faceId}.png`)}
                        alt={`表情${faceId}`}
                        loading="lazy"
                        className={`w-6 h-6 transition-opacity ${loadedFaces.has(faceId) ? 'opacity-100' : 'opacity-0'}`}
                        onLoad={() => handleFaceLoad(faceId)}
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none'
                        }}
                      />
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                {recentEmojis.length > 0 && (
                  <div className="text-xs text-theme-hint mb-1">全部</div>
                )}
                <div className="grid grid-cols-8 gap-1">
                  {EMOJI_LIST.map(({ codePoint, char }) => (
                    <button
                      key={codePoint}
                      type="button"
                      onClick={() => handleSelectEmoji(codePoint, char)}
                      className="w-full aspect-square max-w-8 mx-auto flex items-center justify-center hover:bg-theme-item rounded transition-colors text-xl cursor-pointer"
                      title={char}
                    >
                      {char}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default EmojiPicker
