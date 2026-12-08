import type React from 'react'
import { useCallback, useEffect, useRef } from 'react'

export interface LongPressPoint {
  clientX: number
  clientY: number
}

interface UseLongPressOptions {
  onLongPress: (point: LongPressPoint, target: EventTarget | null) => void
  delay?: number
  moveThreshold?: number
  disabled?: boolean
}

/**
 * 移动端长按触发自定义右键菜单（兼容 iOS Safari 不触发 contextmenu 的场景）。
 * 手指移动超过阈值立即取消，不影响列表滚动；触发后短暂拦截紧随其后的 click / 原生 contextmenu，避免误点或重复弹出。
 */
export function useLongPress({
  onLongPress,
  delay = 480,
  moveThreshold = 10,
  disabled = false,
}: UseLongPressOptions) {
  const timerRef = useRef<number | null>(null)
  const startRef = useRef<{ x: number; y: number } | null>(null)
  const triggeredAtRef = useRef(0)
  const callbackRef = useRef(onLongPress)
  callbackRef.current = onLongPress

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    startRef.current = null
  }, [])

  useEffect(() => cancel, [cancel])

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    if (disabled || e.touches.length !== 1) {
      cancel()
      return
    }
    const touch = e.touches[0]
    if (!touch) return
    const point = { clientX: touch.clientX, clientY: touch.clientY }
    const target = e.currentTarget
    startRef.current = { x: touch.clientX, y: touch.clientY }
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      startRef.current = null
      triggeredAtRef.current = Date.now()
      callbackRef.current(point, target)
    }, delay)
  }, [disabled, delay, cancel])

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    const start = startRef.current
    if (!start || e.touches.length !== 1) {
      cancel()
      return
    }
    const touch = e.touches[0]
    if (!touch) return
    if (
      Math.abs(touch.clientX - start.x) > moveThreshold
      || Math.abs(touch.clientY - start.y) > moveThreshold
    ) {
      cancel()
    }
  }, [moveThreshold, cancel])

  const wasRecentlyTriggered = useCallback(() => Date.now() - triggeredAtRef.current < 500, [])

  return {
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd: cancel,
      onTouchCancel: cancel,
    },
    wasRecentlyTriggered,
    cancel,
  }
}
