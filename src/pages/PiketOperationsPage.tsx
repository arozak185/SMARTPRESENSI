import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, ClipboardCheck, FileCheck2, Plus, Search, X } from 'lucide-react';
import { Modal } from '../components/Modal';
import { useAuth } from '../hooks/useAuth';
import { useMasterData } from '../hooks/useMasterData';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import type {
  AbsenceRequest,
  AttendanceRecord,
  AttendanceStatus,
  Student,
} from '../types/index';
import { getJakartaDateInput, STATUS_STYLES } from '../utils/jakartaTime';

export type PiketSubMode = 'monitoring' | 'daily' | 'late' | 'absent' | 'manual' | 'verification';

export function PiketOperationsPage({ initialMode }: { initialMode: PiketSubMode }) {
  const { user } = useAuth();
  const { master } = useMasterData();
  const { showToast } = useToast();

  const [mode, setMode] = useState<PiketSubMode>(initialMode);
  const [selectedDate, setSelectedDate] = useState(getJakartaDateInput);
  const [classFilter, setClassFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');

  const [students, setStudents] = useState<Student[]>([]);
  const [attendances, setAttendances] = useState<AttendanceRecord[]>([]);
  const [absenceRequests, setAbsenceRequests] = useState<AbsenceRequest[]>([]);
  const [loading, setLoading] = useState(true);

  // Manual/Correction modal
  const [manualTarget, setManualTarget] = useState<Student | null>(null);
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>('HADIR');
  const [manualCheckInTime, setManualCheckInTime] = useState('');
  const [manualCheckOutTime, setManualCheckOutTime] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // New Absence Request modal
  const [newReqOpen, setNewReqOpen] = useState(false);
  const [reqForm, setReqForm] = useState({
    studentId: '',
    date: getJakartaDateInput(),
    type: 'SAKIT' as 'SAKIT' | 'IZIN' | 'DISPENSASI',
    reason: '',
    attachmentNote: '',
  });

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const loadOperationalData = useCallback(async () => {
    setLoading(true);
    try {
      const [stuList, attList, absList] = await Promise.all([
        apiClient.getStudents(),
        apiClient.getAttendances(selectedDate),
        apiClient.getAbsenceRequests(),
      ]);
      setStudents(stuList);
      setAttendances(attList);
      setAbsenceRequests(absList);
    } catch (err) {
      showToast('Gagal Memuat Data Piket', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, showToast]);

  useEffect(() => {
    void loadOperationalData();
  }, [loadOperationalData]);

  const classMap = new Map(master?.classes.map((c) => [c.id, c.name]) ?? []);
  const attByStudent = new Map(attendances.map((a) => [a.studentId, a]));

  const canModify =
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'PETUGAS_PIKET' ||
    user?.role === 'WALI_KELAS';

  const openManualModal = (stu: Student, rec?: AttendanceRecord) => {
    setManualTarget(stu);
    setManualStatus(rec?.status ?? 'HADIR');
    setManualCheckInTime(rec?.checkInTime ? rec.checkInTime.slice(0, 5) : '');
    setManualCheckOutTime(rec?.checkOutTime ? rec.checkOutTime.slice(0, 5) : '');
    setManualReason('');
  };

  const handleSaveManual = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualTarget) return;
    if (manualReason.trim().length < 5) {
      showToast(
        'Alasan Wajib Diisi',
        'Catat alasan koreksi/presensi manual minimal 5 karakter untuk audit log.',
        'error'
      );
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.recordManualAttendance({
        studentId: manualTarget.id,
        date: selectedDate,
        status: manualStatus,
        reason: manualReason.trim(),
        checkInTime: manualCheckInTime ? `${manualCheckInTime}:00` : undefined,
        checkOutTime: manualCheckOutTime ? `${manualCheckOutTime}:00` : '',
      });
      showToast('Presensi Diperbarui', `${manualTarget.fullName} -> ${manualStatus}`, 'success');
      setManualTarget(null);
      await loadOperationalData();
    } catch (err) {
      showToast('Gagal Menyimpan Presensi', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAbsenceRequest = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.createAbsenceRequest(reqForm);
      showToast('Pengajuan Keterangan Disimpan', 'Menunggu verifikasi petugas.', 'success');
      setNewReqOpen(false);
      setReqForm({
        studentId: '',
        date: getJakartaDateInput(),
        type: 'SAKIT',
        reason: '',
        attachmentNote: '',
      });
      await loadOperationalData();
    } catch (err) {
      showToast('Gagal Mengajukan', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyAbsence = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await apiClient.verifyAbsenceRequest(
        id,
        decision,
        decision === 'APPROVED' ? 'Diverifikasi sah oleh petugas' : 'Ditolak setelah pemeriksaan'
      );
      showToast(
        decision === 'APPROVED' ? 'Keterangan Disetujui' : 'Keterangan Ditolak',
        'Status kehadiran siswa disinkronkan.',
        'success'
      );
      await loadOperationalData();
    } catch (err) {
      showToast('Gagal Verifikasi', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const filteredStudents = students.filter((s) => {
    if (!s.isActive) return false;
    if (classFilter && s.classId !== classFilter) return false;
    const q = search.toLowerCase();
    if (q && !s.fullName.toLowerCase().includes(q) && !s.nis.toLowerCase().includes(q)) {
      return false;
    }
    const rec = attByStudent.get(s.id);
    if (mode === 'late') return rec?.status === 'TERLAMBAT';
    if (mode === 'absent') return !rec || rec.status === 'ALPA';
    if (statusFilter === 'BELUM') return !rec;
    if (statusFilter) return rec?.status === statusFilter;
    return true;
  });

  const tabs: Array<{ id: PiketSubMode; label: string }> = [
    { id: 'monitoring', label: 'Monitoring Kehadiran' },
    { id: 'daily', label: 'Harian' },
    { id: 'late', label: 'Terlambat' },
    { id: 'absent', label: 'Belum Hadir' },
    { id: 'manual', label: 'Presensi Manual' },
    { id: 'verification', label: 'Verifikasi Izin & Sakit' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Operasional &amp; Monitoring Kehadiran</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pantau kehadiran siswa secara real-time, catat presensi manual, koreksi data dengan
            alasan tercatat, dan verifikasi surat izin/sakit
          </p>
        </div>
        <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMode(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === t.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'verification' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Daftar Pengajuan Izin, Sakit &amp; Dispensasi
            </h3>
            {canModify && (
              <button
                type="button"
                onClick={() => {
                  setReqForm((f) => ({ ...f, studentId: students[0]?.id ?? '' }));
                  setNewReqOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-lg"
              >
                <Plus className="w-4 h-4" />
                <span>Catat Surat Izin/Sakit</span>
              </button>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            {absenceRequests.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada pengajuan surat sakit/izin.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Tanggal</th>
                    <th className="py-3 px-4 font-semibold">Siswa</th>
                    <th className="py-3 px-4 font-semibold">Jenis</th>
                    <th className="py-3 px-4 font-semibold">Alasan &amp; Lampiran</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Verifikasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {absenceRequests.map((req) => {
                    const stu = students.find((s) => s.id === req.studentId);
                    return (
                      <tr key={req.id}>
                        <td className="py-3 px-4 font-mono tabular-nums">{req.date}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {stu?.fullName ?? req.studentId}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {classMap.get(req.classId) ?? '-'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-800">{req.type}</td>
                        <td className="py-3 px-4">
                          <div className="text-slate-900">{req.reason}</div>
                          {req.attachmentNote && (
                            <div className="text-[11px] text-slate-500">
                              Bukti: {req.attachmentNote}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                              req.status === 'APPROVED'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : req.status === 'REJECTED'
                                  ? 'bg-red-50 text-red-700 border-red-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            {req.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                          {req.status === 'PENDING' && canModify ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleVerifyAbsence(req.id, 'APPROVED')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white rounded text-[11px] font-semibold"
                              >
                                <Check className="w-3 h-3" />
                                <span>Setujui</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleVerifyAbsence(req.id, 'REJECTED')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-600 text-white rounded text-[11px] font-semibold"
                              >
                                <X className="w-3 h-3" />
                                <span>Tolak</span>
                              </button>
                            </>
                          ) : (
                            <span className="text-[11px] text-slate-500">
                              {req.verifiedByName ? `Oleh ${req.verifiedByName}` : '-'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Filter controls */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
            />
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari siswa atau NIS..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            {user?.role !== 'WALI_KELAS' && (
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Semua Kelas</option>
                {master?.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Semua Status</option>
              <option value="HADIR">Hadir</option>
              <option value="TERLAMBAT">Terlambat</option>
              <option value="SAKIT">Sakit</option>
              <option value="IZIN">Izin</option>
              <option value="DISPENSASI">Dispensasi</option>
              <option value="ALPA">Alpa</option>
              <option value="BELUM">Belum Presensi</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Memuat daftar kehadiran...</div>
            ) : filteredStudents.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tidak ada data siswa yang sesuai filter.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">NIS</th>
                    <th className="py-3 px-4 font-semibold">Nama Siswa</th>
                    <th className="py-3 px-4 font-semibold">Kelas</th>
                    <th className="py-3 px-4 font-semibold">Jam Datang</th>
                    <th className="py-3 px-4 font-semibold">Jam Pulang</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold">Metode / Catatan</th>
                    {canModify && <th className="py-3 px-4 font-semibold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((s) => {
                    const rec = attByStudent.get(s.id);
                    const st = rec ? STATUS_STYLES[rec.status] : null;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700">{s.nis}</td>
                        <td className="py-3 px-4 font-semibold text-slate-900">{s.fullName}</td>
                        <td className="py-3 px-4 text-slate-700">{classMap.get(s.classId) ?? '-'}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                          {rec?.checkInTime ? `${rec.checkInTime} WIB` : '-'}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-blue-700">
                          {rec?.checkOutTime ? `${rec.checkOutTime} WIB` : '-'}
                        </td>
                        <td className="py-3 px-4">
                          {st ? (
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-medium ${st.bgClass} ${st.textClass} ${st.borderClass}`}
                            >
                              {st.label}
                            </span>
                          ) : (
                            <span className="text-slate-500">Belum Presensi</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                          {rec ? (
                            <>
                              <span>{rec.method}</span>
                              {rec.notes && <span> · {rec.notes}</span>}
                              {rec.corrections.length > 0 && (
                                <span className="text-amber-700">
                                  {' '}
                                  ({rec.corrections.length}x dikoreksi)
                                </span>
                              )}
                            </>
                          ) : (
                            '-'
                          )}
                        </td>
                        {canModify && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openManualModal(s, rec)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-md font-medium"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5" />
                              <span>{rec ? 'Koreksi' : 'Input Manual'}</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {/* Manual / Correction Modal */}
      <Modal
        open={Boolean(manualTarget)}
        onClose={() => setManualTarget(null)}
        title="Presensi Manual / Koreksi Kehadiran"
        subtitle={manualTarget ? `${manualTarget.fullName} · Tanggal ${selectedDate}` : undefined}
      >
        <form onSubmit={handleSaveManual} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Status Kehadiran *</label>
            <select
              value={manualStatus}
              onChange={(e) => setManualStatus(e.target.value as AttendanceStatus)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="HADIR">HADIR</option>
              <option value="TERLAMBAT">TERLAMBAT</option>
              <option value="SAKIT">SAKIT</option>
              <option value="IZIN">IZIN</option>
              <option value="DISPENSASI">DISPENSASI</option>
              <option value="ALPA">ALPA</option>
            </select>
          </div>
          {(manualStatus === 'HADIR' || manualStatus === 'TERLAMBAT') && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Jam Datang (WIB)</label>
                <input
                  type="time"
                  value={manualCheckInTime}
                  onChange={(e) => setManualCheckInTime(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Jam Pulang (Opsional)
                </label>
                <input
                  type="time"
                  value={manualCheckOutTime}
                  onChange={(e) => setManualCheckOutTime(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Alasan Wajib (Dicatat ke Audit Log) *
            </label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={manualReason}
              onChange={(e) => setManualReason(e.target.value)}
              placeholder="Contoh: Siswa menggunakan jalur alternatif non-biometrik atau surat izin diserahkan ke piket."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setManualTarget(null)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 font-medium"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 bg-[#1D4ED8] text-white font-semibold rounded-lg"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* New Absence Request Modal */}
      <Modal
        open={newReqOpen}
        onClose={() => setNewReqOpen(false)}
        title="Catat Surat Sakit / Izin / Dispensasi"
      >
        <form onSubmit={handleCreateAbsenceRequest} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Siswa *</label>
            <select
              required
              value={reqForm.studentId}
              onChange={(e) => setReqForm((f) => ({ ...f, studentId: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Pilih Siswa</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nis} — {s.fullName} ({classMap.get(s.classId) ?? '-'})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tanggal *</label>
              <input
                type="date"
                required
                value={reqForm.date}
                onChange={(e) => setReqForm((f) => ({ ...f, date: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jenis Keterangan *</label>
              <select
                value={reqForm.type}
                onChange={(e) =>
                  setReqForm((f) => ({
                    ...f,
                    type: e.target.value as 'SAKIT' | 'IZIN' | 'DISPENSASI',
                  }))
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="SAKIT">SAKIT</option>
                <option value="IZIN">IZIN</option>
                <option value="DISPENSASI">DISPENSASI</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Alasan *</label>
            <textarea
              required
              rows={2}
              value={reqForm.reason}
              onChange={(e) => setReqForm((f) => ({ ...f, reason: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Catatan Surat / Lampiran</label>
            <input
              value={reqForm.attachmentNote}
              onChange={(e) => setReqForm((f) => ({ ...f, attachmentNote: e.target.value }))}
              placeholder="Contoh: Surat Keterangan Dokter Klinik"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setNewReqOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 font-medium"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 bg-[#1D4ED8] text-white font-semibold rounded-lg inline-flex items-center gap-1.5"
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              <span>Simpan Pengajuan</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
