import type { WebQQMessage } from '@luckylillia-dev/plugin-sdk/webui'
import type { RawMessage } from '../types/webqq'
import { getSelfUid, getMessageSenderName } from './webqqApi'
import { filterMarkdownFallback } from './messageContent'
import { parseQQMarkdown, plainText } from './qqMarkdown'

const cache = new WeakMap<RawMessage, WebQQMessage>()

/** A message as the WebQQ slots hand it to plugins: the same object for the same message, so memo holds. */
export function slotMessage(message: RawMessage): WebQQMessage {
  let result = cache.get(message)
  if (!result) {
    result = {
      msgId: message.msgId,
      msgSeq: String(message.msgSeq),
      chatType: Number(message.chatType),
      peerId: String(message.peerUin),
      senderUin: String(message.senderUin),
      senderName: getMessageSenderName(message),
      time: Number(message.msgTime),
      text: filterMarkdownFallback(message.elements ?? [])
        .map(element => element.textElement?.content ?? (element.markdownElement?.content ? plainText(parseQQMarkdown(element.markdownElement.content)) : ''))
        .join(''),
      self: message.senderUid === getSelfUid(),
    }
    cache.set(message, result)
  }
  return result
}
