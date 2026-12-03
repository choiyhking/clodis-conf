// Hover hints that show at once. The browser's own tooltip (the `title` attribute) waits about a second and
// cannot be told not to, so the text is moved off `title` the first time the pointer reaches the element and
// drawn here instead, next to the pointer.
export function installTips() {
  const box = document.createElement('div')
  box.className = 'hint'
  box.setAttribute('role', 'tooltip')
  document.body.appendChild(box)
  let on: Element | null = null

  const hide = () => {
    on = null
    box.classList.remove('show')
  }

  // Is the element's text cut short (an ellipsis in a narrow column)? Then the hint is the only way to read it all
  const cut = (el: Element) => {
    for (let p: Element | null = el, i = 0; p && i < 4; p = p.parentElement, i++) {
      if (p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).overflowX !== 'visible') return true
    }
    return false
  }

  const textOf =(el: Element) => {
    const t = el.getAttribute('title')
    if (t !== null) {
      // Keep it readable to screen readers, which used the title as the element's name
      if (t && !el.getAttribute('aria-label') && !el.textContent?.trim()) el.setAttribute('aria-label', t)
      el.setAttribute('data-hint', t)
      el.removeAttribute('title')
    }
    return el.getAttribute('data-hint') ?? ''
  }

  document.addEventListener('mouseover', (e) => {
    const el = (e.target as Element | null)?.closest?.('[title], [data-hint]') ?? null
    if (el === on) return
    if (!el) return hide()
    const text = textOf(el)
    if (!text || (el.textContent?.includes(text) && !cut(el))) return hide() // nothing to add: the same words are already on screen in full
    on = el
    box.textContent = text
    box.classList.add('show')
    // Just below and right of the pointer, pulled back inside the window when it would not fit
    const { offsetWidth: w, offsetHeight: h } = box
    let x = e.clientX + 12
    let y = e.clientY + 18
    if (x + w > innerWidth - 8) x = Math.max(8, innerWidth - 8 - w)
    if (y + h > innerHeight - 8) y = Math.max(8, e.clientY - h - 10)
    box.style.left = `${x}px`
    box.style.top = `${y}px`
  })
  document.addEventListener('mouseleave', hide)
  document.addEventListener('mousedown', hide, true)
  document.addEventListener('keydown', hide, true)
  document.addEventListener('scroll', hide, true)
}
