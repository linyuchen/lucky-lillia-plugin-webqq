import { Context } from 'cordis'
import path from 'path'
import os from 'node:os'
import { existsSync } from 'node:fs'
import { access, readFile, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { decodeSilk, getFFmpegAddon, isFFmpegUnavailableError, isSilk, isWav } from './media'
import { Hono } from 'hono'

export function createProxyRoutes(ctx: Context): Hono {
  const router = new Hono()

  // 视频封面等本地文件
  router.get('/file-proxy', async (c) => {
    try {
      const filePath = c.req.query('path')
      if (!filePath) {
        return c.json({ success: false, message: '缺少文件路径参数' }, 400)
      }

      const normalizedPath = path.normalize(filePath)
      if (!existsSync(normalizedPath)) {
        return c.json({ success: false, message: '文件不存在' }, 404)
      }

      const ext = path.extname(normalizedPath).toLowerCase()
      const mimeTypes: Record<string, string> = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.mp4': 'video/mp4',
        '.webm': 'video/webm',
      }
      const contentType = mimeTypes[ext] || 'application/octet-stream'

      c.header('Content-Type', contentType)
      c.header('Cache-Control', 'public, max-age=86400')
      return c.body(await readFile(normalizedPath))
    } catch (e) {
      ctx.logger.error('文件代理失败:', e)
      return c.json({ success: false, message: '文件代理失败', error: (e as Error).message }, 500)
    }
  })

  // 解决跨域和 Referer 问题
  router.get('/image-proxy', async (c) => {
    try {
      const urlParam = c.req.query('url')
      if (!urlParam) {
        return c.json({ success: false, message: '缺少图片URL参数' }, 400)
      }

      // c.req.query('url') 已经解码一次，仅在前端二次编码（以 http%3A / https%3A 开头）时再解一次，避免破坏 fileid 中的 %2B 等转义
      let url = /^https?%3A/i.test(urlParam) ? decodeURIComponent(urlParam) : urlParam
      // ctx.logger.info('图片代理请求:', url)

      let parsedUrl: URL
      try {
        parsedUrl = new URL(url)
      } catch (e) {
        return c.json({ success: false, message: '无效的URL' }, 400)
      }

      const allowedHosts = ['gchat.qpic.cn', 'multimedia.nt.qq.com.cn', 'c2cpicdw.qpic.cn', 'p.qlogo.cn', 'q1.qlogo.cn', 'p.qpic.cn']
      const hostname = parsedUrl.hostname.toLowerCase()
      const isAllowed = allowedHosts.some(host =>
        hostname === host || hostname.endsWith('.' + host)
      )
      if (!isAllowed) {
        return c.json({ success: false, message: '不允许代理此域名的图片' }, 403)
      }

      const isNtRkeyHost = hostname === 'multimedia.nt.qq.com.cn'
        || hostname.endsWith('.multimedia.nt.qq.com.cn')
        || hostname === 'gchat.qpic.cn'
        || hostname.endsWith('.gchat.qpic.cn')

      const applyRkey = (rawUrl: string, rawRkey: string): string => {
        const value = rawRkey.trim().replace(/^[?&]+/, '').replace(/^rkey=/, '')
        if (!value) return rawUrl
        if (/[?&]rkey=/.test(rawUrl)) {
          return rawUrl.replace(/([?&])rkey=[^&#]*/, `$1rkey=${value}`)
        }
        return `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}rkey=${value}`
      }

      const appid = parsedUrl.searchParams.get('appid')
      const needsNtRkey = isNtRkeyHost && !!appid && ['1406', '1407'].includes(appid)

      if (needsNtRkey) {
        try {
          const rkeyData = await ctx.ntFileApi.rkeyManager.getRkey()
          const rkey = appid === '1406' ? rkeyData.private_rkey : rkeyData.group_rkey
          if (rkey) url = applyRkey(url, rkey)
        } catch (e) {
          ctx.logger.warn('添加 rkey 失败:', e)
        }
      }

      const fetchHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'image/webp,image/apng,image/*,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      }

      let response = await fetch(url, { headers: fetchHeaders })

      // 历史消息 URL 可能携带过期 rkey，400/403 时强刷 rkey 重试一次
      if (!response.ok && needsNtRkey && (response.status === 400 || response.status === 403)) {
        try {
          const rkeyData = await ctx.ntFileApi.rkeyManager.getRkey(true)
          const rkey = appid === '1406' ? rkeyData.private_rkey : rkeyData.group_rkey
          const refreshedUrl = rkey ? applyRkey(url, rkey) : url
          if (refreshedUrl !== url) {
            url = refreshedUrl
            response = await fetch(url, { headers: fetchHeaders })
          }
        } catch (e) {
          ctx.logger.warn('刷新 rkey 重试图片代理失败:', e)
        }
      }

      if (!response.ok) {
        ctx.logger.warn('图片代理请求失败:', response.status, response.statusText)
        return c.json({ success: false, message: `获取图片失败: ${response.statusText}` }, response.status as 400)
      }

      const contentType = response.headers.get('content-type') || 'image/png'
      c.header('Content-Type', contentType)
      c.header('Cache-Control', 'public, max-age=86400')
      c.header('Access-Control-Allow-Origin', '*')

      const buffer = await response.arrayBuffer()
      return c.body(buffer)
    } catch (e) {
      ctx.logger.error('图片代理失败:', e)
      return c.json({ success: false, message: '图片代理失败', error: (e as Error).message }, 500)
    }
  })

  // 前端直连图片 CDN 时自己拼 rkey (配合 referrerPolicy="no-referrer"); rkey 会过期, 前端按 TTL / onError(?refresh=1) 重拉
  router.get('/rkey', async (c) => {
    try {
      const refresh = c.req.query('refresh') === '1' || c.req.query('refresh') === 'true'
      const rkeyData = await ctx.ntFileApi.rkeyManager.getRkey(refresh)
      return c.json({
        success: true,
        data: {
          private_rkey: rkeyData.private_rkey || '',
          group_rkey: rkeyData.group_rkey || '',
        },
      })
    } catch (e) {
      ctx.logger.warn('获取 rkey 失败:', e)
      return c.json({ success: false, message: '获取 rkey 失败' }, 500)
    }
  })

  // 转成浏览器能播的格式
  router.get('/audio-proxy', async (c) => {
    let downloadedPath: string | undefined
    let convertedPath: string | undefined
    try {
      const fileUuid = c.req.query('fileUuid')
      const filePath = c.req.query('filePath')
      const isGroup = c.req.query('isGroup') === 'true'

      if (!fileUuid && !filePath) {
        return c.json({ success: false, message: '缺少 fileUuid 或 filePath 参数' }, 400)
      }

      ctx.logger.info('语音代理请求:', { fileUuid, filePath, isGroup })

      let audioFilePath: string = ''

      if (filePath) {
        const decodedPath = decodeURIComponent(filePath)
        try {
          await access(decodedPath)
          audioFilePath = decodedPath
          ctx.logger.info('使用本地文件:', audioFilePath)
        } catch {
          ctx.logger.warn('本地文件不存在，尝试从URL获取')
        }
      }

      if (!audioFilePath && fileUuid) {
        const url = await ctx.ntFileApi.getPttUrl(fileUuid, isGroup)
        if (!url) {
          return c.json({ success: false, message: '获取语音URL失败' }, 404)
        }

        ctx.logger.info('语音URL:', url)

        const response = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          }
        })

        if (!response.ok) {
          ctx.logger.warn('语音代理请求失败:', response.status, response.statusText)
          return c.json({ success: false, message: `获取语音失败: ${response.statusText}` }, response.status as 400)
        }

        const audioBuffer = Buffer.from(await response.arrayBuffer())
        const tempDir = os.tmpdir()
        audioFilePath = path.join(tempDir, `ptt_${randomUUID()}.silk`)
        downloadedPath = audioFilePath
        await writeFile(audioFilePath, audioBuffer)
      }

      if (!audioFilePath) {
        return c.json({ success: false, message: '语音文件不存在' }, 404)
      }

      try {
        let wavBuffer = await readFile(audioFilePath)
        if (isSilk(wavBuffer)) {
          // SILK 播放需要原生插件解码；缺少插件时下方返回安装提示。
          convertedPath = await decodeSilk(ctx, audioFilePath, 'wav')
          wavBuffer = await readFile(convertedPath)
        } else if (!isWav(wavBuffer)) {
          // 群语音也可能是 AMR 等格式，交给可选的媒体服务。
          convertedPath = path.join(os.tmpdir(), `ptt_${randomUUID()}.wav`)
          await getFFmpegAddon(ctx).transcodeAudio(audioFilePath, convertedPath, { format: 'wav' })
          wavBuffer = await readFile(convertedPath)
        }

        c.header('Content-Type', 'audio/wav')
        c.header('Cache-Control', 'public, max-age=86400')
        c.header('Access-Control-Allow-Origin', '*')
        return c.body(wavBuffer)
      } catch (decodeError) {
        if (isFFmpegUnavailableError(decodeError)) {
          return c.json({ success: false, code: decodeError.code, message: decodeError.message }, 503)
        }
        ctx.logger.error('语音解码失败:', decodeError)
        return c.json({ success: false, message: '语音解码失败', error: String(decodeError) }, 500)
      }
    } catch (e) {
      ctx.logger.error('语音代理失败:', e)
      return c.json({ success: false, message: '语音代理失败', error: (e as Error).message }, 500)
    } finally {
      // 仅清理本次创建的文件，不能删除调用者提供的本地语音。
      await Promise.all([downloadedPath, convertedPath].filter((file): file is string => !!file)
        .map(file => unlink(file).catch(() => {})))
    }
  })

  return router
}
