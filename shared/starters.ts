// Cadangan kerja pertama bagi setiap template. Finance tiada, kerana tuntutan perlukan jumlah.
export const STARTERS: Record<string, string[]> = {
  umum: ['Mesyuarat mingguan team', 'Senaraikan kerja tertunggak', 'Kemas folder kongsi'],
  it: ['Betulkan bug paling kerap diadu', 'Semak backup server', 'Senaraikan fungsi untuk versi seterusnya'],
  marketing: ['Rancang content bulan ini', 'Design poster promosi', 'Semak keputusan iklan bulan lepas'],
  hr: ['Kemas kini rekod staff', 'Sediakan senarai onboarding', 'Buka iklan jawatan kosong'],
  support: ['Kumpul soalan yang selalu ditanya', 'Balas aduan yang tertunggak', 'Tetapkan masa jawapan pertama'],
  ops: ['Kiraan stok bulanan', 'Semak kontrak vendor', 'Jadualkan servis peralatan'],
}
// Kod project daripada namanya: huruf pertama setiap perkataan, atau empat huruf pertama.
export const codeOf = (n: string) => { const w = n.toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean); return (w.length > 1 ? w.map(x => x[0]).join('') : w[0] ?? '').replace(/^\d+/, '').slice(0, 4) }
