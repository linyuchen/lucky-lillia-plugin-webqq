const scrollTimers = new WeakMap<HTMLElement, number>()

/** 桌面端滚动时临时显示细滚动条，停止滚动后自动隐藏；移动端样式表已彻底隐藏 */
export function markScrolling(el: HTMLElement | null): void {
  if (!el) return
  el.classList.add('is-scrolling')
  const prev = scrollTimers.get(el)
  if (prev !== undefined) window.clearTimeout(prev)
  const timer = window.setTimeout(() => {
    el.classList.remove('is-scrolling')
    scrollTimers.delete(el)
  }, 700)
  scrollTimers.set(el, timer)
}
