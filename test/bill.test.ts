import test from 'node:test'
import assert from 'node:assert/strict'
import { addMonths, extend, modStart, nextTerm, stateOf } from '../shared/bill.ts'
import { billplzSign, byName, dokuSign, GATES, sen } from '../server/gateways.ts'
import { signed } from '../server/webhooks.ts'

const at = (s: string) => Date.parse(s + 'T00:00:00Z'), day = (n: number) => new Date(n).toISOString().slice(0, 10)
test('Tempoh pelan: sambung, tukar dan tamat', () => {
  assert.equal(day(addMonths(at('2027-01-31'), 1)), '2027-02-28'); assert.equal(day(addMonths(at('2028-02-29'), 12)), '2029-02-28')
  const now = at('2027-03-01'), first = nextTerm({ plan_id: null, until: null, rate: 0 }, 2, 5900, 'month', now)
  assert.equal(day(first.until), '2027-04-01'); assert.equal(first.extra, 0)
  // Sambung awal tidak membuang hari yang tinggal.
  assert.equal(day(nextTerm({ plan_id: 2, until: at('2027-03-20'), rate: 190 }, 2, 5900, 'month', now).until), '2027-04-20')
  // Sambung dalam tempoh ihsan bermula dari tarikh lama, tetapi selepas itu bermula hari ini.
  assert.equal(day(nextTerm({ plan_id: 2, until: at('2027-02-25'), rate: 190 }, 2, 5900, 'month', now).until), '2027-03-25')
  assert.equal(day(nextTerm({ plan_id: 2, until: at('2027-02-01'), rate: 190 }, 2, 5900, 'month', now).until), '2027-04-01')
  // Naik taraf: baki RM310 (31 hari x RM10) pada harga RM20 sehari menjadi 15 hari tambahan.
  const up = nextTerm({ plan_id: 2, until: at('2027-04-01'), rate: 1000 }, 3, 62000, 'month', now); assert.equal(up.extra, 15); assert.equal(day(up.until), '2027-04-16')
  assert.ok(Math.abs(up.rate * 46 - (62000 + 31000)) < 1, 'nilai yang dibayar kekal')
  // Baki modul yang kini termasuk dalam pelan turut menjadi hari tambahan, termasuk semasa menyambung pelan yang sama.
  assert.equal(nextTerm({ plan_id: null, until: null, rate: 0 }, 3, 62000, 'month', now, 20000).extra, 10); assert.equal(nextTerm({ plan_id: 3, until: at('2027-03-20'), rate: 2000 }, 3, 62000, 'month', now, 20000).extra, 10)
  const pl = { mods: ['time'], state: 'ok', until: at('2027-03-20'), rate: 100 }; assert.equal(modStart(pl, 'time', now), null); assert.equal(modStart(pl, 'api', now), now); assert.equal(modStart({ ...pl, rate: 0 }, 'time', now), pl.until)
  const ex = extend({ until: now + 10 * 864e5, rate: 200 }, 10, now); assert.equal(ex.until, now + 20 * 864e5); assert.equal(ex.rate, 100); assert.deepEqual(extend({ until: now - 5 * 864e5, rate: 200 }, 7, now), { until: now + 7 * 864e5, rate: 0 })
  assert.deepEqual([null, now + 1, now - 1, now - 8 * 864e5].map(u => stateOf(u, now)), ['free', 'ok', 'grace', 'ended'])
})
test('Tandatangan gateway sama dengan contoh rasmi', () => {
  const o = { id: 'zq0tm2wc', collection_id: 'yhx5t1pp', paid: 'true', state: 'paid', amount: '100', paid_amount: '100', due_at: '2018-9-27', email: 'tester@test.com', mobile: '', name: 'TESTER', url: 'http://www.billplz-sandbox.com/bills/zq0tm2wc', paid_at: '2018-09-27 15:15:09 +0800' }, sign = 'S-s7b4yWpp9h7rrkNM1i3Z_g'
  const good = '0fe0a20b8d557eeae570377783d062a3816a9ea80f368860bacfa7ec3ca4d00e'; assert.equal(billplzSign(sign, Object.entries(o)), good)
  const say = (f: object) => GATES.billplz.said!({ conf: { sign } }, { raw: new URLSearchParams({ ...o, x_signature: good, ...f }).toString(), header: () => undefined, path: '' })
  assert.deepEqual(say({}), { gateway_ref: 'zq0tm2wc', paid: true, failed: false, amount: 100, id: 'zq0tm2wc' }); assert.equal(say({ paid_amount: '99900' }), null); assert.equal(say({ x_signature: '' }), null)
  // SecurePay: contoh permintaan dalam docs.
  const sum = '159026b3b7348e2390e5a2e7a1c8466073db239c1e6800b8c27e36946b1f8713'
  assert.equal(byName(sum, { buyer_email: 'amsyar@gmail.com', buyer_name: 'AHMAD AMSYAR MOHD ALI', buyer_phone: '+60123121678', callback_url: '', order_number: '20200425132755', product_description: 'Payment for order no 20200425132755', redirect_url: '', transaction_amount: '1540.40', uid: '2aaa1633-e63f-4371-9b85-91d936aa56a1' }), '75b54e403151b1e9b413df8ce5c426ef0dbbc9adcec58b8f5dd5c9c5c6b78844')
  const spay = (f: Record<string, string>, bad = false) => { const b: Record<string, string> = { order_number: 'SL1', payment_status: 'true', currency: 'MYR', transaction_amount: '59.00', fpx_debit_auth_code: '00', ...f }; return GATES.securepay.said!({ conf: { sum } }, { raw: new URLSearchParams({ ...b, checksum: bad ? 'x' : byName(sum, b) }).toString(), header: () => undefined, path: '' }) }
  assert.equal(spay({})!.paid, true); assert.equal(spay({}, true), null); const wait = spay({ fpx_debit_auth_code: '99', payment_status: 'false' })!; assert.equal(wait.paid || wait.failed, false)
  const tx: Record<string, string> = { record_type: 'transaction', transaction_id: 't1', order_number: 'SL1', currency: 'MYR', amount: '59.00', status: '3' }, F = ['record_type', 'transaction_id', 'exchange_reference_number', 'exchange_transaction_id', 'order_number', 'currency', 'amount', 'payer_name', 'payer_email', 'payer_bank_name', 'status', 'status_description', 'datetime']
  const cash = (f: object) => GATES.bayarcash.said!({ conf: { secret: 'k' } }, { raw: new URLSearchParams({ ...tx, checksum: byName('k', Object.fromEntries(F.map(k => [k, tx[k] ?? '']))), ...f }).toString(), header: () => undefined, path: '' })
  assert.deepEqual(cash({}), { ref: 'SL1', paid: true, failed: false, amount: 5900, id: 't1' }); assert.equal(cash({ amount: '1.00' }), null)
})
test('senangPay dan link sendiri: badan, laluan dan masa turut ditandatangani', () => {
  const raw = JSON.stringify({ id: 'SL1', order: { amount: 59, currency: 'MYR' }, payment: { status: 'SUCCESS', amount: 59 } }), path = '/api/pay/senangpay', at = '2027-01-01T00:00:00Z', sig = dokuSign('s', 'C', at, path, raw)
  const say = (h: Record<string, string>, r = raw, p = path) => GATES.senangpay.said!({ conf: { secret: 's', client: 'C' } }, { raw: r, path: p, header: n => ({ 'client-id': 'C', 'request-timestamp': at, signature: sig, ...h } as any)[n] })
  assert.equal(say({})!.amount, 5900); assert.equal(say({}, raw.replaceAll('59', '1')), null); assert.equal(say({}, raw, '/lain'), null); assert.equal(say({ 'client-id': 'D' }), null)
  const secret = 'whsec_' + Buffer.from('rahsia').toString('base64'), body = JSON.stringify({ ref: 'SL1', status: 'paid', amount: '59.00' }), mine = (t: number, b = body) => GATES.link.said!({ conf: { secret } }, { raw: b, path: '', header: n => ({ 'webhook-id': 'm', 'webhook-timestamp': String(t), 'webhook-signature': signed(secret, 'm', t, body) } as any)[n] }), t = Math.floor(Date.now() / 1000)
  assert.equal(mine(t)!.paid, true); assert.equal(mine(t - 900), null); assert.equal(mine(t, body.replace('59', '1')), null)
  assert.deepEqual([59, '59.90', '59.9', '1e3', '-5', '5.999', null].map(sen), [5900, 5990, 5990, null, null, null, null])
})
