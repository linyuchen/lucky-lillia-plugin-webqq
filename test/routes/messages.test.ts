import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createTestApp } from '../helpers/testApp'
import { createMockContext } from '../helpers/mockContext'
import { createMessagesRoutes, resolveWatchPicUrls } from '../../src/messages'

const { rawElementsToSendMock } = vi.hoisted(() => ({
  rawElementsToSendMock: vi.fn(async (_ctx: unknown, elements: unknown[]) => ({
    elements,
    deleteAfterSentFiles: [] as string[],
  })),
}))

// Mock heavy dependencies
vi.mock('@luckylillia-dev/plugin-nt-protocol/api', async original => ({
  ...await original<object>(),
  SendElement: {
    face: vi.fn((id: number) => ({ elementType: 6, elementId: '', faceElement: { faceIndex: id } })),
    file: vi.fn(() => Promise.resolve({ elementType: 3, elementId: '' })),
  },
  rawElementsToSend: rawElementsToSendMock,
  Msg: { QSmallFaceExtra: { decode: vi.fn() } },
  Media: { MsgInfo: { decode: vi.fn() } },
}))

describe('messages routes', () => {
  let ctx: ReturnType<typeof createMockContext>
  const createPicElement = vi.fn()

  beforeEach(() => {
    ctx = createMockContext()
    ctx.ntMsgApi.getSingleMsg = vi.fn(() => Promise.resolve({ msgList: [] }))
    createPicElement.mockReset()
    rawElementsToSendMock.mockReset()
    rawElementsToSendMock.mockImplementation(async (_ctx: unknown, elements: unknown[]) => ({
      elements,
      deleteAfterSentFiles: [] as string[],
    }))
  })

  function makeApp() {
    return createTestApp(createMessagesRoutes(ctx, createPicElement))
  }

  describe('GET /messages', () => {
    it('returns 400 when chatType or peerId is missing', async () => {
      const app = makeApp()
      const res = await app.request('/messages')
      expect(res.status).toBe(400)
    })

    it('returns 400 for invalid chatType', async () => {
      const app = makeApp()
      const res = await app.request('/messages?chatType=99&peerId=123')
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.message).toContain('chatType')
    })

    it('fetches latest messages for group chat', async () => {
      ctx.ntMsgApi.getLatestMsgSeq.mockResolvedValue(100)
      ctx.ntMsgApi.getMsgsBySeqAndCount.mockResolvedValue({
        msgList: [
          { msgId: '1', msgTime: '200', elements: [] },
          { msgId: '2', msgTime: '100', elements: [] },
        ],
      })
      const app = makeApp()

      const res = await app.request('/messages?chatType=2&peerId=12345')
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      // sorted by msgTime ascending
      expect(body.data.messages[0].msgTime).toBe('100')
      expect(body.data.messages[1].msgTime).toBe('200')
    })

    it('converts peerId to uid for C2C chat', async () => {
      ctx.ntUserApi.getUidByUin.mockResolvedValue('uid-from-uin')
      ctx.ntMsgApi.getMsgsBySeqAndCount.mockResolvedValue({ msgList: [] })
      const app = makeApp()

      await app.request('/messages?chatType=1&peerId=123456')
      expect(ctx.ntUserApi.getUidByUin).toHaveBeenCalledWith(123456)
    })

    it('fetches messages before given seq', async () => {
      ctx.ntMsgApi.getMsgsBySeqAndCount.mockResolvedValue({ msgList: [] })
      const app = makeApp()

      await app.request('/messages?chatType=2&peerId=111&beforeMsgSeq=50')
      expect(ctx.ntMsgApi.getMsgsBySeqAndCount).toHaveBeenCalled()
    })

    it('fetches messages after given seq', async () => {
      ctx.ntMsgApi.getMsgsBySeqAndCount.mockResolvedValue({ msgList: [] })
      const app = makeApp()

      await app.request('/messages?chatType=2&peerId=111&afterMsgSeq=50')
      expect(ctx.ntMsgApi.getMsgsBySeqAndCount).toHaveBeenCalled()
    })
  })

  describe('POST /messages', () => {
    it('returns 400 when required params missing', async () => {
      const app = makeApp()
      const res = await app.request('/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      expect(res.status).toBe(400)
    })

    it('returns 400 for invalid chatType', async () => {
      const app = makeApp()
      const res = await app.request('/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatType: 99, peerId: '123', content: [{ type: 'text', text: 'hi' }] }),
      })
      expect(res.status).toBe(400)
    })

    it('sends text message to group', async () => {
      ctx.app.sendMessage.mockResolvedValue({ msgId: 'sent-1' })
      const app = makeApp()

      const res = await app.request('/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatType: 2,
          peerId: '111',
          content: [{ type: 'text', text: 'hello' }],
        }),
      })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.msgId).toBe('sent-1')
    })

    // 直接调 ntMsgApi.sendMsg 会绕过 C2C 的 nt/message-sent 补发,
    // 私聊发完既不进最近会话也等不到真消息回填.
    it('sends via app.sendMessage, never ntMsgApi.sendMsg directly', async () => {
      ctx.app.sendMessage.mockResolvedValue({ msgId: 'sent-2' })
      const app = makeApp()

      const res = await app.request('/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatType: 1,
          peerId: '654321',
          content: [{ type: 'text', text: 'hi' }],
        }),
      })

      expect(res.status).toBe(200)
      expect(ctx.app.sendMessage).toHaveBeenCalledTimes(1)
      expect(ctx.ntMsgApi.sendMsg).not.toHaveBeenCalled()
    })

    it('returns 400 when content produces no elements', async () => {
      const app = makeApp()
      const res = await app.request('/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatType: 2,
          peerId: '111',
          content: [{ type: 'unknown' }],
        }),
      })
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.message).toContain('为空')
    })
  })

  describe('POST /messages/repeat', () => {
    it('returns 400 when required params are missing', async () => {
      const app = makeApp()
      const res = await app.request('/messages/repeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatType: 2, peerId: '111' }),
      })
      expect(res.status).toBe(400)
    })

    it('returns 404 when source message is not found', async () => {
      ctx.ntMsgApi.getSingleMsg.mockResolvedValue({ msgList: [] })
      const app = makeApp()
      const res = await app.request('/messages/repeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatType: 2, peerId: '111', msgSeq: 42 }),
      })
      expect(res.status).toBe(404)
    })

    it('preserves replyElement and all composite elements when repeating', async () => {
      const replyEl = { elementType: 7, replyElement: { replyMsgSeq: 10, senderUin: 10001, senderUid: 'u_1', replyMsgTime: 100, replyMsgClientSeq: 0 } }
      const textEl = { elementType: 1, textElement: { content: '复读内容' } }
      const faceEl = { elementType: 6, faceElement: { faceIndex: 14, faceType: 1 } }
      ctx.ntMsgApi.getSingleMsg.mockResolvedValue({
        msgList: [{ msgId: 'm1', msgSeq: '42', elements: [replyEl, textEl, faceEl] }],
      })
      const app = makeApp()
      const res = await app.request('/messages/repeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatType: 2, peerId: '111', msgSeq: '42' }),
      })

      expect(res.status).toBe(200)
      expect(rawElementsToSendMock).toHaveBeenCalledWith(
        ctx,
        [replyEl, textEl, faceEl],
        { chatType: 2, peerUid: '111', guildId: '' },
      )
      expect(ctx.app.sendMessage).toHaveBeenCalledWith(
        ctx,
        { chatType: 2, peerUid: '111', guildId: '' },
        [replyEl, textEl, faceEl],
        [],
      )
    })

    it('returns 400 when message only has replyElement without body content', async () => {
      ctx.ntMsgApi.getSingleMsg.mockResolvedValue({
        msgList: [{ msgId: 'm1', msgSeq: '42', elements: [{ elementType: 7, replyElement: { replyMsgSeq: 10 } }] }],
      })
      const app = makeApp()
      const res = await app.request('/messages/repeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatType: 2, peerId: '111', msgSeq: 42 }),
      })
      expect(res.status).toBe(400)
    })

    it('treats self-echo timeout as success', async () => {
      const textEl = { elementType: 1, textElement: { content: '+1' } }
      ctx.ntMsgApi.getSingleMsg.mockResolvedValue({
        msgList: [{ msgId: 'm1', msgSeq: '42', elements: [textEl] }],
      })
      ctx.app.sendMessage.mockRejectedValueOnce(new Error('waitForSelfEcho timeout'))
      const app = makeApp()
      const res = await app.request('/messages/repeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatType: 2, peerId: '111', msgSeq: 42 }),
      })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
    })
  })

  describe('GET /forward-msg', () => {
    it('returns 400 when resId is missing', async () => {
      const app = makeApp()
      const res = await app.request('/forward-msg')
      expect(res.status).toBe(400)
    })
  })

  describe('fav-emoji routes', () => {
    it('reverses custom face list so newest stickers appear first and maps emojiId to resId', async () => {
      const original = [
        { emojiId: '10001_0_0_0_OLD_0_0', url: 'https://p.qpic.cn/qq_expression/10001/old/0' },
        { emojiId: '10001_0_0_0_MID_0_0', url: 'https://p.qpic.cn/qq_expression/10001/mid/0' },
        { emojiId: '10001_0_0_0_NEW_0_0', url: 'https://p.qpic.cn/qq_expression/10001/new/0' },
      ]
      ctx.ntMsgApi.getCustomFaceList = vi.fn().mockResolvedValue({
        retCode: 0,
        errMsg: '',
        emojiInfoList: original,
      })
      const app = makeApp()
      const res = await app.request('/fav-emoji')
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.result).toBe(0)
      expect(body.data.emojiInfoList.map((e: any) => e.resId)).toEqual([
        '10001_0_0_0_NEW_0_0',
        '10001_0_0_0_MID_0_0',
        '10001_0_0_0_OLD_0_0',
      ])
      expect(body.data.emojiInfoList.map((e: any) => e.url)).toEqual([
        'https://p.qpic.cn/qq_expression/10001/new/0',
        'https://p.qpic.cn/qq_expression/10001/mid/0',
        'https://p.qpic.cn/qq_expression/10001/old/0',
      ])
      // Must not mutate the upstream array
      expect(original[0].emojiId).toBe('10001_0_0_0_OLD_0_0')
    })

    it('normalizes retCode to result on fav-emoji delete and add', async () => {
      ctx.ntMsgApi.deleteCustomFace = vi.fn().mockResolvedValue({ retCode: 0, errMsg: '' })
      ctx.ntMsgApi.addCustomFace = vi.fn().mockResolvedValue({ retCode: 0, errMsg: '', emojiId: 'e1' })
      const app = makeApp()

      const delRes = await app.request('/fav-emoji/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emojiIds: ['10001_0_0_0_NEW_0_0'] }),
      })
      expect(delRes.status).toBe(200)
      expect((await delRes.json()).data).toMatchObject({ retCode: 0, result: 0 })

      const addRes = await app.request('/fav-emoji/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: '/tmp/a.png' }),
      })
      expect(addRes.status).toBe(200)
      expect((await addRes.json()).data).toMatchObject({ retCode: 0, result: 0, emojiId: 'e1' })
    })
  })

  describe('resolveWatchPicUrls', () => {
    it('falls back to gchatpic_new md5 URL when originImageUrl is empty and fileUuid is absent', async () => {
      const msg: any = {
        chatType: 2,
        peerUid: '12345',
        elements: [{ elementType: 2, picElement: { originImageUrl: '', md5HexStr: 'aabbccdd', fileUuid: '' } }],
      }
      await resolveWatchPicUrls(ctx, msg)
      expect(msg.elements[0].picElement.originImageUrl).toBe('https://gchat.qpic.cn/gchatpic_new/0/0-0-AABBCCDD/0')
    })

    it('treats bare &rkey=... originImageUrl as invalid and resolves via ntFileApi.getImageUrl', async () => {
      ctx.ntFileApi.getImageUrl = vi.fn().mockResolvedValue('https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=ok&rkey=NEW')
      const msg: any = {
        chatType: 2,
        peerUid: '12345',
        elements: [{ elementType: 2, picElement: { originImageUrl: '&rkey=STALE&spec=0', md5HexStr: 'aabbccdd', fileUuid: '123456' } }],
      }
      await resolveWatchPicUrls(ctx, msg)
      expect(ctx.ntFileApi.getImageUrl).toHaveBeenCalledWith('', 'aabbccdd', { fileUuid: '123456', isGroup: true, peerUid: '12345' })
      expect(msg.elements[0].picElement.originImageUrl).toBe('https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=ok&rkey=NEW')
    })
  })
})
