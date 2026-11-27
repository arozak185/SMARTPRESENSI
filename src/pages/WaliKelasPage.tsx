import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, FileDown, NotebookPen, Plus } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useMasterData } from '../hooks/useMasterData';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import { exportRecapToPdf } from '../services/exportService';
import type { RecapSummary, WaliKelasNote } from '../types/index';
import { getJakartaDateInput } from '../utils/jakartaTime';

export type WaliSubMode = 'monitoring' | 'detail' | 'problem' | 'notes';

export function WaliKelasPage({ initialMode }: { initialMode: WaliSubMode }) {
  const { user } = useAuth();
  const { master } = useMasterData();
  const { showToast } = useToast();

  const [mode, setMode] = useState<WaliSubMode>(initialMode);
  const [recap, setRecap] = useState<RecapSummary | null>(null);
  const [notes, setNotes] = useState<WaliKelasNote[]>([]);
  const [loading, setLoading] = useState(true);

  const [noteForm, setNoteForm] = useState({
    studentId: '',
    category: 'PEMBINAAN' as 'PEMBINAAN' | 'PERINGATAN' | 'KONSELING' | 'APRESIASI',
    note: '',
    followUpDate: '',
  });
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const loadWaliData = useCallback(async () => {
    setLoading(true);
    try {
      const today = getJakartaDateInput();
      const dt = new Date(`${today}T00:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() - 30);
      const thirtyDaysAgo = dt.toISOString().slice(0, 10);

      const [recapRes, notesRes] = await Promise.all([
        apiClient.getRecap({ startDate: thirtyDaysAgo, endDate: today }),
        apiClient.getWaliNotes(),
      ]);
      setRecap(recapRes);
      setNotes(notesRes);
      if (!noteForm.studentId && recapRes.rows.length > 0) {
        setNoteForm((f) => ({ ...f, studentId: recapRes.rows[0].studentId }));
      }
    } catch (err) {
      showToast('Gagal Memuat Data Wali Kelas', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setLoading(false);
    }
  }, [noteForm.studentId, showToast]);

  useEffect(() => {
    void loadWaliData();
  }, [loadWaliData]);

  const handleSaveNote = async (e: FormEvent) => {
    e.preventDefault();
    setSavingNote(true);
    try {
      await apiClient.createWaliNote(noteForm);
      showToast('Catatan Pembinaan Disimpan', 'Catatan wali kelas berhasil ditambahkan.', 'success');
      setNoteForm((f) => ({ ...f, note: '', followUpDate: '' }));
      await loadWaliData();
    } catch (err) {
      showToast('Gagal Menyimpan Catatan', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const assignedClassName =
    master?.classes.find((c) => c.id === user?.assignedClassId)?.name ?? 'Kelas Binaan';
  const threshold = master?.attendanceSettings.lowAttendanceThreshold ?? 85;

  const rows = recap?.rows ?? [];
  const problemRows = rows.filter((r) => r.isBelowThreshold || r.terlambat >= 2 || r.alpa >= 1);
  const displayedRows = mode === 'problem' ? problemRows : rows;

  const handlePrintClassPdf = async () => {
    if (!recap) return;
    await exportRecapToPdf({
      title: 'LAPORAN KEHADIRAN SISWA PER KELAS',
      periodLabel: `${recap.startDate} s/d ${recap.endDate}`,
      classLabel: assignedClassName,
      rows: recap.rows,
      averagePercentage: recap.averagePercentage,
      effectiveDays: recap.effectiveDaysInRange,
      signerTitle: `Wali Kelas ${assignedClassName}`,
      signerName: user?.name ?? 'Wali Kelas',
      fileName: `Laporan_WaliKelas_${assignedClassName.replace(/\s+/g, '_')}.pdf`,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Pembinaan &amp; Monitoring Wali Kelas · {assignedClassName}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Akses terkunci khusus kelas binaan · Ambang batas peringatan kehadiran: {threshold}%
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 p-1 bg-slate-200/70 rounded-lg">
            {[
              { id: 'monitoring', label: 'Monitoring Kelas' },
              { id: 'detail', label: 'Detail Kehadiran' },
              { id: 'problem', label: `Siswa Bermasalah (${problemRows.length})` },
              { id: 'notes', label: 'Catatan Pembinaan' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMode(t.id as WaliSubMode)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  mode === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void handlePrintClassPdf()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0B1D3A] text-white text-xs font-semibold rounded-lg whitespace-nowrap"
          >
            <FileDown className="w-4 h-4" />
            <span>Cetak PDF Kelas</span>
          </button>
        </div>
      </div>

      {mode === 'notes' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveNote}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
          >
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <NotebookPen className="w-4 h-4 text-[#1D4ED8]" />
              <span>Tambah Catatan Pembinaan</span>
            </h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Siswa Binaan *</label>
              <select
                required
                value={noteForm.studentId}
                onChange={(e) => setNoteForm((f) => ({ ...f, studentId: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                {rows.map((r) => (
                  <option key={r.studentId} value={r.studentId}>
                    {r.nis} — {r.fullName} ({r.percentage.toFixed(1)}%)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kategori</label>
              <select
                value={noteForm.category}
                onChange={(e) =>
                  setNoteForm((f) => ({
                    ...f,
                    category: e.target.value as typeof noteForm.category,
                  }))
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="PEMBINAAN">Pembinaan</option>
                <option value="PERINGATAN">Peringatan Kehadiran</option>
                <option value="KONSELING">Konseling Orang Tua/BK</option>
                <option value="APRESIASI">Apresiasi Disiplin</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Isi Catatan *</label>
              <textarea
                required
                rows={3}
                value={noteForm.note}
                onChange={(e) => setNoteForm((f) => ({ ...f, note: e.target.value }))}
                placeholder="Catat hasil pembinaan atau komunikasi dengan orang tua..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tanggal Tindak Lanjut</label>
              <input
                type="date"
                value={noteForm.followUpDate}
                onChange={(e) => setNoteForm((f) => ({ ...f, followUpDate: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={savingNote}
              className="w-full py-2 px-4 bg-[#1D4ED8] text-white font-semibold rounded-lg inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan Catatan</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {notes.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada catatan pembinaan untuk kelas {assignedClassName}.
              </div>
            ) : (
              notes.map((n) => {
                const stu = rows.find((r) => r.studentId === n.studentId);
                return (
                  <div key={n.id} className="p-4 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        {stu?.fullName ?? n.studentId} · {n.category}
                      </span>
                      <span className="font-mono text-slate-500">
                        {n.createdAt.slice(0, 10)}
                      </span>
                    </div>
                    <p className="text-slate-700 leading-relaxed">{n.note}</p>
                    {n.followUpDate && (
                      <div className="text-[11px] text-blue-700 font-medium">
                        Tindak lanjut: {n.followUpDate}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">Memuat data kelas...</div>
          ) : displayedRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {mode === 'problem'
                ? 'Tidak ada siswa dengan masalah keterlambatan atau ketidakhadiran di bawah batas.'
                : 'Belum ada siswa terdaftar di kelas binaan Anda.'}
            </div>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">NIS</th>
                  <th className="py-3 px-4 font-semibold">Nama Siswa</th>
                  <th className="py-3 px-4 font-semibold text-right">Hadir</th>
                  <th className="py-3 px-4 font-semibold text-right">Terlambat</th>
                  <th className="py-3 px-4 font-semibold text-right">Sakit</th>
                  <th className="py-3 px-4 font-semibold text-right">Izin</th>
                  <th className="py-3 px-4 font-semibold text-right">Alpa</th>
                  <th className="py-3 px-4 font-semibold text-right">Persentase</th>
                  <th className="py-3 px-4 font-semibold text-right">Cetak Individu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedRows.map((r) => (
                  <tr key={r.studentId} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">{r.nis}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <span>{r.fullName}</span>
                        {r.isBelowThreshold && (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] text-red-700 font-medium"
                            title="Di bawah batas kehadiran sekolah"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Perlu Pembinaan</span>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.hadir}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                      {r.terlambat}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.sakit}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.izin}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-red-700">
                      {r.alpa}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold">
                      <span className={r.isBelowThreshold ? 'text-red-700' : 'text-emerald-700'}>
                        {r.percentage.toFixed(2)}%
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          void exportRecapToPdf({
                            title: 'LAPORAN KEHADIRAN INDIVIDU SISWA',
                            periodLabel: `${recap?.startDate ?? ''} s/d ${recap?.endDate ?? ''}`,
                            classLabel: `${r.className} — ${r.fullName}`,
                            rows: [r],
                            averagePercentage: r.percentage,
                            effectiveDays: r.effectiveDays,
                            signerTitle: `Wali Kelas ${r.className}`,
                            signerName: user?.name ?? 'Wali Kelas',
                            fileName: `Kehadiran_${r.nis}_${r.fullName.replace(/\s+/g, '_')}.pdf`,
                          })
                        }
                        className="text-blue-700 hover:underline font-medium"
                      >
                        PDF Siswa
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
