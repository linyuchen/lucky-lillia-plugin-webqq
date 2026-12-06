export const WEBQQ_IMAGE_MIME = 'application/x-webqq-image'
export const WEBQQ_FACE_MIME = 'application/x-webqq-face'

export type DroppedItem =
  | { type: 'face'; faceId: number }
  | { type: 'image-file'; file: File }
  | { type: 'image-url'; url: string }
  | { type: 'text'; text: string }

export interface DataTransferLike {
  files?: ArrayLike<File> | null
  getData: (format: string) => string
}

const FACE_PATH_RE = /\/face\/(\d+)\.png(?:$|[?#])/i
const IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|bmp)(?:$|[?#])/i
const QQ_IMAGE_HOSTS = [
  'qpic.cn',
  'multimedia.nt.qq.com.cn',
  'gxh.vip.qq.com',
  'qlogo.cn',
]

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
}

export function extractFaceIdFromUrl(url: string): number | null {
  const match = FACE_PATH_RE.exec(url)
  if (!match) return null
  const id = Number(match[1])
  return Number.isInteger(id) && id >= 0 ? id : null
}

/** 还原 `/api/webqq/image-proxy?url=...` 这类站内代理链接，提取真实的外部图片地址 */
export function normalizeImageUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:image/')) {
    return trimmed
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost')
    if (parsed.pathname.endsWith('/api/webqq/image-proxy')) {
      const inner = parsed.searchParams.get('url')
      if (inner) return normalizeImageUrl(inner)
    }
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : null
    }
  } catch {
    return null
  }
  return null
}

function isLikelyImageUrl(url: string): boolean {
  if (url.startsWith('blob:') || url.startsWith('data:image/')) return true
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    if (IMAGE_EXT_RE.test(parsed.pathname)) return true
    const host = parsed.hostname.toLowerCase()
    return QQ_IMAGE_HOSTS.some(h => host === h || host.endsWith('.' + h))
  } catch {
    return false
  }
}

export function extractImageUrlsFromHtml(html: string): string[] {
  if (!html) return []
  const urls: string[] = []
  const imgTagRe = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>`]+))/gi
  let match: RegExpExecArray | null
  while ((match = imgTagRe.exec(html)) !== null) {
    const raw = decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '').trim()
    if (raw) urls.push(raw)
  }
  return urls
}

export function extractUrlsFromUriList(uriList: string): string[] {
  if (!uriList) return []
  return uriList
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'))
}

function classifyImageSrc(rawSrc: string): DroppedItem | null {
  const faceId = extractFaceIdFromUrl(rawSrc)
  if (faceId !== null) return { type: 'face', faceId }
  const normalized = normalizeImageUrl(rawSrc)
  if (normalized) return { type: 'image-url', url: normalized }
  return null
}

/** 从拖拽事件中提取图片、表情或纯文本，优先识别 WebQQ 聊天图片与本地图片文件 */
export function extractDroppedItems(dataTransfer: DataTransferLike): DroppedItem[] {
  const rawFaceId = dataTransfer.getData(WEBQQ_FACE_MIME)?.trim()
  if (rawFaceId) {
    const faceId = Number(rawFaceId)
    if (Number.isInteger(faceId) && faceId >= 0) {
      return [{ type: 'face', faceId }]
    }
  }

  const rawWebqqImage = dataTransfer.getData(WEBQQ_IMAGE_MIME)?.trim()
  if (rawWebqqImage) {
    const item = classifyImageSrc(rawWebqqImage)
    if (item) return [item]
  }

  const files = dataTransfer.files
  if (files && files.length > 0) {
    const imageFiles: DroppedItem[] = []
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      if (file && file.type.startsWith('image/')) {
        imageFiles.push({ type: 'image-file', file })
      }
    }
    if (imageFiles.length > 0) return imageFiles
  }

  const html = dataTransfer.getData('text/html')
  const htmlImgSrcs = extractImageUrlsFromHtml(html)
  if (htmlImgSrcs.length > 0) {
    const items: DroppedItem[] = []
    for (const src of htmlImgSrcs) {
      const item = classifyImageSrc(src)
      if (item) items.push(item)
    }
    if (items.length > 0) return items
  }

  const uriList = extractUrlsFromUriList(dataTransfer.getData('text/uri-list'))
  if (uriList.length > 0) {
    const items: DroppedItem[] = []
    for (const uri of uriList) {
      const faceId = extractFaceIdFromUrl(uri)
      if (faceId !== null) {
        items.push({ type: 'face', faceId })
        continue
      }
      const normalized = normalizeImageUrl(uri)
      if (normalized && isLikelyImageUrl(normalized)) {
        items.push({ type: 'image-url', url: normalized })
      }
    }
    if (items.length > 0) return items
  }

  const plainText = dataTransfer.getData('text/plain')
  if (plainText) {
    return [{ type: 'text', text: plainText }]
  }

  return []
}
