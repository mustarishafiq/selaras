import { useEffect, useRef, useState } from 'react'
import { T } from './i18n.ts'
import { DAYS, dow, short } from './lib.ts'

const nice = (max: number) => { const raw = Math.max(max, 1) / 4, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw && (p >= 1 || k >= 1)) ?? 1; return Array.from({ length: Math.ceil(max / s - 1e-9) + 1 }, (_, n) => n * s) }
// Garis baki sebenar lawan rancangan. Titik 0 ialah saat sprint bermula, titik seterusnya penghujung setiap hari.
export function Burn({ days, rests, remain, ideal, fmt, today, step = 1 }: { days: string[]; rests: boolean[]; remain: number[]; ideal: number[] | null; fmt: (n: number) => string; today: string | null; step?: number }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(0), [at, setAt] = useState<number | null>(null)
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width))); o.observe(box.current!); return () => o.disconnect() }, [])
  const h = w < 520 ? 230 : 290, L = 40, R = 18, top = 16, B = 30, n = days.length, ticks = nice(Math.max(...remain, ideal?.[0] ?? 0) / step).map(t => t * step), max = ticks.at(-1) || 1
  const x = (k: number) => L + (w - L - R) * k / n, y = (v: number) => top + (h - top - B) * (1 - v / max), path = (a: number[]) => a.map((v, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)} ${y(v).toFixed(1)}`).join(''), last = remain.length - 1, every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - L) / 58)))), name = (k: number) => k ? `${DAYS[dow(days[k - 1])]}, ${short(days[k - 1])}` : T('Semasa sprint bermula')
  const near = (e: React.PointerEvent) => setAt(Math.min(n, Math.max(0, Math.round((e.clientX - box.current!.getBoundingClientRect().left - L) / (w - L - R) * n))))
  return <div className="burn" ref={box}>{w > 0 && <><svg width={w} height={h} role="img" tabIndex={0} aria-label={T('Baki kerja setiap hari. Guna anak panah kiri dan kanan untuk baca.')} onPointerMove={near} onPointerDown={near} onPointerLeave={e => e.pointerType === 'mouse' && setAt(null)} onFocus={() => at === null && setAt(last)} onBlur={() => setAt(null)} onKeyDown={e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); setAt(Math.min(n, Math.max(0, (at ?? last) + d))) } }}>
      {rests.map((r, k) => r && <rect key={k} x={x(k)} y={top} width={x(k + 1) - x(k)} height={h - top - B} fill="var(--bg)" />)}
      {ticks.map(t => <g key={t}><line x1={L} x2={w - R} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={t ? 1 : 1.5} /><text x={L - 8} y={y(t) + 4} textAnchor="end">{fmt(t)}</text></g>)}
      {days.map((d, k) => k % every === 0 && <text key={d} x={x(k + .5)} y={h - 8} textAnchor="middle" className={d === today ? 'now' : undefined}>{short(d)}</text>)}
      {ideal && <path d={path(ideal)} fill="none" stroke="#7587A0" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round" />}
      <path d={`${path(remain)}L${x(last)} ${y(0)}L${x(0)} ${y(0)}Z`} fill="var(--pandan)" opacity=".1" /><path className="draw" pathLength={1} d={path(remain)} fill="none" stroke="var(--pandan)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
      {at !== null && <line x1={x(at)} x2={x(at)} y1={top} y2={h - B} stroke="var(--ink)" opacity=".35" />}
      {at !== null && ideal && <circle cx={x(at)} cy={y(ideal[at])} r="5" fill="#7587A0" stroke="var(--paper)" strokeWidth="2" />}
      <circle cx={x(at !== null && at <= last ? at : last)} cy={y(remain[at !== null && at <= last ? at : last])} r="6" fill="var(--pandan)" stroke="var(--paper)" strokeWidth="2" />
    </svg>{at !== null && <div className="burn-tip" role="status" style={x(at) > w / 2 ? { right: w - x(at) + 12 } : { left: x(at) + 12 }}><span>{name(at)}</span>{at <= last && <p><i /><b>{fmt(remain[at])}</b> {T('baki sebenar')}</p>}{ideal && <p><i className="plan" /><b>{fmt(ideal[at])}</b> {T('rancangan')}</p>}</div>}</>}</div>
}
