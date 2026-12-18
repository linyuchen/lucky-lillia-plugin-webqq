import { webui } from '../context'
import { upgradeQqImageHttps } from './imageUrl'

const MAX_FALLBACK_BLOBS = 40
const fallbackBlobCache = new Map<string, Blob>()
const inFlightProxy = new Map<string, Promise<Blob>>()

/** 去掉 rkey 参数用于兜底缓存去重（同一张图刷新 rkey 后仍命中缓存） */
export function canonicalImageCacheKey(url: string): string {
  const normalized = upgradeQqImageHttps(url)
  return normalized
    .replace(/([?&])rkey=[^&#]*/g, '$1')
    .replace(/\?&/, '?')
    .replace(/&&+/g, '&')
    .replace(/[?&](?=#|$)/, '')
}

export function isProxyFallbackEligible(url: string | undefined): boolean {
  if (!url) return false
  return url.startsWith('http://') || url.startsWith('https://')
}

export function getCachedProxyBlob(url: string): Blob | undefined {
  const key = canonicalImageCacheKey(url)
  const hit = fallbackBlobCache.get(key)
  if (hit) {
    fallbackBlobCache.delete(key)
    fallbackBlobCache.set(key, hit)
  }
  return hit
}

export function clearProxyBlobCache(): void {
  fallbackBlobCache.clear()
  inFlightProxy.clear()
}

/**
 * 通过 LLBot 后端 `/api/webqq/image-proxy` 拉取图片 Blob（作为直连 CDN 失败后的兜底）。
 * 同一张图并发调用复用同一个请求，结果按 LRU 缓存最近 40 张，方便虚拟滚动复现与大图预览秒开。
 */
export async function fetchImageViaProxyBlob(
  url: string,
  fetcher: (path: string, init?: RequestInit) => Promise<Response> = (path, init) => webui().fetch(path, init),
  signal?: AbortSignal,
): Promise<Blob> {
  if (!isProxyFallbackEligible(url)) {
    throw new Error('不支持代理的图片地址')
  }
  const key = canonicalImageCacheKey(url)
  const cached = getCachedProxyBlob(url)
  if (cached) return cached

  let task = inFlightProxy.get(key)
  if (!task) {
    const proxyPath = `/api/webqq/image-proxy?url=${encodeURIComponent(upgradeQqImageHttps(url))}`
    task = (async () => {
      const resp = await fetcher(proxyPath)
      if (!resp.ok) {
        throw new Error(`图片代理失败: HTTP ${resp.status}`)
      }
      const blob = await resp.blob()
      if (blob.size === 0 || blob.type.includes('json')) {
        throw new Error('图片代理返回了无效数据')
      }
      if (fallbackBlobCache.size >= MAX_FALLBACK_BLOBS) {
        const oldest = fallbackBlobCache.keys().next().value
        if (oldest !== undefined) fallbackBlobCache.delete(oldest)
      }
      fallbackBlobCache.set(key, blob)
      return blob
    })().finally(() => {
      if (inFlightProxy.get(key) === task) inFlightProxy.delete(key)
    })
    inFlightProxy.set(key, task)
  }

  if (!signal) return task
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  return await new Promise<Blob>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'))
    signal.addEventListener('abort', onAbort, { once: true })
    task!.then(
      (blob) => { signal.removeEventListener('abort', onAbort); resolve(blob) },
      (err) => { signal.removeEventListener('abort', onAbort); reject(err) },
    )
  })
}
