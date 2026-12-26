// Medan tenunan: hiasan utama Selaras. Susunan jalur dijana daripada nama, jadi setiap project berbeza.
export function Loom({ seed }: { seed: string }) {
  let h = 11; for (const c of seed) h = (h * 33 + c.charCodeAt(0)) >>> 0
  return <svg className="loom" viewBox="0 0 480 160" preserveAspectRatio="xMaxYMid slice" aria-hidden>{Array.from({ length: 48 }, (_, k) => {
    const x = k % 12, y = Math.floor(k / 12), o = (x * (1 + h % 3) + y * (2 + h % 2)) % 4 < 2
    return <rect key={k} className="lm" style={{ animationDelay: `${(12 - x + y) * 30}ms` }} x={x * 40 + (o ? 2 : 9)} y={y * 40 + (o ? 9 : 2)} width={o ? 36 : 22} height={o ? 22 : 36} rx="6" fill="#fff" opacity={(o ? .3 : .14) * (.25 + x / 14)} />
  })}</svg>
}
export const AuthLoom = () => <svg viewBox="0 0 400 600" preserveAspectRatio="xMidYMid slice">{Array.from({ length: 96 }, (_, k) => { const x = k % 8, y = Math.floor(k / 8), o = (x + y * 3) % 4 < 2, c = ['#FFC21A', '#2FD3B5', '#8B7BFF', '#FF7A59', '#4CC3F5'][(o ? y : x + 2) % 5]; return <rect key={k} className="lm" style={{ animationDelay: `${(x + y) * 40}ms` }} x={x * 50 + (o ? 2 : 10)} y={y * 50 + (o ? 10 : 2)} width={o ? 46 : 30} height={o ? 30 : 46} rx="8" fill={c} opacity={o ? 1 : .6} /> })}</svg>
