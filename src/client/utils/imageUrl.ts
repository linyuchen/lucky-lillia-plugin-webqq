const QQ_IMAGE_HOSTS = [
  'gchat.qpic.cn',
  'multimedia.nt.qq.com.cn',
  'c2cpicdw.qpic.cn',
  'p.qlogo.cn',
  'q1.qlogo.cn',
  'p.qpic.cn',
]

const NT_RKEY_HOSTS = [
  'multimedia.nt.qq.com.cn',
  'gchat.qpic.cn',
]

function matchesHost(hostname: string, hosts: readonly string[]): boolean {
  const lower = hostname.toLowerCase()
  return hosts.some(host => lower === host || lower.endsWith('.' + host))
}

export function extractRkeyValue(rawRkey: string | undefined): string {
  if (!rawRkey) return ''
  const trimmed = rawRkey.trim()
  if (!trimmed) return ''
  const stripped = trimmed.replace(/^[?&]+/, '')
  return stripped.startsWith('rkey=') ? stripped.slice('rkey='.length) : stripped
}

/** 替换已有 ?rkey= / &rkey= 或在末尾追加 rkey，不改写其他查询参数的编码 */
export function applyRkeyToUrl(url: string, rawRkey: string | undefined): string {
  const value = extractRkeyValue(rawRkey)
  if (!value) return url
  if (/[?&]rkey=/.test(url)) {
    return url.replace(/([?&])rkey=[^&#]*/, `$1rkey=${value}`)
  }
  const hashIdx = url.indexOf('#')
  const base = hashIdx >= 0 ? url.slice(0, hashIdx) : url
  const hash = hashIdx >= 0 ? url.slice(hashIdx) : ''
  const sep = base.includes('?') ? '&' : '?'
  return `${base}${sep}rkey=${value}${hash}`
}

/** 将 QQ CDN 的 http:// 链接升级为 https://，避免 Android WebView 拦截明文请求 */
export function upgradeQqImageHttps(url: string): string {
  if (!url || !url.startsWith('http://')) return url
  try {
    const parsed = new URL(url)
    if (matchesHost(parsed.hostname, QQ_IMAGE_HOSTS)) {
      return `https://${url.slice('http://'.length)}`
    }
  } catch {
    // ignore invalid URL
  }
  return url
}

/** 判断 URL 是否属于需要私聊(1406)/群聊(1407) rkey 的 NTQQ 图片链接 */
export function getImageRkeyAppId(url: string | undefined): '1406' | '1407' | null {
  if (!url || url.startsWith('blob:') || url.startsWith('data:')) return null
  try {
    const parsed = new URL(url)
    if (!matchesHost(parsed.hostname, NT_RKEY_HOSTS)) return null
    const appid = parsed.searchParams.get('appid')
    if (appid === '1406' || appid === '1407') return appid
  } catch {
    return null
  }
  return null
}

export function isValidOriginImageUrl(raw: string | undefined): boolean {
  const trimmed = raw?.trim() || ''
  if (!trimmed) return false
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return true
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return true
  return trimmed.startsWith('/') && !/^\/[?&]/.test(trimmed)
}

/** 与 ntqq-protocol/src/ntqqapi/api/file.ts 保持一致：补齐 CDN 域名、改写 /offpic_new/、升级 https、忽略裸查询串、回退 md5 */
export function resolvePicBaseUrl(
  pic: { originImageUrl?: string; md5HexStr?: string; fileUuid?: string } | undefined,
): string {
  if (!pic) return ''
  const raw = pic.originImageUrl?.trim() || ''
  if (isValidOriginImageUrl(raw)) {
    if (raw.startsWith('blob:') || raw.startsWith('data:')) return raw
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      return upgradeQqImageHttps(raw)
    }
    if (raw.startsWith('/offpic_new/')) {
      if (pic.md5HexStr) {
        return `https://gchat.qpic.cn/gchatpic_new/0/0-0-${pic.md5HexStr.toUpperCase()}/0`
      }
      return `https://c2cpicdw.qpic.cn${raw}`
    }
    try {
      const appid = new URL(`https://multimedia.nt.qq.com.cn${raw}`).searchParams.get('appid')
      if (appid === '1406' || appid === '1407') {
        return `https://multimedia.nt.qq.com.cn${raw}`
      }
    } catch {
      // fall through
    }
    return `https://gchat.qpic.cn${raw}`
  }
  if (pic.md5HexStr) {
    return `https://gchat.qpic.cn/gchatpic_new/0/0-0-${pic.md5HexStr.toUpperCase()}/0`
  }
  return ''
}

/**
 * 升级 QQ 图片链接为 https 并按 appid 附加或替换最新 rkey（配合 referrerPolicy="no-referrer" 直连 CDN）。
 * 当 store 已有新 rkey 时会替换旧 URL 中可能过期的 rkey=。
 */
export const getProxyImageUrl = (
  url: string | undefined,
  rkeys?: { privateRkey: string; groupRkey: string },
): string => {
  if (!url) return ''
  if (url.startsWith('blob:') || url.startsWith('data:')) return url
  const normalized = upgradeQqImageHttps(url)
  const appid = getImageRkeyAppId(normalized)
  if (appid === '1406' && rkeys?.privateRkey) {
    return applyRkeyToUrl(normalized, rkeys.privateRkey)
  }
  if (appid === '1407' && rkeys?.groupRkey) {
    return applyRkeyToUrl(normalized, rkeys.groupRkey)
  }
  return normalized
}
