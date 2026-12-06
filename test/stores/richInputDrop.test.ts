import { describe, it, expect } from 'vitest'
import {
  WEBQQ_FACE_MIME,
  WEBQQ_IMAGE_MIME,
  extractDroppedItems,
  extractFaceIdFromUrl,
  extractImageUrlsFromHtml,
  normalizeImageUrl,
  type DataTransferLike,
} from '../../src/client/utils/richInputDrop'

function makeTransfer(data: Record<string, string>, files: File[] = []): DataTransferLike {
  return {
    files,
    getData: (format: string) => data[format] ?? '',
  }
}

describe('richInputDrop', () => {
  it('优先提取聊天记录图片拖拽的自定义 MIME', () => {
    const url = 'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc&spec=0&rkey=xyz'
    const dt = makeTransfer({
      [WEBQQ_IMAGE_MIME]: url,
      'text/uri-list': url,
      'text/plain': url,
    })
    expect(extractDroppedItems(dt)).toEqual([{ type: 'image-url', url }])
  })

  it('提取聊天记录 QQ 表情拖拽的自定义 MIME', () => {
    const dt = makeTransfer({ [WEBQQ_FACE_MIME]: '14' })
    expect(extractDroppedItems(dt)).toEqual([{ type: 'face', faceId: 14 }])
  })

  it('从浏览器默认拖拽的 text/html img 标签提取并解码 HTML 实体 URL', () => {
    const dt = makeTransfer({
      'text/html': '<meta charset="utf-8"><img src="https://multimedia.nt.qq.com.cn/download?appid=1407&amp;fileid=abc&amp;rkey=123" alt="图片">',
      'text/plain': '',
    })
    expect(extractDroppedItems(dt)).toEqual([
      {
        type: 'image-url',
        url: 'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=abc&rkey=123',
      },
    ])
  })

  it('将拖拽的 /face/:id.png 识别为 QQ 表情而非图片链接', () => {
    const dt = makeTransfer({
      'text/html': '<img src="http://localhost:3080/face/277.png" alt="[表情277]">',
    })
    expect(extractDroppedItems(dt)).toEqual([{ type: 'face', faceId: 277 }])
    expect(extractFaceIdFromUrl('/i/bot1/face/14.png?v=1')).toBe(14)
  })

  it('还原 image-proxy 代理链接中的真实外部地址', () => {
    const raw = 'https://gchat.qpic.cn/gchatpic_new/123/456/0'
    const proxied = `/api/webqq/image-proxy?url=${encodeURIComponent(raw)}`
    expect(normalizeImageUrl(proxied)).toBe(raw)
  })

  it('从 text/uri-list 识别 QQ 图片 CDN 链接，普通网页链接则降级为纯文本', () => {
    const qqUrl = 'https://gchat.qpic.cn/gchatpic_new/1/2/0'
    expect(extractDroppedItems(makeTransfer({ 'text/uri-list': `# comment\r\n${qqUrl}` }))).toEqual([
      { type: 'image-url', url: qqUrl },
    ])

    const webUrl = 'https://example.com/article'
    expect(
      extractDroppedItems(makeTransfer({ 'text/uri-list': webUrl, 'text/plain': webUrl }))
    ).toEqual([{ type: 'text', text: webUrl }])
  })

  it('提取拖入的本地图片文件', () => {
    const imgFile = { name: 'a.png', type: 'image/png' } as File
    const txtFile = { name: 'b.txt', type: 'text/plain' } as File
    expect(extractDroppedItems(makeTransfer({}, [txtFile, imgFile]))).toEqual([
      { type: 'image-file', file: imgFile },
    ])
  })

  it('extractImageUrlsFromHtml 支持多张图片和单双引号属性', () => {
    const html = `<img src="https://a.com/1.png" /><img alt="x" src='https://b.com/2.gif?a=1&amp;b=2'>`
    expect(extractImageUrlsFromHtml(html)).toEqual([
      'https://a.com/1.png',
      'https://b.com/2.gif?a=1&b=2',
    ])
  })
})
