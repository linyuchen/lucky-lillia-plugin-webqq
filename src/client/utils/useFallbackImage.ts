import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useImageRkeyStore } from '../stores/imageRkeyStore'
import { getImageRkeyAppId, getProxyImageUrl } from './imageUrl'
import { fetchImageViaProxyBlob, getCachedProxyBlob, isProxyFallbackEligible } from './imageFallback'

// 直连耗时超过此阈值才失败通常意味着网络/代理超时而非 400/403，直接走后端代理兜底避免二次超时
const DIRECT_TIMEOUT_HINT_MS = 3000

export interface FallbackImageState {
  imgRef: React.RefObject<HTMLImageElement | null>
  /** 外部直连 URL（用于预览传参、拖拽和下载） */
  directUrl: string
  /** 当前真正渲染给 <img> 的 src（优先直连，失败后切为代理 blob URL） */
  displaySrc: string
  loaded: boolean
  error: boolean
  loading: boolean
  onLoad: () => void
  onError: () => void
}

/**
 * 图片直连 + 自动刷新 rkey + `/api/webqq/image-proxy` blob 兜底 Hook。
 * - 正常网络下优先直连 QQ CDN（零后端流量），并在 rkey 就绪后再挂载 <img>。
 * - 已缓存图片通过 prevSrcRef + img.complete 保护，不会在挂载阶段被误重置为 opacity-0。
 * - 直连失败时先尝试强刷 rkey（快速 400/403 场景），仍失败或网络超时则自动走后端 loopback 代理拉取 blob。
 */
export function useFallbackImage(baseUrl: string): FallbackImageState {
  const privateRkey = useImageRkeyStore((s) => s.privateRkey)
  const groupRkey = useImageRkeyStore((s) => s.groupRkey)
  const rkeyLoading = useImageRkeyStore((s) => s.loading)
  const rkeyAttempted = useImageRkeyStore((s) => s.attempted)

  const rkeyAppId = getImageRkeyAppId(baseUrl)
  const directUrl = getProxyImageUrl(baseUrl, { privateRkey, groupRkey })
  const hasStoreRkey = rkeyAppId === '1406' ? !!privateRkey : rkeyAppId === '1407' ? !!groupRkey : true
  const waitingForRkey = !!rkeyAppId && !hasStoreRkey && (!rkeyAttempted || rkeyLoading)

  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState(false)
  const [fallbackBlobUrl, setFallbackBlobUrl] = useState<string | null>(null)
  const [fallbackLoading, setFallbackLoading] = useState(false)

  const imgRef = useRef<HTMLImageElement | null>(null)
  const mountedRef = useRef(true)
  const baseUrlRef = useRef(baseUrl)
  baseUrlRef.current = baseUrl
  const prevBaseUrlRef = useRef<string | null>(null)
  const rkeyRetriedRef = useRef(false)
  const proxyTriedRef = useRef(false)
  const directStartedAtRef = useRef(0)
  const ownedBlobUrlRef = useRef<string | null>(null)
  const fallbackAbortRef = useRef<AbortController | null>(null)

  const revokeOwnedBlobUrl = useCallback(() => {
    if (ownedBlobUrlRef.current) {
      URL.revokeObjectURL(ownedBlobUrlRef.current)
      ownedBlobUrlRef.current = null
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      prevBaseUrlRef.current = null
      fallbackAbortRef.current?.abort()
      fallbackAbortRef.current = null
      revokeOwnedBlobUrl()
    }
  }, [revokeOwnedBlobUrl])

  useEffect(() => {
    if (baseUrl) useImageRkeyStore.getState().ensureRkey()
  }, [baseUrl])

  // 仅在切换图片时重置重试状态；若该图此前已通过代理兜底成功并仍在内存缓存中，挂载前即直接复用避免再次等待超时
  useLayoutEffect(() => {
    const isInitial = prevBaseUrlRef.current === null
    const baseChanged = !isInitial && prevBaseUrlRef.current !== baseUrl
    prevBaseUrlRef.current = baseUrl
    if (!isInitial && !baseChanged) return

    if (baseChanged) {
      fallbackAbortRef.current?.abort()
      fallbackAbortRef.current = null
      revokeOwnedBlobUrl()
      rkeyRetriedRef.current = false
      proxyTriedRef.current = false
      directStartedAtRef.current = 0
      setError(false)
      setLoaded(false)
      setFallbackLoading(false)
    }

    if (baseUrl && isProxyFallbackEligible(baseUrl)) {
      const cachedBlob = getCachedProxyBlob(baseUrl)
      if (cachedBlob) {
        const objUrl = URL.createObjectURL(cachedBlob)
        ownedBlobUrlRef.current = objUrl
        proxyTriedRef.current = true
        setFallbackBlobUrl(objUrl)
        return
      }
    }
    if (baseChanged) setFallbackBlobUrl(null)
  }, [baseUrl, revokeOwnedBlobUrl])

  const displaySrc = fallbackBlobUrl || (!waitingForRkey ? directUrl : '')
  const prevDisplaySrcRef = useRef<string>(displaySrc)

  // 用 useLayoutEffect 检查 img.complete，仅在 displaySrc 真正切换时重置 loaded，避免缓存命中被误重置为 opacity-0
  useLayoutEffect(() => {
    const srcChanged = prevDisplaySrcRef.current !== displaySrc
    prevDisplaySrcRef.current = displaySrc

    if (displaySrc && !fallbackBlobUrl && (srcChanged || directStartedAtRef.current === 0)) {
      directStartedAtRef.current = Date.now()
    }

    const el = imgRef.current
    if (displaySrc && el && el.complete && el.naturalWidth > 0) {
      setLoaded(true)
      setError(false)
      return
    }

    if (srcChanged) {
      setLoaded(false)
      setError(false)
    }
  }, [displaySrc, fallbackBlobUrl])

  const startProxyFallback = useCallback(async (targetUrl: string) => {
    if (proxyTriedRef.current || !isProxyFallbackEligible(targetUrl)) {
      if (mountedRef.current) {
        setFallbackLoading(false)
        setError(true)
      }
      return
    }
    proxyTriedRef.current = true
    setError(false)
    setFallbackLoading(true)

    fallbackAbortRef.current?.abort()
    const controller = new AbortController()
    fallbackAbortRef.current = controller
    const capturedBase = baseUrlRef.current

    try {
      const blob = await fetchImageViaProxyBlob(targetUrl, undefined, controller.signal)
      if (controller.signal.aborted || !mountedRef.current || baseUrlRef.current !== capturedBase) return
      revokeOwnedBlobUrl()
      const objUrl = URL.createObjectURL(blob)
      ownedBlobUrlRef.current = objUrl
      setFallbackBlobUrl(objUrl)
      setFallbackLoading(false)
      setError(false)
    } catch {
      if (controller.signal.aborted || !mountedRef.current || baseUrlRef.current !== capturedBase) return
      setFallbackLoading(false)
      setError(true)
    }
  }, [revokeOwnedBlobUrl])

  const onLoad = useCallback(() => {
    setLoaded(true)
    setError(false)
    setFallbackLoading(false)
  }, [])

  const onError = useCallback(() => {
    // 代理 blob 本身解码失败，不再循环重试
    if (fallbackBlobUrl) {
      setLoaded(false)
      setFallbackLoading(false)
      setError(true)
      return
    }

    const currentDirect = directUrl
    const elapsed = directStartedAtRef.current ? Date.now() - directStartedAtRef.current : 0

    if (rkeyAppId && !rkeyRetriedRef.current) {
      rkeyRetriedRef.current = true
      // 直连长时间超时（例如失效代理）：直接切到后端 loopback 代理（后端会自带新 rkey 及 400/403 强刷重试）
      if (elapsed >= DIRECT_TIMEOUT_HINT_MS) {
        void startProxyFallback(currentDirect)
        return
      }
      // 快速失败（典型 400/403 过期 rkey）：先强刷 rkey；若 URL 变了再试一次直连，否则立刻走代理兜底
      setError(false)
      setFallbackLoading(true)
      const capturedBase = baseUrlRef.current
      void useImageRkeyStore.getState().refresh(true).then(() => {
        if (!mountedRef.current || baseUrlRef.current !== capturedBase) return
        const nextDirect = getProxyImageUrl(capturedBase, useImageRkeyStore.getState())
        if (nextDirect && nextDirect !== currentDirect) {
          setFallbackLoading(false)
        } else {
          void startProxyFallback(nextDirect || currentDirect)
        }
      })
      return
    }

    void startProxyFallback(currentDirect)
  }, [directUrl, fallbackBlobUrl, rkeyAppId, startProxyFallback])

  const hasError = !waitingForRkey && !fallbackLoading && (error || !displaySrc)
  const loading = waitingForRkey || fallbackLoading || (!loaded && !hasError)

  return {
    imgRef,
    directUrl,
    displaySrc,
    loaded,
    error: hasError,
    loading,
    onLoad,
    onError,
  }
}
