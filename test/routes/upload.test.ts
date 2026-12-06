import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createUploadRoutes, detectImageExt } from '../../src/upload'
import { createMockContext } from '../helpers/mockContext'
import { createTestApp } from '../helpers/testApp'

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
const GIF_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00', 'binary')
const WEBP_BYTES = Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'binary')
const JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])

describe('upload routes', () => {
  let uploadDir: string
  let originalFetch: typeof globalThis.fetch

  beforeEach(async () => {
    uploadDir = await mkdtemp(path.join(tmpdir(), 'webqq-upload-test-'))
    originalFetch = globalThis.fetch
  })

  afterEach(async () => {
    globalThis.fetch = originalFetch
    await rm(uploadDir, { recursive: true, force: true })
  })

  it('detectImageExt 按文件头魔数识别无扩展名 URL 的真实格式', () => {
    const noExtUrl = 'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc&spec=0'
    expect(detectImageExt(PNG_BYTES, null, noExtUrl)).toBe('.png')
    expect(detectImageExt(GIF_BYTES, null, noExtUrl)).toBe('.gif')
    expect(detectImageExt(WEBP_BYTES, null, noExtUrl)).toBe('.webp')
    expect(detectImageExt(JPG_BYTES, null, noExtUrl)).toBe('.jpg')
  })

  it('按 URL 上传 QQ 图片时自动补充缺失的 rkey 并按魔数保存扩展名', async () => {
    const ctx = createMockContext()
    ctx.ntFileApi.rkeyManager.getRkey.mockResolvedValue({
      private_rkey: '&rkey=PRIV_RKEY',
      group_rkey: '&rkey=GROUP_RKEY',
    })
    const fetchMock = vi.fn(async () => new Response(GIF_BYTES, { status: 200 }))
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch

    const app = createTestApp(createUploadRoutes(ctx, uploadDir))
    const res = await app.request('/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageUrl: 'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc&spec=0',
      }),
    })

    expect(res.status).toBe(200)
    const body = await res.json() as { success: boolean; data: { imagePath: string; filename: string } }
    expect(body.success).toBe(true)
    expect(body.data.filename.endsWith('.gif')).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc&spec=0&rkey=GROUP_RKEY',
      expect.objectContaining({ headers: expect.objectContaining({ 'User-Agent': expect.any(String) }) }),
    )
    expect(await readFile(body.data.imagePath)).toEqual(GIF_BYTES)
  })

  it('拖拽旧消息图片携带过期 rkey 返回 403 时，自动刷新 rkey 重试并成功保存', async () => {
    const ctx = createMockContext()
    ctx.ntFileApi.rkeyManager.getRkey.mockResolvedValue({
      private_rkey: '&rkey=NEW_PRIV',
      group_rkey: '&rkey=NEW_GROUP',
    })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))
      .mockResolvedValueOnce(new Response(PNG_BYTES, { status: 200 }))
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch

    const app = createTestApp(createUploadRoutes(ctx, uploadDir))
    const res = await app.request('/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageUrl: 'https://multimedia.nt.qq.com.cn/download?appid=1406&fileid=abc&rkey=EXPIRED',
      }),
    })

    expect(res.status).toBe(200)
    const body = await res.json() as { success: boolean; data: { filename: string } }
    expect(body.success).toBe(true)
    expect(body.data.filename.endsWith('.png')).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://multimedia.nt.qq.com.cn/download?appid=1406&fileid=abc&rkey=NEW_PRIV',
    )
  })

  it('拒绝非 http/https 的图片 URL', async () => {
    const ctx = createMockContext()
    const app = createTestApp(createUploadRoutes(ctx, uploadDir))
    const res = await app.request('/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageUrl: 'file:///etc/passwd' }),
    })
    expect(res.status).toBe(400)
  })
})
