import { Context } from 'cordis'
import path from 'path'
import { promises as fsPromises } from 'node:fs'
import { Hono } from 'hono'
import { randomUUID } from 'node:crypto'

const IMAGE_FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'image/webp,image/apng,image/*,*/*;q=0.8',
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
}

export function detectImageExt(buffer: Buffer, contentType: string | null, imageUrl: string): string {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return '.png'
  }
  if (buffer.length >= 6) {
    const header6 = buffer.subarray(0, 6).toString('ascii')
    if (header6 === 'GIF87a' || header6 === 'GIF89a') return '.gif'
  }
  if (
    buffer.length >= 12
    && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp'
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return '.jpg'
  }
  if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return '.bmp'
  }

  const normalizedType = contentType?.split(';')[0]?.trim().toLowerCase() || ''
  if (MIME_TO_EXT[normalizedType]) return MIME_TO_EXT[normalizedType]

  try {
    const pathname = new URL(imageUrl).pathname.toLowerCase()
    if (pathname.endsWith('.gif')) return '.gif'
    if (pathname.endsWith('.png')) return '.png'
    if (pathname.endsWith('.webp')) return '.webp'
    if (pathname.endsWith('.bmp')) return '.bmp'
  } catch { /* ignore */ }

  return '.jpg'
}

function isQqRkeyHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === 'multimedia.nt.qq.com.cn'
    || host.endsWith('.multimedia.nt.qq.com.cn')
    || host === 'gchat.qpic.cn'
    || host.endsWith('.gchat.qpic.cn')
}

async function resolveQqImageUrlWithRkey(
  ctx: Context,
  parsedUrl: URL,
  replaceExisting: boolean,
): Promise<string | null> {
  if (!isQqRkeyHost(parsedUrl.hostname)) return null
  const appid = parsedUrl.searchParams.get('appid')
  if (!appid || !['1406', '1407'].includes(appid)) return null
  if (!replaceExisting && parsedUrl.searchParams.has('rkey')) return null

  try {
    const rkeyData = await ctx.ntFileApi.rkeyManager.getRkey()
    const rkey = appid === '1406' ? rkeyData?.private_rkey : rkeyData?.group_rkey
    if (!rkey) return null

    const nextUrl = new URL(parsedUrl.toString())
    nextUrl.searchParams.delete('rkey')
    const base = nextUrl.toString()
    if (rkey.startsWith('&') || rkey.startsWith('?')) {
      return `${base}${rkey}`
    }
    return `${base}${nextUrl.search ? '&' : '?'}rkey=${encodeURIComponent(rkey)}`
  } catch (e) {
    ctx.logger.warn('上传 URL 图片补充 rkey 失败:', e)
    return null
  }
}

export function createUploadRoutes(ctx: Context, uploadDir: string): Hono {
  const router = new Hono()

  router.post('/upload', async (c) => {
    try {
      if (c.req.header('Content-Type')?.includes('application/json')) {
        const imageUrl = (await c.req.json()).imageUrl as string
        if (imageUrl) {
          let parsedUrl: URL
          try {
            parsedUrl = new URL(imageUrl)
          } catch {
            return c.json({ success: false, message: '无效的图片链接' }, 400)
          }
          if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
            return c.json({ success: false, message: '无效的图片链接' }, 400)
          }

          let targetUrl = (await resolveQqImageUrlWithRkey(ctx, parsedUrl, false)) ?? imageUrl
          let response = await fetch(targetUrl, { headers: IMAGE_FETCH_HEADERS })

          // 拖拽旧消息图片时原 URL 里的 rkey 可能已过期，用最新 rkey 重试一次
          if (!response.ok && parsedUrl.searchParams.has('rkey')) {
            const refreshedUrl = await resolveQqImageUrlWithRkey(ctx, parsedUrl, true)
            if (refreshedUrl && refreshedUrl !== targetUrl) {
              targetUrl = refreshedUrl
              response = await fetch(targetUrl, { headers: IMAGE_FETCH_HEADERS })
            }
          }

          if (!response.ok) {
            return c.json({ success: false, message: '下载图片失败' }, 400)
          }
          const buffer = Buffer.from(await response.arrayBuffer())
          if (buffer.length === 0) {
            return c.json({ success: false, message: '下载图片失败' }, 400)
          }
          const ext = detectImageExt(buffer, response.headers.get('content-type'), targetUrl)
          const filename = `url_${Date.now()}_${randomUUID().slice(0, 8)}${ext}`
          const filePath = path.join(uploadDir, filename)
          await fsPromises.writeFile(filePath, buffer)
          return c.json({
            success: true,
            data: {
              imagePath: filePath,
              filename
            }
          })
        }
      }

      const { image } = await c.req.parseBody()
      if (!(image instanceof File)) {
        return c.json({ success: false, message: '没有上传文件' }, 400)
      }

      const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/jpg', 'image/webp']
      if (!allowedTypes.includes(image.type)) {
        throw new Error('不支持的图片格式，仅支持 JPG、PNG、GIF、WebP')
      }

      if (image.size > 10 * 1024 * 1024) {
        throw new Error('图片体积超出限制')
      }

      const ext = path.extname(image.name) || MIME_TO_EXT[image.type] || '.jpg'
      const fileName = `${randomUUID()}${ext}`
      const filePath = path.join(uploadDir, fileName)
      await fsPromises.writeFile(filePath, await image.bytes())

      return c.json({
        success: true,
        data: {
          imagePath: filePath,
          filename: fileName
        }
      })
    } catch (e) {
      ctx.logger.error('上传图片失败:', e)
      return c.json({ success: false, message: '上传图片失败', error: (e as Error).message }, 500)
    }
  })

  router.post('/upload-file', async (c) => {
    try {
      const { file } = await c.req.parseBody()
      if (!(file instanceof File)) {
        return c.json({ success: false, message: '没有上传文件' }, 400)
      }

      const ext = path.extname(file.name)
      const fileName = `${randomUUID()}${ext}`
      const filePath = path.join(uploadDir, fileName)
      await fsPromises.writeFile(filePath, await file.bytes())

      return c.json({
        success: true,
        data: {
          filePath: filePath,
          fileName: file.name,
          fileSize: file.size
        }
      })
    } catch (e) {
      ctx.logger.error('上传文件失败:', e)
      return c.json({ success: false, message: '上传文件失败', error: (e as Error).message }, 500)
    }
  })

  return router
}
