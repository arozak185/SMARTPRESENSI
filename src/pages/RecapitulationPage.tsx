import { useCallback, useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../hooks/useAuth';
import { useMasterData } from '../hooks/useMasterData';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import { exportRecapToExcel, exportRecapToPdf } from '../services/exportService';
import type { RecapSummary, Student } from '../types/index';
import { getJakartaDateInput } from '../utils/jakartaTime';

type PeriodMode = 'HARIAN' | 'MINGGUAN' | 'BULANAN' | 'SEMESTER' | 'TAHUN' | 'KHUSUS';

function shiftDate(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function RecapitulationPage() {
  const { user } = useAuth();
  const { master } = useMasterData();
  const { showToast } = useToast();

  const today = getJakartaDateInput();
  const [periodMode, setPeriodMode] = useState<PeriodMode>('BULANAN');
  const [startDate, setStartDate] = useState(() => shiftDate(today, -30));
  const [endDate, setEndDate] = useState(today);
  const [departmentId, setDepartmentId] = useState('');
  const [gradeLevel, setGradeLevel] = useState('');
  const [classId, setClassId] = useState('');
  const [studentId, setStudentId] = useState('');

  const [students, setStudents] = useState<Student[]>([]);
  const [recap, setRecap] = useState<RecapSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiClient
      .getStudents()
      .then(setStudents)
      .catch(() => {});
  }, []);

  const applyPeriodPreset = (mode: PeriodMode) => {
    setPeriodMode(mode);
    const activeYear = master?.academicYears.find((y) => y.isActive);
    if (mode === 'HARIAN') {
      setStartDate(today);
      setEndDate(today);
    } else if (mode === 'MINGGUAN') {
      setStartDate(shiftDate(today, -6));
      setEndDate(today);
    } else if (mode === 'BULANAN') {
      setStartDate(`${today.slice(0, 8)}01`);
      setEndDate(today);
    } else if (mode === 'SEMESTER') {
      setStartDate(shiftDate(today, -150));
      setEndDate(today);
    } else if (mode === 'TAHUN') {
      setStartDate(activeYear?.startDate ?? shiftDate(today, -300));
      setEndDate(today);
    }
  };

  const loadRecap = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getRecap({
        startDate,
        endDate,
        departmentId: departmentId || undefined,
        gradeLevel: gradeLevel || undefined,
        classId: classId || undefined,
        studentId: studentId || undefined,
      });
      setRecap(res);
    } catch (err) {
      showToast('Gagal Memuat Rekap', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, departmentId, gradeLevel, classId, studentId, showToast]);

  useEffect(() => {
    void loadRecap();
  }, [loadRecap]);

  const pieData = recap
    ? [
        { name: 'Hadir', value: recap.totalHadir, color: '#16A34A' },
        { name: 'Terlambat', value: recap.totalTerlambat, color: '#D97706' },
        { name: 'Sakit', value: recap.totalSakit, color: '#0284C7' },
        { name: 'Izin', value: recap.totalIzin, color: '#4F46E5' },
        { name: 'Alpa', value: recap.totalAlpa, color: '#DC2626' },
      ].filter((d) => d.value > 0)
    : [];

  const classLabel =
    classId && master
      ? master.classes.find((c) => c.id === classId)?.name ?? 'Kelas Terpilih'
      : user?.role === 'WALI_KELAS' && user.assignedClassId && master
        ? master.classes.find((c) => c.id === user.assignedClassId)?.name ?? 'Kelas Binaan'
        : 'Seluruh Kelas';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Rekapitulasi Kehadiran Siswa</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Rumus resmi: (Hadir Tepat Waktu + Terlambat) / Total Hari Efektif × 100% · Hari libur
            kalender akademik dikecualikan otomatis
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!recap || recap.rows.length === 0}
            onClick={() =>
              recap &&
              exportRecapToExcel({
                title: 'Rekapitulasi Kehadiran',
                rows: recap.rows,
                fileName: `Rekap_Presensi_${startDate}_${endDate}.xlsx`,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>Ekspor Excel</span>
          </button>
          <button
            type="button"
            disabled={!recap || recap.rows.length === 0}
            onClick={() =>
              recap &&
              void exportRecapToPdf({
                title: `REKAPITULASI KEHADIRAN (${periodMode})`,
                periodLabel: `${recap.startDate} s/d ${recap.endDate}`,
                classLabel,
                rows: recap.rows,
                averagePercentage: recap.averagePercentage,
                effectiveDays: recap.effectiveDaysInRange,
                signerTitle: user?.role === 'WALI_KELAS' ? `Wali Kelas ${classLabel}` : 'Petugas / Admin Presensi',
                signerName: user?.name ?? 'Admin',
                fileName: `Rekap_Presensi_${startDate}_${endDate}.pdf`,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0B1D3A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>Ekspor PDF</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {(['HARIAN', 'MINGGUAN', 'BULANAN', 'SEMESTER', 'TAHUN', 'KHUSUS'] as PeriodMode[]).map(
            (m) => (
              <button
                key={m}
                type="button"
                onClick={() => applyPeriodPreset(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  periodMode === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {m === 'KHUSUS' ? 'Rentang Khusus' : m.charAt(0) + m.slice(1).toLowerCase()}
              </button>
            )
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">Dari Tanggal</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setPeriodMode('KHUSUS');
                setStartDate(e.target.value);
              }}
              className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Sampai Tanggal</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setPeriodMode('KHUSUS');
                setEndDate(e.target.value);
              }}
              className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          {user?.role !== 'WALI_KELAS' && (
            <>
              <div>
                <label className="block text-slate-500 mb-1">Jurusan</label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Semua Jurusan</option>
                  {master?.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Tingkat</label>
                <select
                  value={gradeLevel}
                  onChange={(e) => setGradeLevel(e.target.value)}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Semua Tingkat</option>
                  <option value="X">Kelas X</option>
                  <option value="XI">Kelas XI</option>
                  <option value="XII">Kelas XII</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Kelas</label>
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
            </>
          )}
          <div>
            <label className="block text-slate-500 mb-1">Siswa</label>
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
        </div>
      </div>

      {/* Summary KPI Cards */}
      {recap && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div className="bg-[#0B1D3A] text-white rounded-xl p-4">
              <div className="text-xs text-slate-300">Rata-rata Kehadiran</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                {recap.averagePercentage.toFixed(2)}%
              </div>
              <div className="text-xs text-slate-300 mt-1 tabular-nums">
                {recap.effectiveDaysInRange} hari efektif
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Total Hadir</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {recap.totalHadir}
              </div>
              <div className="text-xs text-slate-500 mt-1">Tepat waktu</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Total Terlambat</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                {recap.totalTerlambat}
              </div>
              <div className="text-xs text-slate-500 mt-1">Kehadiran fisik terlambat</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Sakit &amp; Izin</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-sky-700 mt-1">
                {recap.totalSakit + recap.totalIzin}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                {recap.totalSakit} sakit · {recap.totalIzin} izin
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Total Alpa</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-1">
                {recap.totalAlpa}
              </div>
              <div className="text-xs text-slate-500 mt-1">Tanpa keterangan</div>
            </div>
          </div>

          {/* 3 Charts: Line, Bar, Pie */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Grafik Garis Persentase Harian
              </h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={recap.dailyTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} unit="%" />
                    <Tooltip formatter={(val) => [`${val}%`, 'Kehadiran']} />
                    <Line
                      type="monotone"
                      dataKey="percentage"
                      stroke="#1D4ED8"
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Grafik Batang Per Kelas
              </h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={recap.classBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="className" tick={{ fontSize: 10 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} unit="%" />
                    <Tooltip formatter={(val) => [`${val}%`, 'Kehadiran']} />
                    <Bar dataKey="percentage" fill="#0B1D3A" radius={[4, 4, 0, 0]} maxBarSize={40} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Diagram Lingkaran Status</h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={72}
                    >
                      {pieData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Detail Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Menghitung rekapitulasi...</div>
            ) : recap.rows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tidak ada data siswa pada filter yang dipilih.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">NIS</th>
                    <th className="py-3 px-4 font-semibold">Nama Siswa</th>
                    <th className="py-3 px-4 font-semibold">Kelas</th>
                    <th className="py-3 px-4 font-semibold text-right">Hari Efektif</th>
                    <th className="py-3 px-4 font-semibold text-right">Hadir</th>
                    <th className="py-3 px-4 font-semibold text-right">Terlambat</th>
                    <th className="py-3 px-4 font-semibold text-right">Sakit</th>
                    <th className="py-3 px-4 font-semibold text-right">Izin</th>
                    <th className="py-3 px-4 font-semibold text-right">Alpa</th>
                    <th className="py-3 px-4 font-semibold text-right">Persentase</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recap.rows.map((r) => (
                    <tr key={r.studentId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{r.nis}</td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{r.fullName}</td>
                      <td className="py-3 px-4 text-slate-700">{r.className}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {r.effectiveDays}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {r.hadir}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                        {r.terlambat}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{r.sakit}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{r.izin}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-red-700">
                        {r.alpa}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold">
                        <span className={r.isBelowThreshold ? 'text-red-700' : 'text-slate-900'}>
                          {r.percentage.toFixed(2)}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
