// Service worker Selaras. __V__ dan __FILES__ diisi semasa build (lihat vite.config.ts).
// Hanya rangka aplikasi disimpan pada peranti. Data kerja daripada /api tidak pernah disimpan.
const NAME = 'selaras-__V__', FILES = __FILES__
const safari = /^((?!chrome|chromium|android|crios|fxios).)*safari/i.test(navigator.userAgent)

self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))))
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('selaras-') && k !== NAME) await caches.delete(k); await self.clients.claim() })()))
self.addEventListener('message', e => { if (e.data === 'guna') self.skipWaiting() })
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return
  // Halaman sentiasa dari server dahulu. Salinan hanya digunakan bila tiada internet.
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(async () => await caches.match('/') ?? Response.error()))
  else if (FILES.includes(u.pathname)) e.respondWith(caches.match(u.pathname).then(r => r ?? fetch(e.request)))
})

self.addEventListener('push', e => e.waitUntil((async () => {
  let d = {}; try { d = e.data.json() } catch {}
  const wins = await self.clients.matchAll({ type: 'window' }); for (const w of wins) w.postMessage({ alert: true })
  // Orang itu sedang melihat Selaras, jadi loceng sudah cukup. Safari mewajibkan setiap push dipaparkan.
  if (safari || d.tag === 'uji' || !wins.some(w => w.focused)) await self.registration.showNotification(d.title ?? 'Selaras', { body: d.body ?? '', icon: '/icon-192.png', badge: '/badge.png', tag: d.tag ?? 'selaras', renotify: true, data: { url: d.url ?? '/' } })
  // Angka pada ikon datang terakhir, supaya masalah padanya tidak menghalang notification.
  if (typeof d.n === 'number') await navigator.setAppBadge?.(d.n).catch(() => {})
})()))
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(buka(new URL(e.notification.data?.url ?? '/', location.origin))) })
async function buka(u) {
  const to = u.origin === location.origin ? u.pathname + u.search : '/', wins = await self.clients.matchAll({ type: 'window' }), w = wins.find(x => x.focused) ?? wins[0]
  if (!w) return self.clients.openWindow(to)
  await w.focus().catch(() => {})
  // Tetingkap yang terbuka diminta membuka kerja itu sendiri, supaya borang yang sedang diisi tidak hilang.
  const heard = await new Promise(ok => { const c = new MessageChannel(); c.port1.onmessage = () => ok(true); setTimeout(ok, 1500, false); w.postMessage({ buka: to }, [c.port2]) })
  if (!heard) await w.navigate(to).catch(() => self.clients.openWindow(to))
}
// Pelayar kadangkala menukar alamat langganan sendiri.
self.addEventListener('pushsubscriptionchange', e => e.waitUntil((async () => {
  const r = await fetch('/api/push'); if (!r.ok) return
  const { key, devices } = await r.json(), here = devices.find(d => d.here); if (!here) return
  const s = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), { endpoint, keys } = s.toJSON()
  await fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint, keys, device: here.device }) })
})().catch(() => {})))
