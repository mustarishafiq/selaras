// Pemasangan di phone, notification dan service worker.
import { useSyncExternalStore } from 'react'
import { lang, T, TS } from './i18n.ts'
import { api, qc, toast } from './lib.ts'

const ua = navigator.userAgent, nav = navigator as any
export const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua), handy = ios || android
export const installed = matchMedia('(display-mode: standalone)').matches || nav.standalone === true
// Pelayar kecil dalam WhatsApp, Instagram dan sebagainya tidak boleh memasang aplikasi.
export const inside = /FBAN|FBAV|Instagram|Line\/|; wv\)/.test(ua)
const browser = /Edg/.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : 'Safari', os = /iPhone/.test(ua) ? 'iPhone' : ios ? 'iPad' : android ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Linux'
export const device = `${os}, ${browser}`
const can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

// Keadaan kecil yang dikongsi antara Home, Akaun dan helaian pemasangan.
let ask: any = null, fresh: ServiceWorker | null = null, online = navigator.onLine, tick = 0
const subs = new Set<() => void>(), ping = () => { tick++; subs.forEach(f => f()) }
export const usePhone = () => { useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => tick); return { prompt: !!ask, update: !!fresh, online, state: state() } }
// off: boleh dihidupkan; ios: perlu dipasang dahulu; no: disekat dalam tetapan; none: tidak disokong
const state = (): 'on' | 'off' | 'ios' | 'no' | 'none' => !can ? ios && !installed && isSecureContext ? 'ios' : 'none' : Notification.permission === 'denied' ? 'no' : Notification.permission === 'granted' ? 'on' : 'off'

export async function install() { if (!ask) return false; const a = ask; a.prompt(); const { outcome } = await a.userChoice; ask = null; ping(); return outcome === 'accepted' }
export const update = () => { fresh?.postMessage('guna') }

const mine = (id: number) => localStorage.getItem('push') === String(id)
async function join(id: number, hello: boolean) {
  const reg = await navigator.serviceWorker.ready, { key } = await api('GET', '/push'), same = (s: PushSubscription) => { const k = s.options.applicationServerKey; return !!k && btoa(String.fromCharCode(...new Uint8Array(k))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === key }
  let s = await reg.pushManager.getSubscription(); if (s && !same(s)) { await s.unsubscribe(); s = null }
  s ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); const { endpoint, keys } = s.toJSON()
  if ((await api('POST', '/push', { endpoint, keys, device, hello })).off) return forget(); localStorage.setItem('push', String(id))
}
export async function turnOn(id: number) {
  // Kebenaran mesti diminta terus daripada tekanan butang, sebelum apa-apa permintaan lain.
  const p = await Notification.requestPermission(); ping()
  if (p !== 'granted') { if (p === 'denied') toast(T('Notification disekat. Benarkan dalam tetapan pelayar dahulu.'), true); return false }
  try { await join(id, true); return true } catch (e: any) { toast(e.status ? TS(e.message) : T('Pelayar ini tidak dapat menghidupkan alert.'), true); await forget(); return false } finally { await qc.invalidateQueries({ queryKey: ['/push'] }) }
}
export async function forget() { localStorage.removeItem('push'); try { await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe() } catch {} }
// Selepas log masuk semula, sambung alert pada peranti yang memang pernah dihidupkan oleh orang yang sama.
export const resume = async (id: number) => { if (can && Notification.permission === 'granted' && mine(id)) await join(id, false).catch(() => {}) }

export async function badge(n: number) {
  try { await (n ? nav.setAppBadge?.(n) : nav.clearAppBadge?.()); if (!n && can) for (const x of await (await navigator.serviceWorker.getRegistration())?.getNotifications() ?? []) x.close() } catch {}
}
export function start() {
  if (lang === 'en') document.querySelector('link[rel=manifest]')?.setAttribute('href', '/en.webmanifest')
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; ping() }); addEventListener('appinstalled', () => { ask = null; ping() })
  addEventListener('online', () => { online = true; ping(); qc.invalidateQueries() }); addEventListener('offline', () => { online = false; ping() })
  // Tab lama selepas versi baru dipasang: fail lamanya sudah tiada, jadi muat semula sekali.
  addEventListener('vite:preloadError', e => { if (Date.now() - Number(sessionStorage.getItem('muat') ?? 0) > 30_000) { e.preventDefault(); sessionStorage.setItem('muat', String(Date.now())); location.reload() } })
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  let going = false; const had = !!navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && fresh && !going) { going = true; location.reload() } })
  navigator.serviceWorker.register('/sw.js').then(r => {
    const seen = (w: ServiceWorker | null) => { if (!w) return; const f = () => { if (w.state === 'installed' && navigator.serviceWorker.controller) { fresh = w; ping() } }; f(); w.addEventListener('statechange', f) }
    seen(r.waiting); r.addEventListener('updatefound', () => seen(r.installing)); let last = Date.now()
    addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 3600_000) { last = Date.now(); r.update().catch(() => {}) } })
  }).catch(e => console.warn('Service worker:', e))
}
