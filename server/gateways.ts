// Penyambung setiap cara bayar. Setiap satu tahu tiga perkara: buka bayaran, sahkan callback yang ditandatangani, dan tanya status terus kepada penyedia.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { WaError } from './wa.ts'
import { signed } from './webhooks.ts'

export type Kind = 'billplz' | 'bayarcash' | 'senangpay' | 'securepay' | 'bank' | 'link'
export type Bill = { ref: string; amount: number; title: string; name: string; email: string; phone?: string; gateway_ref: string | null }
export type Said = { ref?: string; gateway_ref?: string; paid: boolean; failed: boolean; amount: number | null; id?: string }
export type Go = { url?: string; form?: { action: string; fields: Record<string, string> }; gateway_ref?: string }
export type Req = { raw: string; header: (n: string) => string | undefined; path: string }
export type Call = (url: string, init: RequestInit) => Promise<Response>
type Conf = Record<string, string>
type Ctx = { conf: Conf; sandbox: boolean; call: Call; base: string }
type Gate = { fields: string[]; need: string[]; min: number; check?: (x: Ctx) => Promise<void>; open?: (x: Ctx, b: Bill) => Promise<Go>; said?: (x: Pick<Ctx, 'conf'>, r: Req) => Said | null; ask?: (x: Ctx, b: Bill) => Promise<Said | null> }

const mac = (key: string, s: string) => createHmac('sha256', key).update(s, 'utf8')
export const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }
const money = (sen: number) => (sen / 100).toFixed(2)
// Terima nombor atau teks ringgit. Apa-apa yang bukan jumlah tepat dua titik perpuluhan dianggap tidak diketahui.
export const sen = (v: unknown) => { const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''; return /^\d{1,9}(\.\d{1,2}0*)?$/.test(s) ? Math.round(Number(s) * 100) : null }
const form = (raw: string) => [...new URLSearchParams(raw)], json = (raw: string): any => { try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null } catch { return null } }
const basic = (u: string, p = '') => 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64')
const web = (u: unknown) => typeof u === 'string' && /^https:\/\//.test(u) ? u : null

async function ask(x: Ctx, name: string, url: string, init: RequestInit) {
  let r: Response
  try { r = await x.call(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(15_000) }) } catch { throw new WaError('later', 'Penyedia bayaran tidak dapat dihubungi sekarang. Cuba sekali lagi.') }
  const j = json(await r.text().catch(() => ''))
  if (r.status === 401 || r.status === 403) throw new WaError('off', 'Kunci penyedia bayaran ini tidak diterima. Semak semula kunci dan mod ujian.')
  if (r.status === 404) throw new WaError('gone', 'Penyedia bayaran tidak menjumpai rekod ini')
  if (!r.ok || !j) { console.error(`${name} answered ${r.status}`); throw new WaError(r.status >= 500 || r.status === 429 ? 'later' : 'no', r.status >= 500 || r.status === 429 ? 'Penyedia bayaran tidak dapat dihubungi sekarang. Cuba sekali lagi.' : 'Penyedia bayaran menolak permintaan ini') }
  return j
}
const hook = (x: Ctx, k: Kind) => `${x.base}/api/pay/${k}`, back = (x: Ctx, k: Kind, b: Bill) => `${x.base}/api/pay/${k}/back?b=${b.ref}`

// Billplz: X Signature. Setiap pasangan disambung menjadi kunci+nilai, disusun, kemudian digabung dengan |.
const bp = (x: Ctx) => x.sandbox ? 'https://www.billplz-sandbox.com/api/' : 'https://www.billplz.com/api/'
export const billplzSign = (key: string, all: [string, string][]) => mac(key, all.filter(([k]) => k !== 'x_signature').map(([k, v]) => k + v).sort((a, b) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0 }).join('|')).digest('hex')

// Bayarcash: nilai disusun mengikut nama medan. Medan kosong tetap memegang tempatnya.
const bc = (x: Ctx) => x.sandbox ? 'https://api.console.bayarcash-sandbox.com/v3/' : 'https://api.console.bayar.cash/v3/'
const BC = ['record_type', 'transaction_id', 'exchange_reference_number', 'exchange_transaction_id', 'order_number', 'currency', 'amount', 'payer_name', 'payer_email', 'payer_bank_name', 'status', 'status_description', 'datetime']
export const byName = (key: string, o: Record<string, string>) => mac(key, Object.keys(o).sort().map(k => o[k] ?? '').join('|')).digest('hex')

// senangPay kini berjalan di atas DOKU: badan JSON ditandatangani bersama laluan dan masa.
const dk = (x: Ctx) => x.sandbox ? 'https://api-sandbox.doku.com' : 'https://api.doku.com'
export const dokuSign = (secret: string, client: string, at: string, path: string, body?: string) => 'HMACSHA256=' + mac(secret, [client, at, path, ...(body === undefined ? [] : [createHash('sha256').update(body, 'utf8').digest('base64')])].join('\n')).digest('base64')
const doku = (x: Ctx, method: string, path: string, body?: string) => { const at = new Date().toISOString().replace(/\.\d+Z$/, 'Z'); return ask(x, 'senangPay', dk(x) + path, { method, body, headers: { accept: 'application/json', authorization: basic(x.conf.api), 'client-id': x.conf.client, 'request-timestamp': at, 'api-version': 'arabica.2025-12-01', signature: dokuSign(x.conf.secret, x.conf.client, at, path, body), ...(body ? { 'content-type': 'application/json' } : {}) } }) }

const sp = (x: Ctx) => x.sandbox ? 'https://sandbox.securepay.my/api/v1/' : 'https://securepay.my/api/v1/'

export const GATES: Record<Kind, Gate> = {
  billplz: {
    fields: ['key', 'sign', 'collection'], need: ['key', 'sign', 'collection'], min: 100,
    check: async x => { await ask(x, 'Billplz', bp(x) + 'v3/collections/' + encodeURIComponent(x.conf.collection), { headers: { authorization: basic(x.conf.key) } }) },
    open: async (x, b) => {
      const j = await ask(x, 'Billplz', bp(x) + 'v3/bills', { method: 'POST', headers: { authorization: basic(x.conf.key), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ collection_id: x.conf.collection, email: b.email, name: b.name, amount: String(b.amount), description: b.title.slice(0, 200), callback_url: hook(x, 'billplz'), redirect_url: back(x, 'billplz', b), reference_1_label: 'Selaras', reference_1: b.ref }).toString() })
      if (typeof j.id !== 'string' || !web(j.url)) throw new WaError('no', 'Penyedia bayaran menolak permintaan ini'); return { url: j.url, gateway_ref: j.id }
    },
    said: (x, r) => { const all = form(r.raw), o = Object.fromEntries(all); return !o.id || !same(billplzSign(x.conf.sign, all), o.x_signature ?? '') ? null : { gateway_ref: o.id, paid: o.paid === 'true' && o.state === 'paid', failed: o.paid === 'false', amount: /^\d+$/.test(o.paid_amount ?? '') ? +o.paid_amount : null, id: o.transaction_id || o.id } },
    ask: async (x, b) => { const j = await ask(x, 'Billplz', bp(x) + 'v3/bills/' + encodeURIComponent(b.gateway_ref!), { headers: { authorization: basic(x.conf.key) } }); return { gateway_ref: j.id, paid: j.paid === true && j.state === 'paid', failed: j.state === 'deleted', amount: Number.isInteger(j.paid_amount) ? j.paid_amount : null, id: j.id } },
  },
  bayarcash: {
    fields: ['token', 'secret', 'portal'], need: ['token', 'secret', 'portal'], min: 100,
    check: async x => { const j = await ask(x, 'Bayarcash', bc(x) + 'portals?per_page=100&portal_key=' + encodeURIComponent(x.conf.portal), { headers: { accept: 'application/json', authorization: 'Bearer ' + x.conf.token } }); if (Array.isArray(j.data) && !j.data.some((p: any) => p.portal_key === x.conf.portal)) throw new WaError('no', 'Portal key ini tiada dalam akaun Bayarcash anda') },
    open: async (x, b) => {
      const o = { order_number: b.ref, amount: money(b.amount), payer_name: b.name.slice(0, 150), payer_email: b.email }, tel = b.phone ? { payer_telephone_number: b.phone } : {}
      const j = await ask(x, 'Bayarcash', bc(x) + 'payment-intents', { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', authorization: 'Bearer ' + x.conf.token, 'idempotency-key': b.ref }, body: JSON.stringify({ portal_key: x.conf.portal, ...o, ...tel, return_url: back(x, 'bayarcash', b), callback_url: hook(x, 'bayarcash'), checksum: byName(x.conf.secret, { ...o, payment_channel: '' }) }) })
      if (typeof j.id !== 'string' || !web(j.url)) throw new WaError('no', 'Penyedia bayaran menolak permintaan ini'); return { url: j.url, gateway_ref: j.id }
    },
    said: (x, r) => { const o = Object.fromEntries(form(r.raw)); return !o.order_number || o.record_type !== 'transaction' || !same(byName(x.conf.secret, Object.fromEntries(BC.map(k => [k, o[k] ?? '']))), o.checksum ?? '') ? null : { ref: o.order_number, paid: o.status === '3' && o.currency === 'MYR', failed: ['2', '4', '5'].includes(o.status), amount: sen(o.amount), id: o.transaction_id } },
    ask: async (x, b) => { const j = await ask(x, 'Bayarcash', bc(x) + 'payment-intents/' + encodeURIComponent(b.gateway_ref!), { headers: { accept: 'application/json', authorization: 'Bearer ' + x.conf.token } }), won = (j.attempts ?? []).find((a: any) => Number(a.status) === 3); return { ref: j.order_number, paid: j.status === 'paid', failed: false, amount: sen(j.amount), id: won?.transaction_id ?? j.id } },
  },
  senangpay: {
    fields: ['client', 'secret', 'api'], need: ['client', 'secret', 'api'], min: 200,
    // Tiada alamat khas untuk menyemak kunci, jadi kita tanya rekod yang memang tidak wujud.
    check: async x => { try { await doku(x, 'GET', '/v3/checkouts/selaras-semak') } catch (e) { if (!(e instanceof WaError) || !['gone', 'no'].includes(e.how)) throw e } },
    open: async (x, b) => {
      const body = JSON.stringify({ id: b.ref, order: { amount: b.amount / 100, invoice_number: b.ref, currency: 'MYR', line_items: [{ name: b.title.slice(0, 100), quantity: 1, price: b.amount / 100 }], expired_at: new Date(Date.now() + DAY1).toISOString().replace(/\.\d+Z$/, 'Z') }, checkout_experience: { callback_url: back(x, 'senangpay', b) }, customer: { name: b.name.slice(0, 100), email: b.email.slice(0, 128) } })
      const j = await doku(x, 'POST', '/v3/checkouts', body); if (j.id !== b.ref || !web(j.payment?.checkout_url)) throw new WaError('no', 'Penyedia bayaran menolak permintaan ini'); return { url: j.payment.checkout_url, gateway_ref: b.ref }
    },
    said: (x, r) => {
      const id = r.header('client-id') ?? '', at = r.header('request-timestamp') ?? ''
      if (id !== x.conf.client || !at || !same(dokuSign(x.conf.secret, id, at, r.path, r.raw), r.header('signature') ?? '')) return null
      const j = json(r.raw), s = j?.payment?.status; return !j?.id || !j.order || !s ? null : { ref: String(j.id), paid: s === 'SUCCESS' && j.order.currency === 'MYR', failed: s === 'FAILED' || s === 'EXPIRED', amount: sen(j.payment.amount ?? j.order.amount), id: String(j.id) }
    },
    ask: async (x, b) => { const j = await doku(x, 'GET', '/v3/checkouts/' + b.ref), o = j.order?.status, s = j.payment?.status; return { ref: j.id, paid: o === 'PAID' && s === 'SUCCESS' && j.order.currency === 'MYR', failed: o === 'EXPIRED' || s === 'FAILED' || s === 'EXPIRED', amount: sen(j.payment?.amount ?? j.order?.amount), id: j.id } },
  },
  securepay: {
    fields: ['uid', 'token', 'sum'], need: ['uid', 'token', 'sum'], min: 100,
    check: async x => { const j = await ask(x, 'SecurePay', sp(x) + 'merchants/validate', { method: 'POST', headers: { authorization: basic(x.conf.uid, x.conf.token), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ checksum_token: x.conf.sum }).toString() }); if (j.credential !== true) throw new WaError('off', 'Kunci penyedia bayaran ini tidak diterima. Semak semula kunci dan mod ujian.') },
    // SecurePay menerima borang terus daripada browser pembayar.
    open: async (x, b) => {
      const f = { buyer_email: b.email, buyer_name: b.name, buyer_phone: b.phone ?? '', callback_url: hook(x, 'securepay'), order_number: b.ref, product_description: b.title, redirect_url: back(x, 'securepay', b), transaction_amount: money(b.amount) }
      return { form: { action: sp(x) + 'payments', fields: { ...f, redirect_post: 'true', token: x.conf.token, checksum: mac(x.conf.sum, [...Object.values(f), x.conf.uid].join('|')).digest('hex') } }, gateway_ref: b.ref }
    },
    said: (x, r) => { const o = Object.fromEntries(form(r.raw)), { checksum, ...rest } = o; return !o.order_number || !same(byName(x.conf.sum, rest), checksum ?? '') ? null : { ref: o.order_number, paid: o.payment_status === 'true' && (o.fpx_debit_auth_code ?? '00') === '00' && (o.currency ?? 'MYR') === 'MYR', failed: o.payment_status === 'false' && o.fpx_debit_auth_code !== '99', amount: sen(o.transaction_amount_received) ?? sen(o.transaction_amount ?? o.amount), id: o.merchant_reference_number || o.exchange_number || o.payment_id } },
    ask: async (x, b) => { const j = await ask(x, 'SecurePay', sp(x) + 'payments/status/' + b.ref, { headers: { accept: 'application/json', authorization: basic(x.conf.uid, x.conf.token) } }); return { ref: j.order_number, paid: String(j.payment_status) === 'true' && (j.currency ?? 'MYR') === 'MYR', failed: false, amount: sen(j.transaction_amount_received) ?? sen(j.transaction_amount), id: j.merchant_reference_number || j.exchange_number } },
  },
  bank: { fields: ['bank', 'account', 'holder', 'note'], need: ['bank', 'account', 'holder'], min: 1 },
  link: {
    fields: ['label', 'url', 'secret'], need: ['label', 'url'], min: 1,
    check: async x => { if (!web(x.conf.url) || !URL.canParse(fill(x.conf.url, { ref: 'x', amount: 1, title: '', name: '', email: '', gateway_ref: null }))) throw new WaError('no', 'Link bayaran mesti bermula dengan https://') },
    open: async (x, b) => ({ url: fill(x.conf.url, b) }),
    // Tandatangan sama seperti webhook Selaras sendiri (Standard Webhooks).
    said: (x, r) => {
      const id = r.header('webhook-id') ?? '', at = +(r.header('webhook-timestamp') ?? 0)
      if (!x.conf.secret || !id || !(Math.abs(Date.now() / 1000 - at) < 300) || !(r.header('webhook-signature') ?? '').split(' ').some(s => same(signed(x.conf.secret, id, at, r.raw), s))) return null
      const j = json(r.raw); return !j?.ref ? null : { ref: String(j.ref), paid: j.status === 'paid', failed: j.status === 'failed', amount: sen(j.amount), id: j.id ? String(j.id).slice(0, 100) : id }
    },
  },
}
const DAY1 = 864e5
const fill = (url: string, b: Bill) => url.replace(/\{(ref|amount|email|name)\}/g, (_, k) => encodeURIComponent(k === 'amount' ? money(b.amount) : (b as any)[k]))
