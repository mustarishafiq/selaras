import { useState, type ReactNode } from 'react'
import qrcode from 'qrcode-generator'
import { BellRing, Check, Copy, EllipsisVertical, Share, SquarePlus } from 'lucide-react'
import { T } from './i18n.ts'
import { me, toast } from './lib.ts'
import { Sheet } from './ui.tsx'
import { android, handy, inside, install, installed, ios, usePhone } from './push.ts'
import { useAlertHere } from './phone.tsx'

const Art = ({ on }: { on: boolean }) => <div className={on ? 'ph-art on' : 'ph-art'} aria-hidden><div className="ph-body"><i className="ph-cam" /><div className="ph-note"><img src="/icon.svg" alt="" /><span><b>{me().org_name}</b>{T('Danial tugaskan anda: Semak poster promosi')}</span></div><div className="ph-grid">{Array.from({ length: 11 }, (_, k) => <i key={k} />)}<span><img src="/icon.svg" alt="" /><small>Selaras</small></span></div></div></div>
export function Qr({ text }: { text: string }) {
  const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`
  return <svg className="ph-qr" viewBox={`-2 -2 ${n + 4} ${n + 4}`} role="img" aria-label={T('Kod QR ke {0}', text)} shapeRendering="crispEdges"><rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" /><path d={d} fill="#12213A" /></svg>
}
const Steps = ({ list }: { list: [ReactNode, ReactNode][] }) => <ol className="ph-steps">{list.map(([i, t], k) => <li key={k}><span>{i}</span><p>{t}</p></li>)}</ol>
export function PhoneSheet({ onClose }: { onClose: () => void }) {
  const { prompt } = usePhone(), { data, state, here, busy, on } = useAlertHere(), [got, setGot] = useState(false), url = location.origin, web = !installed && !got
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast(T('Link disalin')) } catch { toast(T('Salin link secara manual'), true) } }, add = async () => { if (await install()) setGot(true) }
  const alerts = data && (here ? <p className="wa-st ok"><Check /><span><b>{T('Alert hidup')}</b>{T('Alert akan sampai ke peranti ini.')}</span></p> : (state === 'off' || state === 'on') && <button className={web && handy ? 'btn ghost big' : 'btn big'} disabled={busy} onClick={on}><BellRing size={18} />{T('Hidupkan alert')}</button>)
  return <Sheet title={T('Selaras di phone')} onClose={onClose}><div className="ph-in"><Art on={!!here} /><div className="stack">
    {!handy ? <><h3>{T('Imbas dengan kamera phone')}</h3><Qr text={url} /><p className="muted">{T('Log masuk di phone, kemudian tekan Pasang. Alert terus sampai ke skrin phone anda.')}</p><div className="form-end"><button className="btn ghost" onClick={copy}><Copy size={16} />{T('Salin link')}</button>{prompt && <button className="btn" onClick={add}>{T('Pasang di komputer ini')}</button>}</div></>
      : !web ? <><h3>{got ? T('Selaras sudah dipasang') : T('Alert di phone ini')}</h3>{got && <p>{T('Cari ikon Selaras pada skrin utama phone anda.')}</p>}{alerts}{state === 'no' && <p className="notice">{T('Notification disekat. Buka tetapan phone, cari Selaras, dan benarkan notification.')}</p>}</>
      : inside ? <><h3>{ios ? T('Buka dalam Safari dahulu') : T('Buka dalam Chrome dahulu')}</h3><p>{T('Halaman ini dibuka di dalam app lain, jadi Selaras tidak boleh dipasang dari sini.')}</p><button className="btn big" onClick={copy}><Copy size={17} />{T('Salin link')}</button></>
      : ios ? <><h3>{T('Pasang dalam 3 langkah')}</h3><Steps list={[[<Share />, T('Tekan Kongsi pada bar pelayar. Kalau tiada, tekan ••• dahulu.')], [<SquarePlus />, T('Pilih "Add to Home Screen", kemudian tekan Add.')], [<BellRing />, T('Buka Selaras dari skrin utama, log masuk, dan hidupkan alert.')]]} /></>
      : prompt ? <><h3>{T('Pasang macam app biasa')}</h3><p>{T('Percuma, ringan, dan tidak perlu Play Store.')}</p><button className="btn big" onClick={add}>{T('Pasang Selaras')}</button>{alerts}</>
      : <><h3>{T('Pasang dalam 2 langkah')}</h3><Steps list={[[<EllipsisVertical />, T('Tekan menu pelayar di penjuru skrin.')], [<SquarePlus />, T('Pilih "Install app" atau "Add to Home screen".')]]} />{android && alerts}</>}
  </div></div></Sheet>
}
