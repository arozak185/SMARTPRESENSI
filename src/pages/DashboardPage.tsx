import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileCheck2,
  GraduationCap,
  RefreshCw,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { NavKey } from '../components/AppShell';
import { useAuth } from '../hooks/useAuth';
import { useMasterData } from '../hooks/useMasterData';
import { apiClient, type DashboardResponse } from '../services/apiClient';
import { DAY_NAMES, STATUS_STYLES } from '../utils/jakartaTime';

interface DashboardPageProps {
  onNavigate: (nav: NavKey) => void;
  onOpenKiosk?: () => void;
}

const PIE_COLORS: Record<string, string> = {
  Hadir: '#16A34A',
  Terlambat: '#D97706',
  Sakit: '#0284C7',
  Izin: '#4F46E5',
  Alpa: '#DC2626',
  'Belum Presensi': '#94A3B8',
};

export function DashboardPage({ onNavigate, onOpenKiosk }: DashboardPageProps) {
  const { user } = useAuth();
  const { master } = useMasterData();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  if (!user) return null;

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
        <div className="h-80 rounded-xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-xl border border-red-200 bg-white text-sm text-red-700 flex items-center justify-between">
        <span>{error ?? 'Data dashboard tidak tersedia.'}</span>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium"
        >
          Muat Ulang
        </button>
      </div>
    );
  }

  const { counts } = data;
  const distributionData = [
    { name: 'Hadir', value: counts.hadir },
    { name: 'Terlambat', value: counts.terlambat },
    { name: 'Sakit', value: counts.sakit },
    { name: 'Izin', value: counts.izin },
    { name: 'Alpa', value: counts.alpa },
    { name: 'Belum Presensi', value: counts.belumPresensi },
  ].filter((d) => d.value > 0);

  const assignedClass =
    user.assignedClassId && master
      ? master.classes.find((c) => c.id === user.assignedClassId)
      : null;

  return (
    <div className="space-y-6">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {user.role === 'SUPER_ADMIN' && 'Ringkasan Kehadiran Sekolah'}
            {user.role === 'PETUGAS_PIKET' && 'Dashboard Operasional Piket'}
            {user.role === 'WALI_KELAS' &&
              `Dashboard Wali Kelas ${assignedClass ? `· ${assignedClass.name}` : ''}`}
            {user.role === 'GURU' && 'Dashboard Guru Mata Pelajaran'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {data.readableDate} · Sumber waktu resmi server Asia/Jakarta
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(user.role === 'SUPER_ADMIN' || user.role === 'PETUGAS_PIKET') && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('face-attendance')}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
              >
                <Camera className="w-4 h-4" />
                <span>Kamera Presensi</span>
              </button>
              {onOpenKiosk && (
                <button
                  type="button"
                  onClick={onOpenKiosk}
                  className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-blue-200 hover:bg-blue-50 text-blue-800 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Kios Mandiri (/presensi)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('piket-manual')}
                className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
              >
                <ClipboardCheck className="w-4 h-4" />
                <span>Presensi Manual</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-medium rounded-lg transition-colors"
            title="Perbarui data"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{user.role === 'WALI_KELAS' ? 'Siswa Kelas' : 'Siswa Aktif'}</span>
            <GraduationCap className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {counts.totalStudents}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {counts.totalClasses} kelas · {counts.totalTeachers} guru
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Hadir Tepat Waktu</span>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {counts.hadir}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Total hadir fisik: {counts.hadir + counts.terlambat}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Terlambat</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {counts.terlambat}
          </div>
          <div className="mt-1 text-xs text-slate-500">Melewati batas waktu masuk</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Sakit &amp; Izin</span>
            <FileCheck2 className="w-4 h-4 text-sky-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-sky-700">
            {counts.sakit + counts.izin}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {counts.sakit} sakit · {counts.izin} izin · {counts.dispensasi} disp.
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Alpa / Belum Hadir</span>
            <UserX className="w-4 h-4 text-red-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-red-700">
            {counts.alpa + counts.belumPresensi}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {counts.alpa} alpa · {counts.belumPresensi} belum scan
          </div>
        </div>

        <div className="bg-[#0B1D3A] text-white rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>Persentase Hari Ini</span>
            <Users className="w-4 h-4 text-blue-300" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums">
            {counts.todayPercentage.toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-slate-300 tabular-nums">
            {counts.pendingAbsenceRequests} pengajuan izin menunggu
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Tren Kehadiran 14 Hari Terakhir
              </h3>
              <p className="text-xs text-slate-500">
                Persentase kehadiran fisik terhadap hari efektif kalender akademik
              </p>
            </div>
          </div>
          <div className="h-64">
            {data.trend.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                Belum ada data kehadiran pada rentang hari efektif ini.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} unit="%" />
                  <Tooltip
                    formatter={(val) => [`${val}%`, 'Kehadiran']}
                    labelFormatter={(lbl) => `Tanggal: ${lbl}`}
                  />
                  <Area
                    type="monotone"
                    dataKey="percentage"
                    stroke="#1D4ED8"
                    strokeWidth={2}
                    fill="#DBEAFE"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">Distribusi Status Hari Ini</h3>
          <p className="text-xs text-slate-500 mb-4">
            Proporsi status seluruh siswa aktif pada hari ini
          </p>
          <div className="h-64 flex items-center">
            {distributionData.length === 0 ? (
              <div className="w-full text-center text-xs text-slate-500">
                Belum ada siswa terdaftar.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={distributionData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={2}
                  >
                    {distributionData.map((entry) => (
                      <Cell key={entry.name} fill={PIE_COLORS[entry.name] ?? '#64748B'} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600 mt-2">
            {distributionData.map((d) => (
              <div key={d.name} className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-sm inline-block"
                  style={{ backgroundColor: PIE_COLORS[d.name] ?? '#64748B' }}
                />
                <span>
                  {d.name}: <strong className="tabular-nums">{d.value}</strong>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Class Breakdown Bar Chart + Guru Schedule */}
      {user.role !== 'WALI_KELAS' && data.classBreakdown.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">
            Persentase Kehadiran Per Kelas (14 Hari Terakhir)
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Perbandingan capaian kehadiran fisik antar kelas aktif
          </p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.classBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="className" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} unit="%" />
                <Tooltip formatter={(val) => [`${val}%`, 'Kehadiran']} />
                <Bar dataKey="percentage" fill="#0B1D3A" radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Guru Teaching Schedule Preview */}
      {user.role === 'GURU' && master && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Jadwal Mengajar Terdaftar</h3>
            <button
              type="button"
              onClick={() => onNavigate('guru-schedules')}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Lihat Semua Jadwal
            </button>
          </div>
          {master.teachingSchedules.length === 0 ? (
            <p className="text-xs text-slate-500">Belum ada jadwal mengajar yang ditautkan ke akun Anda.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Hari</th>
                    <th className="py-2 pr-4 font-medium">Waktu</th>
                    <th className="py-2 pr-4 font-medium">Kelas</th>
                    <th className="py-2 pr-4 font-medium">Mata Pelajaran</th>
                    <th className="py-2 font-medium">Ruang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {master.teachingSchedules.map((sch) => (
                    <tr key={sch.id}>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        {DAY_NAMES[sch.dayOfWeek] ?? '-'}
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-600">
                        {sch.startTime} - {sch.endTime}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-900">
                        {master.classes.find((c) => c.id === sch.classId)?.name ?? sch.classId}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700">{sch.subject}</td>
                      <td className="py-2.5 text-slate-500">{sch.room}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Actionable Operational Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Belum hadir */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Belum Presensi Hari Ini</h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {counts.belumPresensi} siswa
            </span>
          </div>
          {data.missingStudents.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">Seluruh siswa aktif telah tercatat kehadirannya.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {data.missingStudents.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 truncate">{s.fullName}</div>
                    <div className="text-slate-500 font-mono tabular-nums">
                      {s.nis} · {s.className}
                    </div>
                  </div>
                  {(user.role === 'SUPER_ADMIN' || user.role === 'PETUGAS_PIKET') && (
                    <button
                      type="button"
                      onClick={() => onNavigate('piket-manual')}
                      className="text-blue-700 hover:underline font-medium shrink-0"
                    >
                      Catat
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Terlambat & Kehadiran rendah */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              {user.role === 'WALI_KELAS' ? 'Kehadiran Di Bawah Ambang Batas' : 'Siswa Terlambat Hari Ini'}
            </h3>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          {user.role === 'WALI_KELAS' ? (
            data.lowAttendanceStudents.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                Semua siswa berada di atas batas minimal kehadiran.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                {data.lowAttendanceStudents.map((s) => (
                  <div key={s.studentId} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-medium text-slate-900">{s.fullName}</div>
                      <div className="text-slate-500">
                        Alpa: {s.alpa} · Terlambat: {s.terlambat}
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-red-700">
                      {s.percentage.toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : data.lateStudents.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">Tidak ada siswa terlambat hari ini.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {data.lateStudents.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-medium text-slate-900">{s.fullName}</div>
                    <div className="text-slate-500">
                      {s.nis} · {s.className}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-amber-700 font-medium">
                    {s.checkInTime ?? '-'} WIB
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Aktivitas terbaru */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Aktivitas Presensi Terbaru</h3>
          {data.recentActivities.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">Belum ada catatan presensi hari ini.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {data.recentActivities.map((act) => {
                const st = STATUS_STYLES[act.status];
                return (
                  <div key={act.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">{act.studentName}</div>
                      <div className="text-slate-500 font-mono tabular-nums">
                        {act.className} · Datang {act.checkInTime ?? '-'}
                        {act.checkOutTime ? ` · Pulang ${act.checkOutTime}` : ''} WIB
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] font-medium shrink-0 ${st.bgClass} ${st.textClass} ${st.borderClass}`}
                    >
                      {st.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
