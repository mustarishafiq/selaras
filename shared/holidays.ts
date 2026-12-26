// Cadangan cuti persekutuan 2027, disemak Disember 2026 daripada beberapa senarai awam yang memetik jadual JPM.
// tentative: bergantung pada pengumuman rasmi. note: berbeza ikut negeri. off: tidak dipilih secara asal.
export type Holiday = { date: string; name: string; tentative?: boolean; note?: string }
export const MY_HOLIDAYS: Record<string, Holiday[]> = { 2027: [
  { date: '2027-01-01', name: 'Tahun Baru', note: 'Tidak semua negeri' },
  { date: '2027-02-06', name: 'Tahun Baru Cina' }, { date: '2027-02-07', name: 'Tahun Baru Cina hari kedua' }, { date: '2027-02-08', name: 'Cuti ganti Tahun Baru Cina', note: 'Ikut negeri' },
  { date: '2027-03-10', name: 'Hari Raya Aidilfitri', tentative: true }, { date: '2027-03-11', name: 'Hari Raya Aidilfitri hari kedua', tentative: true },
  { date: '2027-05-01', name: 'Hari Pekerja' }, { date: '2027-05-17', name: 'Hari Raya Aidiladha', tentative: true }, { date: '2027-05-20', name: 'Hari Wesak' },
  { date: '2027-06-06', name: 'Awal Muharram', tentative: true }, { date: '2027-06-07', name: 'Hari Keputeraan Agong' }, { date: '2027-06-08', name: 'Cuti ganti Awal Muharram', tentative: true, note: 'Ikut negeri' },
  { date: '2027-08-15', name: 'Maulidur Rasul', tentative: true }, { date: '2027-08-16', name: 'Cuti ganti Maulidur Rasul', tentative: true, note: 'Ikut negeri' },
  { date: '2027-08-31', name: 'Hari Kebangsaan' }, { date: '2027-09-16', name: 'Hari Malaysia' }, { date: '2027-10-28', name: 'Deepavali', tentative: true, note: 'Kecuali Sarawak' }, { date: '2027-12-25', name: 'Krismas' },
] }
