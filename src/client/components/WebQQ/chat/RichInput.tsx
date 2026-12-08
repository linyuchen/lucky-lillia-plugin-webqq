import React, { useRef, useEffect, useCallback, forwardRef, useImperativeHandle, useState } from 'react'
import { assetUrl } from '../../../context'
import { extractDroppedItems, extractFaceIdFromUrl, extractImageUrlsFromHtml, normalizeImageUrl } from '../../../utils/richInputDrop'
import { markScrolling } from '../../../utils/scrollbar'

export interface RichInputItem {
  type: 'text' | 'face' | 'image' | 'at'
  content?: string
  faceId?: number
  imageUrl?: string
  imageFile?: File
  atUid?: string
  atUin?: string
  atName?: string
}

export interface RichInputRef {
  focus: () => void
  clear: () => void
  insertFace: (faceId: number) => void
  insertText: (text: string) => void
  insertImage: (file: File | null, url: string) => void
  insertAt: (uid: string, uin: string, name: string) => void
  getContent: () => RichInputItem[]
  isEmpty: () => boolean
  cancelMention: () => void
}

export interface MentionState {
  active: boolean
  query: string
  position: { top: number; left: number }
}

interface RichInputProps {
  placeholder?: string
  disabled?: boolean
  onEnter?: () => void
  onPaste?: (e: React.ClipboardEvent) => void
  onImageFileDrop?: (file: File) => void
  onChange?: (items: RichInputItem[]) => void
  onMentionChange?: (state: MentionState) => void
}

export const RichInput = forwardRef<RichInputRef, RichInputProps>(({ 
  placeholder = '输入消息...', 
  disabled = false, 
  onEnter,
  onPaste,
  onImageFileDrop,
  onChange,
  onMentionChange
}, ref) => {
  const editorRef = useRef<HTMLDivElement>(null)
  const isComposingRef = useRef(false)
  const lastKeyShiftRef = useRef(false)
  const lastEnterSentAtRef = useRef(0)
  const mentionStartRef = useRef<{ node: Node; offset: number } | null>(null)
  const [mentionActive, setMentionActive] = useState(false)
  const mentionActiveRef = useRef(false)
  mentionActiveRef.current = mentionActive
  const onEnterRef = useRef(onEnter)
  onEnterRef.current = onEnter
  const [isDragOver, setIsDragOver] = useState(false)

  const parseContent = useCallback((): RichInputItem[] => {
    const editor = editorRef.current
    if (!editor) return []
    
    const items: RichInputItem[] = []
    const nodes = editor.childNodes
    
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]
      
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || ''
        // 去掉 Firefox 兼容用的零宽空格
        const cleaned = text.replace(/\u200B/g, '')
        if (cleaned) items.push({ type: 'text', content: cleaned })
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement
        
        if (el.dataset.type === 'face') {
          items.push({ type: 'face', faceId: parseInt(el.dataset.faceId || '0') })
        } else if (el.dataset.type === 'image') {
          items.push({ type: 'image', imageUrl: el.dataset.imageUrl, imageFile: (el as any).__file })
        } else if (el.dataset.type === 'at') {
          items.push({ type: 'at', atUid: el.dataset.atUid, atUin: el.dataset.atUin, atName: el.dataset.atName })
        } else if (el.tagName === 'IMG') {
          const src = (el as HTMLImageElement).getAttribute('src') || (el as HTMLImageElement).src
          const faceId = src ? extractFaceIdFromUrl(src) : null
          if (faceId !== null) {
            items.push({ type: 'face', faceId })
          } else {
            const normalized = src ? normalizeImageUrl(src) : null
            if (normalized) items.push({ type: 'image', imageUrl: normalized })
          }
        } else if (el.tagName === 'BR') {
          items.push({ type: 'text', content: '\n' })
        } else {
          const text = el.textContent || ''
          const cleaned = text.replace(/\u200B/g, '')
          if (cleaned) items.push({ type: 'text', content: cleaned })
        }
      }
    }
    return items
  }, [])

  const isEmpty = useCallback(() => {
    const items = parseContent()
    return items.length === 0 || (items.length === 1 && items[0].type === 'text' && !items[0].content?.trim())
  }, [parseContent])

  const getCaretPosition = useCallback(() => {
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return { top: 0, left: 0 }
    
    const range = selection.getRangeAt(0)
    const rect = range.getBoundingClientRect()
    const editorRect = editorRef.current?.getBoundingClientRect()
    
    if (!editorRect) return { top: 0, left: 0 }
    
    return {
      top: editorRect.bottom - rect.top + 8,
      left: rect.left - editorRect.left
    }
  }, [])

  const getMentionQuery = useCallback(() => {
    if (!mentionStartRef.current) return ''
    
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return ''
    
    const range = selection.getRangeAt(0)
    const { node, offset } = mentionStartRef.current
    
    if (range.startContainer !== node) return ''
    
    const text = node.textContent || ''
    return text.slice(offset, range.startOffset)
  }, [])

  const cancelMention = useCallback(() => {
    mentionStartRef.current = null
    setMentionActive(false)
    onMentionChange?.({ active: false, query: '', position: { top: 0, left: 0 } })
  }, [onMentionChange])

  const checkMention = useCallback(() => {
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return
    
    const range = selection.getRangeAt(0)
    const node = range.startContainer
    
    if (node.nodeType !== Node.TEXT_NODE) {
      if (mentionActive) cancelMention()
      return
    }
    
    const text = node.textContent || ''
    const cursorPos = range.startOffset
    
    if (mentionActive && mentionStartRef.current) {
      if (mentionStartRef.current.node === node && cursorPos >= mentionStartRef.current.offset) {
        const query = getMentionQuery()
        if (query.includes(' ')) {
          cancelMention()
        } else {
          onMentionChange?.({ active: true, query, position: getCaretPosition() })
        }
      } else {
        cancelMention()
      }
      return
    }
    
    const textBeforeCursor = text.slice(0, cursorPos)
    const lastAtIndex = textBeforeCursor.lastIndexOf('@')
    
    if (lastAtIndex !== -1) {
      // @ 必须在行首或者前面是空格
      const charBefore = lastAtIndex > 0 ? textBeforeCursor[lastAtIndex - 1] : ' '
      if (charBefore === ' ' || charBefore === '\n' || lastAtIndex === 0) {
        const queryAfterAt = textBeforeCursor.slice(lastAtIndex + 1)
        if (!queryAfterAt.includes(' ')) {
          mentionStartRef.current = { node, offset: lastAtIndex + 1 }
          setMentionActive(true)
          onMentionChange?.({ active: true, query: queryAfterAt, position: getCaretPosition() })
        }
      }
    }
  }, [mentionActive, getMentionQuery, getCaretPosition, cancelMention, onMentionChange])

  const insertText = useCallback((text: string) => {
    const editor = editorRef.current
    if (!editor) return
    
    cancelMention()
    
    const textNode = document.createTextNode(text)
    
    const selection = window.getSelection()
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0)
      if (editor.contains(range.commonAncestorContainer)) {
        range.deleteContents()
        range.insertNode(textNode)
        range.setStartAfter(textNode)
        range.setEndAfter(textNode)
        selection.removeAllRanges()
        selection.addRange(range)
      } else {
        editor.appendChild(textNode)
      }
    } else {
      editor.appendChild(textNode)
    }
    
    editor.focus()
    onChange?.(parseContent())
  }, [onChange, parseContent, cancelMention])

  const insertFace = useCallback((faceId: number) => {
    const editor = editorRef.current
    if (!editor) return
    
    cancelMention()
    
    const span = document.createElement('span')
    span.contentEditable = 'false'
    span.dataset.type = 'face'
    span.dataset.faceId = String(faceId)
    span.className = 'inline-block align-middle mx-0.5 select-all'
    const img = document.createElement('img')
    img.src = assetUrl(`/face/${faceId}.png`)
    img.alt = '[表情]'
    img.className = 'w-6 h-6 inline-block'
    img.draggable = false
    span.appendChild(img)
    
    const selection = window.getSelection()
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0)
      if (editor.contains(range.commonAncestorContainer)) {
        range.deleteContents()
        range.insertNode(span)
        
        // Firefox 兼容：在不可编辑元素后插入零宽空格，确保光标有落脚点
        const zws = document.createTextNode('\u200B')
        span.after(zws)
        
        range.setStartAfter(zws)
        range.setEndAfter(zws)
        selection.removeAllRanges()
        selection.addRange(range)
      } else {
        editor.appendChild(span)
        const zws = document.createTextNode('\u200B')
        editor.appendChild(zws)
      }
    } else {
      editor.appendChild(span)
      const zws = document.createTextNode('\u200B')
      editor.appendChild(zws)
    }
    
    editor.focus()
    onChange?.(parseContent())
  }, [onChange, parseContent, cancelMention])

  const insertImage = useCallback((file: File | null, url: string) => {
    const editor = editorRef.current
    if (!editor) return
    
    cancelMention()
    
    const span = document.createElement('span')
    span.contentEditable = 'false'
    span.dataset.type = 'image'
    span.dataset.imageUrl = url
    if (file) {
      ;(span as any).__file = file
    }
    span.className = 'inline-block align-middle mx-0.5 select-all'
    const img = document.createElement('img')
    img.src = url
    img.alt = '[图片]'
    img.referrerPolicy = 'no-referrer'
    img.className = 'h-16 max-w-[200px] rounded inline-block object-cover'
    img.draggable = false
    span.appendChild(img)
    
    const selection = window.getSelection()
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0)
      if (editor.contains(range.commonAncestorContainer)) {
        range.deleteContents()
        range.insertNode(span)
        
        // Firefox 兼容：在不可编辑元素后插入零宽空格，确保光标有落脚点
        const zws = document.createTextNode('\u200B')
        span.after(zws)
        
        range.setStartAfter(zws)
        range.setEndAfter(zws)
        selection.removeAllRanges()
        selection.addRange(range)
      } else {
        editor.appendChild(span)
        // Firefox 兼容：末尾也需要零宽空格
        const zws = document.createTextNode('\u200B')
        editor.appendChild(zws)
      }
    } else {
      editor.appendChild(span)
      const zws = document.createTextNode('\u200B')
      editor.appendChild(zws)
    }
    
    editor.focus()
    onChange?.(parseContent())
  }, [onChange, parseContent, cancelMention])

  const insertAt = useCallback((uid: string, uin: string, name: string) => {
    const editor = editorRef.current
    if (!editor) return
    
    // 从 @ 选择器选的要先删掉 @ 和查询文字
    if (mentionActive && mentionStartRef.current) {
      const { node, offset } = mentionStartRef.current
      const selection = window.getSelection()
      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0)
        const deleteRange = document.createRange()
        deleteRange.setStart(node, offset - 1) // 包含 @
        deleteRange.setEnd(range.startContainer, range.startOffset)
        deleteRange.deleteContents()
      }
    }
    
    cancelMention()
    
    const span = document.createElement('span')
    span.contentEditable = 'false'
    span.dataset.type = 'at'
    span.dataset.atUid = uid
    span.dataset.atUin = uin
    span.dataset.atName = name
    span.className = 'inline-block align-middle mx-0.5 px-1 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-300 text-sm rounded select-all'
    span.textContent = `@${name}`
    
    const selection = window.getSelection()
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0)
      if (editor.contains(range.commonAncestorContainer)) {
        range.deleteContents()
        range.insertNode(span)
        range.setStartAfter(span)
        range.setEndAfter(span)
        selection.removeAllRanges()
        selection.addRange(range)
      } else {
        editor.appendChild(span)
      }
    } else {
      editor.appendChild(span)
    }
    
    const space = document.createTextNode(' ')
    span.after(space)
    
    const newRange = document.createRange()
    newRange.setStartAfter(space)
    newRange.setEndAfter(space)
    selection?.removeAllRanges()
    selection?.addRange(newRange)
    
    editor.focus()
    onChange?.(parseContent())
  }, [mentionActive, onChange, parseContent, cancelMention])

  const clear = useCallback(() => {
    const editor = editorRef.current
    if (editor) {
      editor.innerHTML = ''
      cancelMention()
      onChange?.([])
    }
  }, [onChange, cancelMention])

  const focus = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.focus()
    const selection = window.getSelection()
    if (selection) {
      const range = document.createRange()
      range.selectNodeContents(editor)
      range.collapse(false) // false = 折叠到末尾
      selection.removeAllRanges()
      selection.addRange(range)
    }
  }, [])

  useImperativeHandle(ref, () => ({
    focus,
    clear,
    insertFace,
    insertText,
    insertImage,
    insertAt,
    getContent: parseContent,
    isEmpty,
    cancelMention
  }), [focus, clear, insertFace, insertText, insertImage, insertAt, parseContent, isEmpty, cancelMention])

  // 兼容 Android 软键盘回车（部分输入法 keydown 为 Unidentified/229，仅通过 beforeinput insertParagraph 触发）
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    const handleBeforeInput = (e: InputEvent) => {
      if (
        e.inputType === 'insertParagraph' &&
        !lastKeyShiftRef.current &&
        !isComposingRef.current &&
        !e.isComposing &&
        !mentionActiveRef.current
      ) {
        e.preventDefault()
        const now = performance.now()
        if (now - lastEnterSentAtRef.current > 100) {
          lastEnterSentAtRef.current = now
          onEnterRef.current?.()
        }
      }
    }
    editor.addEventListener('beforeinput', handleBeforeInput)
    return () => editor.removeEventListener('beforeinput', handleBeforeInput)
  }, [])

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    lastKeyShiftRef.current = e.shiftKey
    // 如果在 @ 模式中，让 MentionPicker 处理方向键和回车
    if (mentionActive) {
      if (['ArrowUp', 'ArrowDown', 'Enter', 'Tab'].includes(e.key)) {
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        cancelMention()
        return
      }
    }
    
    const isEnter = e.key === 'Enter' || e.keyCode === 13
    if (isEnter && !e.shiftKey && !isComposingRef.current && !e.nativeEvent.isComposing && !mentionActive) {
      e.preventDefault()
      lastEnterSentAtRef.current = performance.now()
      onEnter?.()
    }
  }, [onEnter, mentionActive, cancelMention])

  const handleKeyUp = useCallback((e: React.KeyboardEvent) => {
    lastKeyShiftRef.current = e.shiftKey
  }, [])

  const handleInput = useCallback(() => {
    checkMention()
    onChange?.(parseContent())
  }, [onChange, parseContent, checkMention])

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (items) {
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          e.preventDefault()
          onPaste?.(e)
          return
        }
      }
    }
    
    e.preventDefault()
    const text = e.clipboardData?.getData('text/plain')
    if (text) {
      document.execCommand('insertText', false, text)
      return
    }
    const htmlImgs = extractImageUrlsFromHtml(e.clipboardData?.getData('text/html') || '')
    for (const src of htmlImgs) {
      const faceId = extractFaceIdFromUrl(src)
      if (faceId !== null) {
        insertFace(faceId)
      } else {
        const normalized = normalizeImageUrl(src)
        if (normalized) insertImage(null, normalized)
      }
    }
  }, [onPaste, insertFace, insertImage])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (disabled) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    setIsDragOver(true)
  }, [disabled])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
    setIsDragOver(false)
  }, [])

  const handleDrop = useCallback((e: React.DragEvent) => {
    setIsDragOver(false)
    if (disabled) return
    e.preventDefault()
    e.stopPropagation()

    const items = extractDroppedItems(e.dataTransfer)
    if (items.length === 0) return

    const editor = editorRef.current
    if (editor) {
      const doc = document as Document & {
        caretRangeFromPoint?: (x: number, y: number) => Range | null
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
      }
      let dropRange: Range | null = null
      if (typeof doc.caretRangeFromPoint === 'function') {
        dropRange = doc.caretRangeFromPoint(e.clientX, e.clientY)
      } else if (typeof doc.caretPositionFromPoint === 'function') {
        const pos = doc.caretPositionFromPoint(e.clientX, e.clientY)
        if (pos) {
          dropRange = document.createRange()
          dropRange.setStart(pos.offsetNode, pos.offset)
          dropRange.collapse(true)
        }
      }
      if (dropRange && editor.contains(dropRange.commonAncestorContainer)) {
        const selection = window.getSelection()
        if (selection) {
          selection.removeAllRanges()
          selection.addRange(dropRange)
        }
      }
    }

    for (const item of items) {
      if (item.type === 'face') {
        insertFace(item.faceId)
      } else if (item.type === 'image-url') {
        insertImage(null, item.url)
      } else if (item.type === 'image-file') {
        if (onImageFileDrop) {
          onImageFileDrop(item.file)
        } else {
          insertImage(item.file, URL.createObjectURL(item.file))
        }
      } else if (item.type === 'text') {
        insertText(item.text)
      }
    }
  }, [disabled, insertFace, insertImage, insertText, onImageFileDrop])

  const handleClick = useCallback(() => {
    setTimeout(checkMention, 0)
  }, [checkMention])

  // 延迟取消, 给点击选择器留时间
  const handleBlur = useCallback(() => {
    setTimeout(() => {
      if (mentionActive) {
        cancelMention()
      }
    }, 200)
  }, [mentionActive, cancelMention])

  return (
    <div
      className={`relative transition-shadow ${isDragOver ? 'ring-2 ring-inset ring-pink-500/60 bg-pink-500/5' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div
        ref={editorRef}
        contentEditable={!disabled}
        enterKeyHint="send"
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onInput={handleInput}
        onPaste={handlePaste}
        onClick={handleClick}
        onBlur={handleBlur}
        onScroll={(e) => markScrolling(e.currentTarget)}
        onCompositionStart={() => { isComposingRef.current = true }}
        onCompositionEnd={() => { isComposingRef.current = false; handleInput() }}
        className={`min-h-[36px] max-h-[120px] overflow-y-auto px-3 py-2 outline-none text-theme whitespace-pre-wrap break-words webqq-scroll ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        style={{ wordBreak: 'break-word' }}
        data-placeholder={placeholder}
        suppressContentEditableWarning
      />
      <style>{`
        [data-placeholder]:empty:before {
          content: attr(data-placeholder);
          color: var(--theme-hint, #9ca3af);
          pointer-events: none;
        }
      `}</style>
    </div>
  )
})

RichInput.displayName = 'RichInput'
export default RichInput
