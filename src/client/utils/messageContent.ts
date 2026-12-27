import type { MessageElement } from '../types/webqq'

export const hasValidContent = (element: MessageElement): boolean => !!(
  element.textElement || element.picElement || element.fileElement || element.pttElement ||
  element.videoElement || element.faceElement || element.grayTipElement || element.arkElement ||
  element.marketFaceElement || element.multiForwardMsgElement || element.markdownElement?.content?.trim()
)

/**
 * Official QQ Bot Markdown messages include a server-generated plain-text fallback (`atType: 0`)
 * alongside `markdownElement` for legacy QQ clients. Drop that fallback when Markdown is present
 * so WebQQ does not render the message content twice.
 */
export function filterMarkdownFallback(elements: readonly MessageElement[]): MessageElement[] {
  const hasMarkdown = elements.some(el => Boolean(el.markdownElement?.content?.trim()))
  if (!hasMarkdown) return elements as MessageElement[]
  return elements.filter(el => !(el.textElement && !el.textElement.atType))
}
