import { useCallback, useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useMasterData } from '../hooks/useMasterData';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import { exportRecapToExcel, exportRecapToPdf } from '../services/exportService';
import type { RecapStudentRow, RecapSummary, Student } from '../types/index';
import { getJakartaDateInput } from '../utils/jakartaTime';

type ReportFormatId =
  | 'DAILY_SCHOOL'
  | 'PER_CLASS'
  | 'INDIVIDUAL'
  | 'WEEKLY'
  | 'MONTHLY'
  | 'SEMESTER'
  | 'LATE_STUDENTS'
  | 'ALPA_STUDENTS'
  | 'LOW_ATTENDANCE';

const REPORT_FORMATS: Array<{ id: ReportFormatId; title: string; desc: string }> = [
  { id: 'DAILY_SCHOOL', title: '1. Harian Seluruh Sekolah', desc: 'Rekap kehadiran seluruh kelas pada tanggal terpilih.' },
  { id: 'PER_CLASS', title: '2. Laporan Per Kelas', desc: 'Rekapitulasi detail siswa untuk satu kelas spesifik.' },
  { id: 'INDIVIDUAL', title: '3. Kehadiran Individu', desc: 'Riwayat ringkas kehadiran satu siswa.' },
  { id: 'WEEKLY', title: '4. Laporan Mingguan', desc: 'Rekap 7 hari terakhir berbasis hari efektif.' },
  { id: 'MONTHLY', title: '5. Laporan Bulanan', desc: 'Rekap bulan berjalan sesuai kalender akademik.' },
  { id: 'SEMESTER', title: '6. Laporan Semester', desc: 'Rekap semester aktif pada tahun pelajaran.' },
  { id: 'LATE_STUDENTS', title: '7. Siswa Terlambat', desc: 'Daftar siswa dengan catatan keterlambatan.' },
  { id: 'ALPA_STUDENTS', title: '8. Siswa Alpa', desc: 'Daftar siswa dengan ketidakhadiran tanpa keterangan.' },
  { id: 'LOW_ATTENDANCE', title: '9. Tingkat Kehadiran Rendah', desc: 'Siswa di bawah ambang batas minimal kehadiran.' },
];

function shiftDate(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function ReportsPage() {
  const { user } = useAuth();
  const { master } = useMasterData();
  const { showToast } = useToast();

  const today = getJakartaDateInput();
  const [formatId, setFormatId] = useState<ReportFormatId>('DAILY_SCHOOL');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [classId, setClassId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [recap, setRecap] = useState<RecapSummary | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiClient.getStudents().then(setStudents).catch(() => {});
  }, []);

  const handleSelectFormat = (id: ReportFormatId) => {
    setFormatId(id);
    if (id === 'DAILY_SCHOOL') {
      setStartDate(today);
      setEndDate(today);
    } else if (id === 'WEEKLY') {
      setStartDate(shiftDate(today, -6));
      setEndDate(today);
    } else if (id === 'MONTHLY') {
      setStartDate(`${today.slice(0, 8)}01`);
      setEndDate(today);
    } else if (id === 'SEMESTER') {
      setStartDate(shiftDate(today, -150));
      setEndDate(today);
    } else if (id === 'LATE_STUDENTS' || id === 'ALPA_STUDENTS' || id === 'LOW_ATTENDANCE') {
      setStartDate(shiftDate(today, -30));
      setEndDate(today);
    }
  };

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getRecap({
        startDate,
        endDate,
        classId: formatId === 'PER_CLASS' && classId ? classId : undefined,
        studentId: formatId === 'INDIVIDUAL' && studentId ? studentId : undefined,
      });
      setRecap(res);
    } catch (err) {
      showToast('Gagal Menyiapkan Laporan', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, formatId, classId, studentId, showToast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const filteredRows: RecapStudentRow[] = (recap?.rows ?? []).filter((r) => {
    if (formatId === 'LATE_STUDENTS') return r.terlambat > 0;
    if (formatId === 'ALPA_STUDENTS') return r.alpa > 0;
    if (formatId === 'LOW_ATTENDANCE') return r.isBelowThreshold;
    return true;
  });

  const activeFormat = REPORT_FORMATS.find((f) => f.id === formatId)!;
  const selectedClassName =
    user?.role === 'WALI_KELAS' && user.assignedClassId
      ? master?.classes.find((c) => c.id === user.assignedClassId)?.name ?? 'Kelas Binaan'
      : classId
        ? master?.classes.find((c) => c.id === classId)?.name ?? 'Kelas Terpilih'
        : 'Seluruh Kelas SMK As-Syafi\'iyah';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Pusat Laporan Resmi Sekolah</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Format laporan siap cetak dengan kop SMK As-Syafi&apos;iyah, logo sekolah, ringkasan
          persentase, tanggal cetak WIB, dan kolom tanda tangan
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-3 space-y-1">
          {REPORT_FORMATS.map((fmt) => (
            <button
              key={fmt.id}
              type="button"
              onClick={() => handleSelectFormat(fmt.id)}
              className={`w-full text-left p-3 rounded-lg transition-colors ${
                formatId === fmt.id
                  ? 'bg-[#0B1D3A] text-white'
                  : 'hover:bg-slate-50 text-slate-800'
              }`}
            >
              <div className="text-xs font-semibold">{fmt.title}</div>
              <div
                className={`text-[11px] mt-0.5 ${
                  formatId === fmt.id ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {fmt.desc}
              </div>
            </button>
          ))}
        </div>

        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <FileText className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">{activeFormat.title}</h3>
                  <p className="text-xs text-slate-500">{activeFormat.desc}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={filteredRows.length === 0}
                  onClick={() =>
                    exportRecapToExcel({
                      title: activeFormat.title,
                      rows: filteredRows,
                      fileName: `Laporan_${formatId}_${startDate}.xlsx`,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  disabled={filteredRows.length === 0 || !recap}
                  onClick={() =>
                    recap &&
                    void exportRecapToPdf({
                      title: activeFormat.title.replace(/^\d+\.\s*/, '').toUpperCase(),
                      periodLabel: `${startDate} s/d ${endDate}`,
                      classLabel: selectedClassName,
                      rows: filteredRows,
                      averagePercentage: recap.averagePercentage,
                      effectiveDays: recap.effectiveDaysInRange,
                      signerTitle:
                        user?.role === 'WALI_KELAS'
                          ? `Wali Kelas ${selectedClassName}`
                          : 'Petugas Piket / Wakasek Kesiswaan',
                      signerName: user?.name ?? 'Petugas',
                      fileName: `Laporan_${formatId}_${startDate}.pdf`,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                >
                  <FileDown className="w-4 h-4" />
                  <span>Cetak PDF Resmi</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-2 border-t border-slate-100">
              <div>
                <label className="block text-slate-500 mb-1">Tanggal Mulai</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Tanggal Selesai</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              {formatId === 'PER_CLASS' && user?.role !== 'WALI_KELAS' && (
                <div className="sm:col-span-2">
                  <label className="block text-slate-500 mb-1">Pilih Kelas</label>
                  <select
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Semua Kelas</option>
                    {master?.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {formatId === 'INDIVIDUAL' && (
                <div className="sm:col-span-2">
                  <label className="block text-slate-500 mb-1">Pilih Siswa</label>
                  <select
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Semua Siswa</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nis} — {s.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Preview table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Menyiapkan pratinjau laporan...</div>
            ) : filteredRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tidak ada data siswa yang memenuhi kriteria laporan ini.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">NIS</th>
                    <th className="py-3 px-4 font-semibold">Nama Lengkap</th>
                    <th className="py-3 px-4 font-semibold">Kelas</th>
                    <th className="py-3 px-4 font-semibold text-right">Hadir</th>
                    <th className="py-3 px-4 font-semibold text-right">Terlambat</th>
                    <th className="py-3 px-4 font-semibold text-right">Sakit</th>
                    <th className="py-3 px-4 font-semibold text-right">Izin</th>
                    <th className="py-3 px-4 font-semibold text-right">Alpa</th>
                    <th className="py-3 px-4 font-semibold text-right">Persentase</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.map((r) => (
                    <tr key={r.studentId}>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{r.nis}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{r.fullName}</td>
                      <td className="py-2.5 px-4">{r.className}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.hadir}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                        {r.terlambat}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.sakit}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.izin}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-700">
                        {r.alpa}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold">
                        {r.percentage.toFixed(2)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
