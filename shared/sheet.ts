// Baca dan tulis Excel (.xlsx) dan CSV tanpa pustaka luar. Berfungsi dalam browser dan Node.
export type Cell = string | number | boolean | null
export type Out = Cell | { date: string } | { money: number }
export type SheetData = { name: string; rows: Cell[][] }
export const MAX_ROWS = 5000, MAX_COLS = 120
const MAX_XML = 120 * 1048576
export class SheetError extends Error {}

export function parseCsv(text: string, sep = sniff(text)): Cell[][] {
  const rows: Cell[][] = []; let row: string[] = [], v = '', q = false, any = false
  const end = () => { row.push(v); v = ''; any = false }, line = () => { end(); if (row.some(x => x.trim())) rows.push(row.slice(0, MAX_COLS)); row = [] }
  for (let i = 0; i < text.length && rows.length < MAX_ROWS; i++) {
    const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { v += '"'; i++ } else q = false } else v += c }
    else if (c === '"' && !any) { q = true; any = true; v = '' }
    else if (c === sep) end()
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; line() }
    else { v += c; if (c !== ' ') any = true }
  }
  if (v || row.length) line()
  return rows
}
function sniff(text: string) { // pemisah yang paling kerap di luar petikan, dalam baris-baris awal
  const s = text.slice(0, 20000).replace(/"[^"]*"/g, ''), n = (c: string) => s.split(c).length
  return ['\t', ';', '|', ','].reduce((a, c) => n(c) > n(a) ? c : a, ',')
}
export function decode(b: Uint8Array) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('windows-1252').decode(b) }
}

// ---- ZIP
async function unzip(b: Uint8Array) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), files = new Map<string, { at: number; size: number; full: number; how: number }>()
  let e = b.length - 22; while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) throw new SheetError('Fail Excel ini rosak atau tidak lengkap.')
  for (let p = d.getUint32(e + 16, true), n = d.getUint16(e + 10, true); n > 0; n--) {
    if (d.getUint32(p, true) !== 0x02014b50) throw new SheetError('Fail Excel ini rosak atau tidak lengkap.')
    const l = d.getUint16(p + 28, true)
    files.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + l)).replace(/^\//, ''), { how: d.getUint16(p + 10, true), size: d.getUint32(p + 20, true), full: d.getUint32(p + 24, true), at: d.getUint32(p + 42, true) })
    p += 46 + l + d.getUint16(p + 30, true) + d.getUint16(p + 32, true)
  }
  return async (name: string) => {
    const f = files.get(name); if (!f) return ''
    const big = () => { throw new SheetError('Fail ini terlalu besar. Bahagikan kepada beberapa fail.') }; if (f.full > MAX_XML) big()
    const s = f.at + 30 + d.getUint16(f.at + 26, true) + d.getUint16(f.at + 28, true), raw = b.slice(s, s + f.size)
    if (!f.how) return new TextDecoder().decode(raw)
    const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), t = new TextDecoder(); let out = '', n = 0
    for (;;) { const { done, value } = await r.read(); if (done) return out + t.decode(); n += value.length; if (n > MAX_XML) big(); out += t.decode(value, { stream: true }) }
  }
}
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
function zip(files: [string, string][]) {
  const parts: Uint8Array[] = [], dir: Uint8Array[] = []; let at = 0
  for (const [name, text] of files) {
    const n = new TextEncoder().encode(name), b = new TextEncoder().encode(text); let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); c = ~c >>> 0
    const head = (sig: number, extra: number[]) => { const v = new DataView(new ArrayBuffer(extra.length ? 46 : 30)); v.setUint32(0, sig, true); const o = extra.length ? 6 : 4; if (extra.length) v.setUint16(4, 20, true); v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, c, true); v.setUint32(o + 14, b.length, true); v.setUint32(o + 18, b.length, true); v.setUint16(o + 22, n.length, true); if (extra.length) v.setUint32(42, extra[0], true); return new Uint8Array(v.buffer) }
    dir.push(head(0x02014b50, [at]), n); const h = head(0x04034b50, []); parts.push(h, n, b); at += h.length + n.length + b.length
  }
  const size = dir.reduce((n, x) => n + x.length, 0), v = new DataView(new ArrayBuffer(22)); v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true)
  const all = [...parts, ...dir, new Uint8Array(v.buffer)], out = new Uint8Array(at + size + 22); let p = 0; for (const x of all) { out.set(x, p); p += x.length }
  return out
}

// ---- XLSX
const plain = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, n, w) => h ? String.fromCodePoint(parseInt(h, 16)) : n ? String.fromCodePoint(+n) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as any)[w] ?? m).replace(/_x([0-9A-F]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\r\n?/g, '\n')
const attr = (s: string, k: string) => { const m = new RegExp(`(?:^|\\s)${k}="([^"]*)"`).exec(s); return m ? plain(m[1]) : undefined }
const tags = (x: string, t: string) => [...x.matchAll(new RegExp(`<(?:\\w+:)?${t}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${t}>)`, 'g'))].map(m => ({ a: m[1] ?? '', in: m[2] ?? '' }))
const texts = (x: string) => tags(x.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't').map(t => plain(t.in)).join('')
export const serial = (n: number, old = false) => new Date(Date.UTC(1899, 11, 30) + Math.floor(n + (old ? 1462 : 0)) * 864e5).toISOString().slice(0, 10)
const isDate = (code: string) => /[dmy]/i.test(code.replace(/"[^"]*"|\\.|\[[^\]]*\]|_./g, '')) && !/^general$/i.test(code)
export async function readBook(b: Uint8Array): Promise<SheetData[]> {
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new SheetError('Fail Excel lama (.xls) atau yang ada password tak dapat dibaca. Simpan semula sebagai .xlsx.')
  if (b[0] !== 0x50 || b[1] !== 0x4b) return [{ name: 'CSV', rows: parseCsv(decode(b).replace(/^\uFEFF/, '')) }]
  const get = await unzip(b), book = await get('xl/workbook.xml'); if (!book) throw new SheetError('Fail ini bukan Excel (.xlsx) atau CSV.')
  const rel = new Map(tags(await get('xl/_rels/workbook.xml.rels'), 'Relationship').map(r => [attr(r.a, 'Id'), attr(r.a, 'Target')!])), old = /date1904="(1|true)"/.test(book)
  const strings = tags(await get('xl/sharedStrings.xml'), 'si').map(s => texts(s.in)), style = await get('xl/styles.xml')
  const codes = new Map(tags(style, 'numFmt').map(f => [+attr(f.a, 'numFmtId')!, attr(f.a, 'formatCode') ?? ''])), xfs = tags(tags(style, 'cellXfs')[0]?.in ?? '', 'xf').map(x => { const n = +(attr(x.a, 'numFmtId') ?? 0), c = codes.get(n); return c !== undefined ? isDate(c) : (n >= 14 && n <= 22) || (n >= 27 && n <= 36) || (n >= 50 && n <= 58) })
  const out: SheetData[] = []
  for (const s of tags(book, 'sheet')) {
    if (/hidden/i.test(attr(s.a, 'state') ?? '')) continue
    const to = rel.get(attr(s.a, '(?:\\w+:)?id')) ?? '', x = await get(to.startsWith('/') ? to.slice(1) : 'xl/' + to), rows: Cell[][] = []
    for (const r of tags(tags(x, 'sheetData')[0]?.in ?? '', 'row')) {
      const row: Cell[] = []; let at = 0
      for (const c of tags(r.in, 'c')) {
        const ref = /^[A-Z]+/.exec(attr(c.a, 'r') ?? '')?.[0]; if (ref) at = [...ref].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1
        const t = attr(c.a, 't'), v = tags(c.in, 'v')[0]?.in
        let val: Cell = t === 'inlineStr' ? texts(c.in) : v === undefined || v === '' ? null : t === 's' ? strings[+v] ?? '' : t === 'b' ? v === '1' : t === 'e' ? null : t === 'str' ? plain(v) : t === 'd' ? v.slice(0, 10) : +v
        if (typeof val === 'number' && xfs[+(attr(c.a, 's') ?? 0)] && val >= 1 && val < 2958466) val = serial(val, old)
        if (at < MAX_COLS) { while (row.length < at) row.push(null); row[at] = val } at++
      }
      if (row.some(v => v !== null && String(v).trim() !== '')) rows.push(row); if (rows.length >= MAX_ROWS) break
    }
    out.push({ name: attr(s.a, 'name') ?? '', rows })
  }
  return out
}
const X = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const col = (n: number): string => (n >= 26 ? col(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + n % 26)
export function writeXlsx(sheets: { name: string; rows: Out[][] }[]) {
  const NS = 'http://schemas.openxmlformats.org/', M = `xmlns="${NS}spreadsheetml/2006/main"`, R = NS + 'officeDocument/2006/relationships', H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const seen = new Set<string>(), names = sheets.map(s => { const b = s.name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || 'Sheet'; let n = b, k = 2; while (seen.has(n.toLowerCase())) n = b + ' ' + k++; seen.add(n.toLowerCase()); return n })
  const sheet = (rows: Out[][]) => {
    const w = (rows[0] ?? []).map((_, c) => Math.min(60, Math.max(9, ...rows.slice(0, 300).map(r => { const v = r[c]; return v && typeof v === 'object' ? 12 : Math.max(...String(v ?? '').split('\n').map(x => x.length)) + 2 }))))
    return `${H}<worksheet ${M}><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${w.length ? `<cols>${w.map((x, c) => `<col min="${c + 1}" max="${c + 1}" width="${x}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((v, c) => { const a = `r="${col(c)}${y + 1}"`, s = y ? '' : ' s="1"'
      if (v === null || v === '') return ''
      if (typeof v === 'object') return 'date' in v ? `<c ${a} s="2"><v>${Math.round((Date.parse(v.date) - Date.UTC(1899, 11, 30)) / 864e5)}</v></c>` : `<c ${a} s="3"><v>${v.money}</v></c>`
      if (typeof v === 'number') return `<c ${a}${s}><v>${v}</v></c>`
      if (typeof v === 'boolean') return `<c ${a} t="b"${s}><v>${+v}</v></c>`
      return `<c ${a} t="inlineStr"${s || (v.includes('\n') ? ' s="4"' : '')}><is><t xml:space="preserve">${X(v.slice(0, 32000))}</t></is></c>` }).join('')}</row>`).join('')}</sheetData>${rows.length > 1 ? `<autoFilter ref="A1:${col(rows[0].length - 1)}${rows.length}"/>` : ''}</worksheet>`
  }
  return zip([
    ['[Content_Types].xml', `${H}<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, n) => `<Override PartName="/xl/worksheets/sheet${n + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${H}<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${H}<workbook ${M} xmlns:r="${R}"><sheets>${names.map((n, k) => `<sheet name="${X(n)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${H}<Relationships xmlns="${NS}package/2006/relationships">${names.map((_, n) => `<Relationship Id="rId${n + 1}" Type="${R}/worksheet" Target="worksheets/sheet${n + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${H}<styleSheet ${M}><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF00695C"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" numFmtId="4" applyNumberFormat="1"/><xf xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...sheets.map((s, n): [string, string] => [`xl/worksheets/sheet${n + 1}.xml`, sheet(s.rows)]),
  ])
}
// Teks yang bermula dengan simbol formula diberi ' supaya Excel tidak menjalankannya.
export const writeCsv = (rows: Out[][]) => '\uFEFF' + rows.map(r => r.map(v => {
  const s = v === null ? '' : typeof v === 'object' ? 'date' in v ? v.date : String(v.money) : typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}).join(',')).join('\r\n')
