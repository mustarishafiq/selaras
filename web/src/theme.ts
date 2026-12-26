// Satu warna pilihan pengguna menjadi satu set warna penuh. Teks sentiasa cukup kontras (sekurang-kurangnya 4.5:1).
export const DEFAULT = '#007F6D'
type P = [number, number, number]
const lin = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, gam = (v: number) => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055
const rgb = (h: string) => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255)) as P
const lch = (h: string): P => {
  const [r, g, b] = rgb(h), l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b)
  const A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, B = .0259040371 * l + .7827717662 * m - .808675766 * s
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)]
}
const raw = ([L, C, h]: P): P => {
  const a = C * Math.cos(h), b = C * Math.sin(h), l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]
}
const hex = ([L, C, h]: P): string => { // kurangkan kepekatan sehingga warna itu boleh dipaparkan
  let v = raw([L, C, h]); while (C > .001 && v.some(x => x < -.0005 || x > 1.0005)) v = raw([L, C *= .95, h])
  return '#' + v.map(x => Math.round(gam(Math.min(1, Math.max(0, x))) * 255).toString(16).padStart(2, '0')).join('')
}
const lum = (h: string) => { const [r, g, b] = rgb(h); return .2126 * r + .7152 * g + .0722 * b }
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05) }
export function palette(color: string): Record<string, string> {
  const [l, c0, h] = lch(color), c = Math.min(c0, .2), at = (L: number, C: number) => hex([L, Math.min(C, c), h])
  const tint = (L: number, C: number) => hex([L, Math.min(C, c * .4), h])
  let L = Math.min(l, .56), main = at(L, c); while (contrast(main, '#E6EDF5') < 4.5) main = at(L -= .01, c)
  return { '--pandan': main, '--pandan-h': at(L - .08, c), '--deep': at(Math.min(L - .05, .47), c * .8), '--side-bg': at(.345, c * .62), '--side-ink': tint(.935, .02), '--side-soft': tint(.88, .035), '--side-mute': tint(.82, .045), '--tint0': tint(.975, .016), '--tint1': tint(.955, .024), '--tint2': tint(.93, .036), '--tint3': tint(.89, .06) }
}
export const themed = () => localStorage.getItem('theme')
export function setTheme(color: string | null, keep = true) {
  const s = document.documentElement.style, v = palette(color ?? DEFAULT)
  for (const k in v) color ? s.setProperty(k, v[k]) : s.removeProperty(k)
  if (keep) color ? localStorage.setItem('theme', color) : localStorage.removeItem('theme')
}
if (typeof document !== 'undefined' && /^#[0-9a-f]{6}$/i.test(themed() ?? '')) setTheme(themed()) // sebelum paparan pertama, supaya tiada kelipan warna
