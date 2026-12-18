import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProxyRoutes } from '../../src/proxy'
import { createMockContext } from '../helpers/mockContext'

describe('proxy rkey & image-proxy routes', () => {
  let ctx: ReturnType<typeof createMockContext>
  let originalFetch: typeof globalThis.fetch

  beforeEach(() => {
    ctx = createMockContext()
    originalFetch = globalThis.fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('GET /rkey forwards refresh=1 to rkeyManager.getRkey(true)', async () => {
    ctx.ntFileApi.rkeyManager.getRkey.mockResolvedValue({
      private_rkey: '&rkey=PRIV_1',
      group_rkey: '&rkey=GRP_1',
    })
    const app = createProxyRoutes(ctx)

    const res1 = await app.request('/rkey')
    expect(res1.status).toBe(200)
    expect(ctx.ntFileApi.rkeyManager.getRkey).toHaveBeenCalledWith(false)

    const res2 = await app.request('/rkey?refresh=1')
    expect(res2.status).toBe(200)
    expect(ctx.ntFileApi.rkeyManager.getRkey).toHaveBeenCalledWith(true)
  })

  it('GET /image-proxy replaces stale embedded rkey before fetch and force-refreshes once on 403', async () => {
    ctx.ntFileApi.rkeyManager.getRkey
      .mockResolvedValueOnce({ private_rkey: '&rkey=CACHED_PRIV', group_rkey: '&rkey=CACHED_GRP' })
      .mockResolvedValueOnce({ private_rkey: '&rkey=FRESH_PRIV', group_rkey: '&rkey=FRESH_GRP' })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }))
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch

    const app = createProxyRoutes(ctx)
    const oldUrl = 'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc%2B1&rkey=EXPIRED'
    const res = await app.request(`/image-proxy?url=${encodeURIComponent(oldUrl)}`)

    expect(res.status).toBe(200)
    expect(ctx.ntFileApi.rkeyManager.getRkey).toHaveBeenNthCalledWith(1)
    expect(ctx.ntFileApi.rkeyManager.getRkey).toHaveBeenNthCalledWith(2, true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // fileid 中的 %2B 未被二次 decodeURIComponent 破坏
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc%2B1&rkey=CACHED_GRP',
    )
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc%2B1&rkey=FRESH_GRP',
    )
  })

  it('GET /image-proxy handles double-encoded url parameter and allows p.qpic.cn', async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([9, 8, 7]), {
      status: 200,
      headers: { 'content-type': 'image/gif' },
    }))
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch

    const app = createProxyRoutes(ctx)
    const raw = 'https://p.qpic.cn/qq_expression/123/abc/0'
    const doubleEncoded = encodeURIComponent(encodeURIComponent(raw))
    const res = await app.request(`/image-proxy?url=${doubleEncoded}`)

    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledWith(raw, expect.any(Object))
  })
})
