import { describe, it, expect } from 'vitest'
import {
  applyRkeyToUrl,
  getImageRkeyAppId,
  getProxyImageUrl,
  isValidOriginImageUrl,
  resolvePicBaseUrl,
  upgradeQqImageHttps,
} from '../../src/client/utils/imageUrl'
import { mergeMessagesById } from '../../src/client/utils/messageDb'
import type { RawMessage } from '../../src/client/types/webqq'

describe('imageUrl helpers', () => {
  it('resolves NTQQ relative paths (appid=1406/1407) to multimedia.nt.qq.com.cn', () => {
    expect(resolvePicBaseUrl({ originImageUrl: '/download?appid=1406&fileid=abc&spec=0' }))
      .toBe('https://multimedia.nt.qq.com.cn/download?appid=1406&fileid=abc&spec=0')
    expect(resolvePicBaseUrl({ originImageUrl: '/download?appid=1407&fileid=xyz&spec=0' }))
      .toBe('https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=xyz&spec=0')
  })

  it('resolves legacy /gchatpic_new/ to gchat.qpic.cn and rewrites /offpic_new/ via md5HexStr', () => {
    expect(resolvePicBaseUrl({ originImageUrl: '/gchatpic_new/123/456/0' }))
      .toBe('https://gchat.qpic.cn/gchatpic_new/123/456/0')
    expect(resolvePicBaseUrl({ originImageUrl: '/offpic_new/12345//old-pic', md5HexStr: 'abcd1234' }))
      .toBe('https://gchat.qpic.cn/gchatpic_new/0/0-0-ABCD1234/0')
    expect(resolvePicBaseUrl({ originImageUrl: '/offpic_new/12345//old-pic' }))
      .toBe('https://c2cpicdw.qpic.cn/offpic_new/12345//old-pic')
  })

  it('falls back to md5HexStr URL when originImageUrl is empty or bare query (&rkey=...)', () => {
    expect(isValidOriginImageUrl('&rkey=CAES123&spec=0')).toBe(false)
    expect(isValidOriginImageUrl('/&rkey=CAES123&spec=0')).toBe(false)
    expect(isValidOriginImageUrl('/?rkey=CAES123')).toBe(false)
    expect(isValidOriginImageUrl('/download?appid=1407&fileid=1')).toBe(true)

    expect(resolvePicBaseUrl({ originImageUrl: '', md5HexStr: 'deadbeef' }))
      .toBe('https://gchat.qpic.cn/gchatpic_new/0/0-0-DEADBEEF/0')
    expect(resolvePicBaseUrl({ originImageUrl: '&rkey=CAES123&spec=0', md5HexStr: 'deadbeef' }))
      .toBe('https://gchat.qpic.cn/gchatpic_new/0/0-0-DEADBEEF/0')
    expect(resolvePicBaseUrl({ originImageUrl: '&rkey=CAES123&spec=0' })).toBe('')
    expect(resolvePicBaseUrl({ originImageUrl: '' })).toBe('')
  })

  it('upgrades http:// to https:// for QQ CDN hosts while leaving other hosts intact', () => {
    expect(upgradeQqImageHttps('http://multimedia.nt.qq.com.cn/download?appid=1407&fileid=a'))
      .toBe('https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=a')
    expect(upgradeQqImageHttps('http://gchat.qpic.cn/gchatpic_new/0/0-0-AA/0'))
      .toBe('https://gchat.qpic.cn/gchatpic_new/0/0-0-AA/0')
    expect(upgradeQqImageHttps('http://example.com/pic.png')).toBe('http://example.com/pic.png')
    expect(resolvePicBaseUrl({ originImageUrl: 'http://c2cpicdw.qpic.cn/offpic_new/1/2/0' }))
      .toBe('https://c2cpicdw.qpic.cn/offpic_new/1/2/0')
  })

  it('replaces expired rkey= in historical/cached URLs and appends missing rkey cleanly', () => {
    const rkeys = { privateRkey: '&rkey=FRESH_PRIV', groupRkey: '&rkey=FRESH_GRP' }
    // Missing rkey
    expect(getProxyImageUrl('https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc%2B1&spec=0', rkeys))
      .toBe('https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc%2B1&spec=0&rkey=FRESH_GRP')
    // Existing &rkey=EXPIRED replaced verbatim without altering fileid encoding
    expect(getProxyImageUrl('http://multimedia.nt.qq.com.cn/download?appid=1406&fileid=abc%2B1&rkey=OLD_KEY&spec=0', rkeys))
      .toBe('https://multimedia.nt.qq.com.cn/download?appid=1406&fileid=abc%2B1&rkey=FRESH_PRIV&spec=0')
    // Existing ?rkey=EXPIRED at start of query string
    expect(applyRkeyToUrl('https://multimedia.nt.qq.com.cn/download?rkey=OLD&appid=1407&fileid=x', 'rkey=NEW_VAL'))
      .toBe('https://multimedia.nt.qq.com.cn/download?rkey=NEW_VAL&appid=1407&fileid=x')
    // Raw token without prefix
    expect(applyRkeyToUrl('https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=x', 'RAW_TOKEN'))
      .toBe('https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=x&rkey=RAW_TOKEN')
  })

  it('identifies NTQQ rkey appids accurately', () => {
    expect(getImageRkeyAppId('https://multimedia.nt.qq.com.cn/download?appid=1406&fileid=1')).toBe('1406')
    expect(getImageRkeyAppId('https://gchat.qpic.cn/download?appid=1407&fileid=1')).toBe('1407')
    expect(getImageRkeyAppId('https://gchat.qpic.cn/gchatpic_new/0/0-0-AA/0')).toBeNull()
    expect(getImageRkeyAppId('blob:http://127.0.0.1:3080/123')).toBeNull()
  })
})

describe('mergeMessagesById', () => {
  const msg = (id: string, time: number, originImageUrl: string): RawMessage => ({
    msgId: id,
    msgSeq: id,
    msgTime: String(time),
    chatType: 2,
    peerUid: '10001',
    peerUin: 10001,
    senderUid: 'u1',
    senderUin: 1,
    elements: [{ elementType: 2, picElement: { originImageUrl } as any }],
  } as unknown as RawMessage)

  it('lets fresh API messages overwrite stale cached entries with the same msgId', () => {
    const cached = [
      msg('m1', 100, 'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=1&rkey=EXPIRED'),
      msg('m2', 200, 'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=2&rkey=EXPIRED'),
    ]
    const fresh = [
      msg('m2', 200, '/download?appid=1407&fileid=2&spec=0'),
      msg('m3', 300, '/download?appid=1407&fileid=3&spec=0'),
    ]

    const merged = mergeMessagesById(cached, fresh)
    expect(merged.map(m => m.msgId)).toEqual(['m1', 'm2', 'm3'])
    expect(merged[1].elements[0].picElement?.originImageUrl).toBe('/download?appid=1407&fileid=2&spec=0')
  })
})
