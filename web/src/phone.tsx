// Selaras di phone: cadangan di Home, suis alert bagi setiap peranti, dan paparan bila tiada internet.
import { useState, type ReactNode } from 'react'
import { BellRing, CloudOff, Monitor, RefreshCw, Send, Smartphone, Trash2, X } from 'lucide-react'
import { T } from './i18n.ts'
import { act, ago, me, qc, useGet } from './lib.ts'
import { ask, type MenuItem } from './controls.tsx'
import { forget, handy, installed, turnOn, update, usePhone } from './push.ts'

export const openPhone = () => { dispatchEvent(new Event('phone')) }
export const DeviceIcon = ({ name }: { name: string }) => /iPhone|iPad|Android/.test(name) ? <Smartphone /> : <Monitor />

export function useAlertHere() {
  const { data } = useGet('/push'), { state } = usePhone(), [busy, setBusy] = useState(false), here = data?.devices.find((d: any) => d.here)
  return { data, state, here: state === 'on' ? here : undefined, busy, on: async () => { setBusy(true); const r = await turnOn(me().id); setBusy(false); return r } }
}
// Satu cadangan sahaja di Home, dan ia tidak kembali selepas ditutup.
export function PhoneNudge() {
  const { data, state, here, busy, on } = useAlertHere(), [shut, setShut] = useState(() => localStorage.getItem('phone-x') === (installed ? 'app' : 'web'))
  if (!handy || shut || !data || here || (installed && (state === 'none' || state === 'no'))) return null
  const close = () => { localStorage.setItem('phone-x', installed ? 'app' : 'web'); setShut(true) }
  return <section className="ph-nudge"><span className="ph-ring">{installed ? <BellRing /> : <img src="/icon.svg" alt="" width="40" height="40" />}</span><div><b>{installed ? T('Hidupkan alert di phone ini') : T('Letak Selaras di phone anda')}</b><p>{installed ? T('Tugasan baru dan tarikh yang dekat terus sampai ke skrin.') : T('Buka macam app biasa, dan alert terus sampai ke skrin.')}</p></div>
    {installed ? <button className="btn" disabled={busy} onClick={on}>{T('Hidupkan')}</button> : <button className="btn" onClick={openPhone}>{T('Pasang')}</button>}<button className="icon" aria-label={T('Tutup cadangan ini')} onClick={close}><X /></button></section>
}
type LineP = { icon: ReactNode; name: string; sub: ReactNode; act?: ReactNode; menu?: MenuItem[]; children?: ReactNode }
export function DeviceLine({ Line, Level }: { Line: (p: LineP) => ReactNode; Level: (p: { name: string; value: string; save: (v: string) => Promise<any> }) => ReactNode }) {
  const { data, state, here, busy, on } = useAlertHere(); if (!data) return null
  const rest = data.devices.filter((d: any) => d.id !== here?.id && !(d.here && state !== 'on')), off = async (d: any) => { if (d.here) await forget(); await act('DELETE', `/push/${d.id}`, undefined, T('Alert dimatikan')) }
  const sub = here ? here.device : { on: T('Belum dihidupkan'), off: T('Belum dihidupkan'), ios: T('Pasang Selaras pada phone ini dahulu'), no: T('Disekat. Benarkan notification dalam tetapan pelayar.'), none: T('Pelayar ini tidak menyokong notification') }[state]
  return <Line icon={handy ? <Smartphone className="ch-mail" /> : <Monitor className="ch-mail" />} name={T('Peranti ini')} sub={sub}
    act={here ? <Level name={T('Peranti ini')} value={data.level} save={v => act('PATCH', '/push', { level: v }, T('Tetapan disimpan'))} /> : state === 'ios' ? <button className="btn ghost" onClick={openPhone}>{T('Cara pasang')}</button> : state === 'on' || state === 'off' ? <button className="btn ghost" disabled={busy} onClick={on}>{T('Hidupkan')}</button> : undefined}
    menu={here ? [{ label: T('Hantar alert ujian'), icon: <Send />, on: () => { act('POST', '/push/test', undefined, T('Alert ujian dihantar')) } }, { label: T('Matikan pada peranti ini'), icon: <Trash2 />, red: true, on: () => { off(here) } }] : undefined}>
    {rest.length > 0 && <ul className="ph-dev" aria-label={T('Peranti lain')}>{rest.map((d: any) => <li key={d.id}><DeviceIcon name={d.device} /><span>{d.device}<small>{d.sent_at ? T('Alert terakhir {0}', ago(d.sent_at)) : T('Belum ada alert')}</small></span><button className="icon" aria-label={T('Matikan alert pada {0}', d.device)} title={T('Matikan')} onClick={async () => { if (await ask(T('Matikan alert pada {0}?', d.device), T('Matikan'))) off(d) }}><Trash2 /></button></li>)}</ul>}</Line>
}
// Jalur di atas halaman: tiada internet, atau versi baru sudah sedia.
export function Strips() {
  const { online, update: fresh } = usePhone()
  return !online ? <div className="ph-strip off" role="status"><CloudOff /><span>{T('Tiada internet. Perubahan tidak dapat disimpan sekarang.')}</span></div> : fresh ? <div className="ph-strip" role="status"><RefreshCw /><span>{T('Selaras versi baru sudah sedia.')}</span><button onClick={update}>{T('Muat semula')}</button></div> : null
}
export const Offline = () => <main className="ph-off"><svg viewBox="0 0 120 72" width="150" aria-hidden><rect x="6" y="14" width="40" height="12" rx="6" fill="var(--pandan)" /><rect x="74" y="14" width="40" height="12" rx="6" fill="var(--kunyit)" /><rect x="6" y="46" width="30" height="12" rx="6" fill="var(--kunyit)" /><rect x="84" y="46" width="30" height="12" rx="6" fill="var(--pandan)" /><rect className="a" x="50" y="4" width="8" height="30" rx="4" fill="var(--tint3)" /><rect className="b" x="62" y="38" width="8" height="30" rx="4" fill="var(--tint3)" /></svg><h1>{T('Tiada sambungan')}</h1><p>{T('Selaras akan dibuka sendiri bila internet kembali.')}</p><button className="btn" onClick={() => qc.invalidateQueries()}>{T('Cuba lagi')}</button></main>
