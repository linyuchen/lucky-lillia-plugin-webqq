import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import { Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { deleteFavEmoji as apiDeleteFavEmoji } from '../../../utils/webqqApi'
import {
  type FavEmoji,
  isSameFavEmoji,
  getCachedFavEmojis,
  setCachedFavEmojis,
  getRecentFavEmojis,
  addRecentFavEmoji,
  removeRecentFavEmoji,
  syncRecentFavEmojis,
  loadFavEmojiList,
} from '../../../utils/favEmojiStore'
import { showToast, Portal } from '../../common'
import { useLongPress } from '../../../utils/longPress'

const FavEmojiContextMenu: React.FC<{
  x: number
  y: number
  onClose: () => void
  onDelete: () => void
}> = ({ x, y, onClose, onDelete }) => {
  const menuRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: x, top: y })

  useEffect(() => {
    if (!menuRef.current) return
    const menuRect = menuRef.current.getBoundingClientRect()
    const padding = 10
    let left = x
    let top = y
    if (x + menuRect.width > window.innerWidth - padding) left = x - menuRect.width
    if (left < padding) left = padding
    if (y + menuRect.height > window.innerHeight - padding) top = y - menuRect.height
    if (top < padding) top = padding
    setPosition({ left, top })
  }, [x, y])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [onClose])

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[60]"
        onClick={onClose}
        onContextMenu={(e) => { e.preventDefault(); onClose() }}
      />
      <div
        ref={menuRef}
        className="fixed z-[60] bg-popup r-control glass-pop origin-top-left py-1 min-w-[100px]"
        style={{ left: position.left, top: position.top }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <button
          type="button"
          onClick={onDelete}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-500 hover:bg-theme-item-hover transition-colors cursor-pointer"
        >
          <Trash2 size={14} /> 删除
        </button>
      </div>
    </Portal>
  )
}

const FavEmojiTile: React.FC<{
  emoji: FavEmoji
  onSelect: (emoji: FavEmoji) => void
  onOpenMenu: (x: number, y: number, emoji: FavEmoji) => void
}> = ({ emoji, onSelect, onOpenMenu }) => {
  const longPress = useLongPress({
    onLongPress: (point) => onOpenMenu(point.clientX, point.clientY, emoji),
  })
  return (
    <button
      type="button"
      onClick={() => {
        if (longPress.wasRecentlyTriggered()) return
        onSelect(emoji)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (longPress.wasRecentlyTriggered()) return
        onOpenMenu(e.clientX, e.clientY, emoji)
      }}
      {...longPress.handlers}
      className="webqq-longpress aspect-square w-full p-1 rounded-lg hover:bg-theme-item transition-colors flex items-center justify-center overflow-hidden cursor-pointer"
      title={emoji.desc || '右键或长按可删除'}
    >
      <img
        src={emoji.url}
        alt={emoji.desc}
        className="w-full h-full object-contain"
        loading="lazy"
      />
    </button>
  )
}

interface FavEmojiPanelProps {
  onSelect: (emoji: FavEmoji) => void
  onContextMenuOpenChange?: (open: boolean) => void
  onReady?: () => void
}

export const FavEmojiPanel: React.FC<FavEmojiPanelProps> = ({ onSelect, onContextMenuOpenChange, onReady }) => {
  const initialCached = getCachedFavEmojis()
  const [emojis, setEmojis] = useState<FavEmoji[]>(initialCached || [])
  const [loading, setLoading] = useState(!initialCached)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recentEmojis, setRecentEmojis] = useState<FavEmoji[]>(() =>
    initialCached ? syncRecentFavEmojis(initialCached) : getRecentFavEmojis()
  )
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; emoji: FavEmoji } | null>(null)

  const mountedRef = useRef(true)
  const requestIdRef = useRef(0)
  const readyNotifiedRef = useRef(false)

  useLayoutEffect(() => {
    if (!loading && !error && emojis.length > 0 && !readyNotifiedRef.current) {
      readyNotifiedRef.current = true
      onReady?.()
    }
  }, [loading, error, emojis.length, onReady])

  const updateContextMenu = useCallback((next: { x: number; y: number; emoji: FavEmoji } | null) => {
    setContextMenu(next)
    onContextMenuOpenChange?.(next !== null)
  }, [onContextMenuOpenChange])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      onContextMenuOpenChange?.(false)
    }
  }, [onContextMenuOpenChange])

  const fetchList = useCallback(async (force = false) => {
    const requestId = ++requestIdRef.current
    const hasExisting = getCachedFavEmojis() !== null
    if (force && hasExisting) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }
    setError(null)

    try {
      const { list, stale } = await loadFavEmojiList(force)
      if (!mountedRef.current || stale || requestId !== requestIdRef.current) return
      setEmojis(list)
      setRecentEmojis(syncRecentFavEmojis(list))
    } catch {
      if (!mountedRef.current || requestId !== requestIdRef.current) return
      if (force && hasExisting) {
        showToast('刷新收藏表情失败', 'error')
      } else {
        setError('加载失败')
      }
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    const cached = getCachedFavEmojis()
    if (cached) {
      setEmojis(cached)
      setRecentEmojis(syncRecentFavEmojis(cached))
      setLoading(false)
      return
    }
    void fetchList(false)
  }, [fetchList])

  const handleSelect = (emoji: FavEmoji) => {
    setRecentEmojis(addRecentFavEmoji(emoji))
    onSelect(emoji)
  }

  const handleOpenMenu = useCallback((x: number, y: number, emoji: FavEmoji) => {
    updateContextMenu({ x, y, emoji })
  }, [updateContextMenu])

  const handleDelete = async () => {
    if (!contextMenu) return
    const { emoji } = contextMenu
    updateContextMenu(null)

    try {
      const result = await apiDeleteFavEmoji(emoji.resId)
      if (result.result === 0) {
        showToast('已删除', 'success')
        const baseList = getCachedFavEmojis() || emojis
        const nextEmojis = baseList.filter(e => !isSameFavEmoji(e, emoji))
        setCachedFavEmojis(nextEmojis)
        const nextRecent = removeRecentFavEmoji(emoji)
        if (mountedRef.current) {
          setEmojis(nextEmojis)
          setRecentEmojis(nextRecent)
        }
      } else {
        showToast(result.errMsg || '删除失败', 'error')
      }
    } catch (e) {
      showToast((e as Error).message || '删除失败', 'error')
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 size={24} className="animate-spin text-pink-500" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-2 text-theme-hint text-sm">
        <span>{error}</span>
        <button
          type="button"
          onClick={() => void fetchList(true)}
          className="px-3 py-1 text-xs rounded-md bg-theme-item hover:bg-theme-item-hover text-theme transition-colors cursor-pointer"
        >
          重试
        </button>
      </div>
    )
  }

  if (emojis.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-1.5 text-theme-hint text-sm">
        <span>暂无收藏表情</span>
        <span className="text-xs opacity-75">右键聊天图片可添加到收藏</span>
        <button
          type="button"
          onClick={() => void fetchList(true)}
          disabled={refreshing}
          className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md bg-theme-item hover:bg-theme-item-hover text-theme-secondary transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
          刷新
        </button>
      </div>
    )
  }

  return (
    <>
      {recentEmojis.length > 0 && (
        <>
          <div className="text-xs text-theme-hint mb-1">最近使用</div>
          <div className="grid grid-cols-4 gap-1.5 mb-2 pb-2 border-b border-theme-divider">
            {recentEmojis.map((emoji) => (
              <FavEmojiTile
                key={`recent-${emoji.resId || emoji.emoId || emoji.url}`}
                emoji={emoji}
                onSelect={handleSelect}
                onOpenMenu={handleOpenMenu}
              />
            ))}
          </div>
        </>
      )}
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-theme-hint">全部 ({emojis.length})</span>
        <button
          type="button"
          onClick={() => void fetchList(true)}
          disabled={refreshing}
          className="p-1 rounded text-theme-hint hover:text-theme hover:bg-theme-item transition-colors cursor-pointer disabled:opacity-50"
          title="刷新收藏表情"
        >
          <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {emojis.map((emoji) => (
          <FavEmojiTile
            key={emoji.resId || emoji.emoId || emoji.url}
            emoji={emoji}
            onSelect={handleSelect}
            onOpenMenu={handleOpenMenu}
          />
        ))}
      </div>

      {contextMenu && (
        <FavEmojiContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => updateContextMenu(null)}
          onDelete={handleDelete}
        />
      )}
    </>
  )
}

export default FavEmojiPanel
