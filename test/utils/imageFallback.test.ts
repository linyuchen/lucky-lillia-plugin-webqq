import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  canonicalImageCacheKey,
  clearProxyBlobCache,
  fetchImageViaProxyBlob,
  getCachedProxyBlob,
  isProxyFallbackEligible,
} from '../../src/client/utils/imageFallback'

describe('imageFallback proxy helper', () => {
  beforeEach(() => {
    clearProxyBlobCache()
  })

  it('normalizes cache keys by upgrading http->https and stripping rkey', () => {
    const k1 = canonicalImageCacheKey('http://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc&spec=0&rkey=OLD')
    const k2 = canonicalImageCacheKey('https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc&spec=0&rkey=NEW')
    const k3 = canonicalImageCacheKey('https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc&spec=0')
    expect(k1).toBe(k2)
    expect(k2).toBe(k3)
    expect(isProxyFallbackEligible('https://multimedia.nt.qq.com.cn/download?appid=1407')).toBe(true)
    expect(isProxyFallbackEligible('blob:http://127.0.0.1:3080/1')).toBe(false)
  })

  it('fetches via /api/webqq/image-proxy, deduplicates concurrent calls, and caches blob across rkey changes', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    const fetcher = vi.fn(async () => new Response(bytes, {
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
    }))

    const u1 = 'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=xyz&rkey=R1'
    const u2 = 'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=xyz&rkey=R2'

    const [b1, b2] = await Promise.all([
      fetchImageViaProxyBlob(u1, fetcher),
      fetchImageViaProxyBlob(u2, fetcher),
    ])

    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(`/api/webqq/image-proxy?url=${encodeURIComponent(u1)}`)
    expect(b1.size).toBe(4)
    expect(b2).toBe(b1)
    expect(getCachedProxyBlob(u2)).toBe(b1)

    // Subsequent call hits cache without another fetch
    const b3 = await fetchImageViaProxyBlob(u2, fetcher)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(b3).toBe(b1)
  })

  it('rejects HTTP errors and JSON payloads without poisoning cache', async () => {
    const failFetcher = vi.fn(async () => new Response(JSON.stringify({ success: false }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    }))
    const url = 'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=missing'
    await expect(fetchImageViaProxyBlob(url, failFetcher)).rejects.toThrow(/404/)
    expect(getCachedProxyBlob(url)).toBeUndefined()

    const json200Fetcher = vi.fn(async () => new Response(JSON.stringify({ success: false }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
    await expect(fetchImageViaProxyBlob(url, json200Fetcher)).rejects.toThrow(/无效数据/)
    expect(getCachedProxyBlob(url)).toBeUndefined()
  })
})
