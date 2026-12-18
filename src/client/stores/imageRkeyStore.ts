import { create } from 'zustand'
import { getImageRkey } from '../utils/webqqApi'

// 图片 CDN 的 rkey 全局只有两个 (私聊 1406 / 群 1407), 会过期: 按 TTL 主动刷, 图片 onError 时兜底强刷
interface ImageRkeyState {
  privateRkey: string
  groupRkey: string
  fetchedAt: number
  lastForceRefreshAt: number
  loading: boolean
  attempted: boolean
  // 没有或过期才拉, 高频调用也没事
  ensureRkey: () => void
  // force=true 时通知后端强制刷新 rkey，并按独立窗口节流避免坏图狂刷
  refresh: (force?: boolean) => Promise<void>
}

// rkey 实际有效期更长，这里到点主动刷新一次即可
const RKEY_TTL_MS = 10 * 60 * 1000
// 免得坏图狂刷后端强刷接口
const REFRESH_THROTTLE_MS = 30 * 1000

let queuedForceRefresh = false

export const useImageRkeyStore = create<ImageRkeyState>((set, get) => ({
  privateRkey: '',
  groupRkey: '',
  fetchedAt: 0,
  lastForceRefreshAt: 0,
  loading: false,
  attempted: false,
  ensureRkey: () => {
    const { fetchedAt, loading } = get()
    if (loading) return
    if (fetchedAt && Date.now() - fetchedAt < RKEY_TTL_MS) return
    void get().refresh(false)
  },
  refresh: async (force = false) => {
    const { loading, lastForceRefreshAt, privateRkey: prevPrivate, groupRkey: prevGroup } = get()
    if (loading) {
      if (force) queuedForceRefresh = true
      return
    }
    const now = Date.now()
    if (force && lastForceRefreshAt && now - lastForceRefreshAt < REFRESH_THROTTLE_MS) return
    if (force) queuedForceRefresh = false
    set(force ? { loading: true, lastForceRefreshAt: now } : { loading: true })
    let changed = false
    try {
      const rkey = await getImageRkey(force)
      const privateRkey = rkey.private_rkey || ''
      const groupRkey = rkey.group_rkey || ''
      const hasAny = !!(privateRkey || groupRkey)
      changed = (!!privateRkey && privateRkey !== prevPrivate) || (!!groupRkey && groupRkey !== prevGroup)
      set((state) => ({
        privateRkey: privateRkey || state.privateRkey,
        groupRkey: groupRkey || state.groupRkey,
        // 空响应不写入 fetchedAt，避免 10 分钟内把空 rkey 当成有效缓存
        fetchedAt: hasAny ? Date.now() : 0,
        loading: false,
        attempted: true,
      }))
    } catch {
      set({ loading: false, attempted: true })
    } finally {
      if (!force && queuedForceRefresh) {
        queuedForceRefresh = false
        if (!changed) void get().refresh(true)
      }
    }
  },
}))
