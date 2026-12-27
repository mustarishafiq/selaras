import { serverText, template, translate, type Lang } from '../../shared/i18n.ts'
const saved = localStorage.getItem('lang')
// Inggeris ialah bahasa asal. BM dipilih sendiri, dan ikut akaun selepas log masuk.
export const lang: Lang = saved === 'ms' ? 'ms' : 'en'
document.documentElement.lang = lang
export const T = (key: string, ...a: unknown[]) => translate(lang, key, ...a)
export const TS = (s: string) => serverText(lang, s)
export const TT = (s: string) => template(lang, s)
export const chosen = () => localStorage.getItem('lang') as Lang | null
// Muat semula halaman supaya semua teks bertukar sekali gus.
export const setLang = (l: Lang) => { localStorage.setItem('lang', l); if (l !== lang) location.reload() }
