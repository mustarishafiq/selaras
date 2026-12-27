// Semua pergerakan yang CSS sahaja tak boleh buat: benda yang keluar, dan kad yang berpindah tempat.
import { flushSync } from 'react-dom'
import type { AroundNavHandler } from 'wouter'

const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches || document.hidden
const EASE = 'cubic-bezier(.2,.8,.2,1)'

// React terus membuang elemen yang ditutup. Salinannya yang tak boleh disentuh tinggal sekejap untuk bergerak keluar.
function copy(el: HTMLElement) {
  const c = el.cloneNode(true) as HTMLElement, a = el.querySelectorAll<any>('input,select,textarea'), b = c.querySelectorAll<any>('input,select,textarea')
  a.forEach((x, n) => { if (x.type === 'file') return; b[n].value = x.value; b[n].checked = x.checked })
  for (const x of [c, ...c.querySelectorAll('[id],[data-f],[name]')]) for (const k of ['id', 'data-f', 'name']) x.removeAttribute(k)
  c.setAttribute('aria-hidden', 'true'); c.inert = true; c.classList.add('bye')
  return c
}
let last: { el: HTMLElement; at: number } | null = null
export function leave(el: HTMLElement | null) {
  if (!el || still() || !('popover' in el) || !(el.matches(':popover-open') || (el as HTMLDialogElement).open)) return
  const c = copy(el), col = getComputedStyle(el).getPropertyValue('--c'), at = [...el.querySelectorAll<HTMLElement>('*')].flatMap((x, n) => x.scrollTop || x.scrollLeft ? [[n, x.scrollTop, x.scrollLeft]] : [])
  c.removeAttribute('open'); c.popover = 'manual'; if (col) c.style.setProperty('--c', col)
  const show = () => { document.body.append(c); c.showPopover(); const all = c.querySelectorAll<HTMLElement>('*'); for (const [n, t, l] of at) { all[n].scrollTop = t; all[n].scrollLeft = l } }
  // Browser tak benarkan popover dibuka semasa satu lagi sedang ditutup, jadi menu tunggu bingkai seterusnya.
  if (el.localName === 'dialog') { show(); last = { el: c, at: performance.now() } } else requestAnimationFrame(show)
  setTimeout(() => c.remove(), 240)
}
// Dialog yang terus diganti dialog lain: tukar isinya sahaja, latar belakang tak berkelip.
export function swapped() { const y = !!last && performance.now() - last.at < 90; if (y) last!.el.remove(); last = null; return y }

// Tukar halaman: yang lama pudar keluar, yang baru masuk melalui CSS.
const page = (p: string) => p.split('?')[0].replace(/^(\/p\/\d+)\/.*/, '$1')
export const aroundNav: AroundNavHandler = (go, to, o) => {
  const from = location.pathname, path = to.split('?')[0], top = () => { if (page(from) !== page(path)) scrollTo(0, 0) }
  if (path === from || o?.replace) return go(to, o)
  if (!document.startViewTransition || still() || document.querySelector('dialog[open],.pop:popover-open')) { go(to, o); return top() }
  const h = document.documentElement; h.classList.add('vt'); h.classList.toggle('vt-tab', page(from) === page(path))
  const t = document.startViewTransition(() => { flushSync(() => go(to, o)); top() }), n = String(performance.now()); h.dataset.vt = n
  t.ready.catch(() => {}); t.finished.finally(() => { if (h.dataset.vt === n) { h.classList.remove('vt', 'vt-tab'); delete h.dataset.vt } })
}

// Kad dan baris kerja bergerak ke tempat barunya, bukannya melompat. Pemerhati berjalan sebelum skrin dilukis.
type Spot = { el: HTMLElement; x: number; y: number; w: number; h: number; box: HTMLElement | null }
export function glide(main: HTMLElement) {
  let was = new Map<string, Spot>(), path = '', wide = 0
  const run = new WeakMap<Element, Animation>(), drag = { id: '', dx: 0, dy: 0, x: 0, y: 0, at: 0 }
  const spot = (el: HTMLElement): Spot => { let x = 0, y = 0; for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) { x += e.offsetLeft; y += e.offsetTop } return { el, x, y, w: el.offsetWidth, h: el.offsetHeight, box: el.closest<HTMLElement>('.board') } }
  const seen = (s: Spot) => { const x = s.x - scrollX - (s.box?.scrollLeft ?? 0), y = s.y - scrollY; return { x, y, ok: y + s.h > 0 && y < innerHeight && x + s.w > 0 && x < innerWidth } }
  const look = () => {
    const els = main.querySelectorAll<HTMLElement>('[data-f]'); if (!els.length && !was.size) return
    const now = new Map<string, Spot>(), same = path === location.pathname && wide === innerWidth && !still()
    if (els.length <= 400) els.forEach(e => { let k = e.dataset.f!; while (now.has(k)) k += '+'; now.set(k, spot(e)) })
    const old = was; was = now; path = location.pathname; wide = innerWidth
    if (!same || !old.size || !now.size || ![...now.keys()].some(k => old.has(k))) return
    for (const [k, s] of now) {
      const o = old.get(k), v = seen(s)
      if (!o) { if (v.ok) s.el.animate([{ opacity: 0, scale: .96 }, {}], { duration: 220, easing: EASE }); continue }
      let dx = o.x - s.x, dy = o.y - s.y
      if (k === drag.id && performance.now() - drag.at < 4000 && (dx || dy)) { dx = drag.x - drag.dx - v.x; dy = drag.y - drag.dy - v.y; drag.id = '' }
      if ((!dx && !dy) || (!v.ok && !seen(o).ok)) continue
      const r = run.get(o.el); if (r?.playState === 'running') { const m = new DOMMatrix(getComputedStyle(o.el).transform); dx += m.e; dy += m.f }
      r?.cancel(); run.set(s.el, s.el.animate([{ transform: `translate(${dx}px,${dy}px)`, zIndex: dx ? 3 : 1 }, { transform: 'none', zIndex: dx ? 3 : 1 }], { duration: 260, easing: EASE }))
    }
    let n = 0
    for (const [k, o] of old) {
      const v = seen(o); if (now.has(k) || !v.ok || ++n > 8) continue
      const c = copy(o.el); c.classList.add('bye-row'); Object.assign(c.style, { left: v.x + 'px', top: v.y + 'px', width: o.w + 'px', height: o.h + 'px' })
      document.body.append(c); setTimeout(() => c.remove(), 180)
    }
  }
  const grab = (e: DragEvent) => { const t = e.target as HTMLElement, el = t.closest?.<HTMLElement>('[data-f]') ?? t.querySelector?.<HTMLElement>('[data-f]'); if (!el) return; const r = el.getBoundingClientRect(); Object.assign(drag, { id: el.dataset.f, dx: e.clientX - r.left, dy: e.clientY - r.top, at: 0 }) }
  const drop = (e: DragEvent) => Object.assign(drag, { x: e.clientX, y: e.clientY, at: performance.now() })
  const mo = new MutationObserver(look); mo.observe(main, { childList: true, subtree: true }); main.addEventListener('dragstart', grab); main.addEventListener('drop', drop, true); look()
  return () => { mo.disconnect(); main.removeEventListener('dragstart', grab); main.removeEventListener('drop', drop, true) }
}
