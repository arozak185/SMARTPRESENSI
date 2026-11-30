import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { DatabaseBackup, Download, Plus, ShieldCheck, Upload, UserCog } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useMasterData } from '../hooks/useMasterData';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import type { AuditLog, UserAccount, UserRole } from '../types/index';
import { ROLE_LABELS } from '../utils/jakartaTime';

export function UsersAuditBackupPage({
  section,
}: {
  section: 'users' | 'audit-logs' | 'backup';
}) {
  const { master, refreshMaster } = useMasterData();
  const { showToast } = useToast();

  const [users, setUsers] = useState<UserAccount[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'PETUGAS_PIKET' as UserRole,
    assignedClassId: '',
    teacherId: '',
  });
  const [starterConfirmOpen, setStarterConfirmOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (section === 'users') {
        const list = await apiClient.getUsers();
        setUsers(list);
      } else if (section === 'audit-logs') {
        const list = await apiClient.getAuditLogs();
        setLogs(list);
      }
    } catch (err) {
      showToast('Gagal Memuat', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setLoading(false);
    }
  }, [section, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.createUser({
        ...userForm,
        assignedClassId: userForm.assignedClassId || null,
        teacherId: userForm.teacherId || null,
      });
      setUserForm({
        name: '',
        email: '',
        password: '',
        role: 'PETUGAS_PIKET',
        assignedClassId: '',
        teacherId: '',
      });
      showToast('Pengguna Dibuat', 'Akun baru siap digunakan dengan kata sandi terenkripsi.', 'success');
      await loadData();
    } catch (err) {
      showToast('Gagal Membuat Akun', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (u: UserAccount) => {
    try {
      await apiClient.updateUser(u.id, { isActive: !u.isActive });
      showToast('Status Akun Diubah', `${u.name}: ${!u.isActive ? 'Aktif' : 'Nonaktif'}`, 'info');
      await loadData();
    } catch (err) {
      showToast('Gagal', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const snapshot = await apiClient.downloadBackup();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Backup_SMART_PRESENSI_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Backup Diunduh', 'Cadangan database JSON berhasil diunduh.', 'success');
    } catch (err) {
      showToast('Backup Gagal', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const handleRestoreFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const res = await apiClient.restoreBackup(parsed);
      showToast(
        'Restore Berhasil',
        `${res.restoredStudents} siswa dan ${res.restoredAttendances} catatan presensi dipulihkan.`,
        'success'
      );
      await refreshMaster();
    } catch (err) {
      showToast('Restore Gagal', err instanceof Error ? err.message : 'Berkas tidak valid', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleLoadStarter = async () => {
    setSubmitting(true);
    try {
      const res = await apiClient.loadStarterData();
      showToast('Data Awal Dimuat', res.summary, 'success');
      setStarterConfirmOpen(false);
      await refreshMaster();
    } catch (err) {
      showToast('Gagal', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const classMap = new Map(master?.classes.map((c) => [c.id, c.name]) ?? []);

  if (section === 'users') {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Manajemen Pengguna &amp; Hak Akses</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Kelola akun Super Admin, Petugas Piket, Wali Kelas (terkunci per kelas), dan Guru
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateUser}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
          >
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <UserCog className="w-4 h-4 text-[#1D4ED8]" />
              <span>Buat Akun Staf Baru</span>
            </h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nama Lengkap *</label>
              <input
                required
                value={userForm.name}
                onChange={(e) => setUserForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Username / Email *</label>
              <input
                type="text"
                required
                value={userForm.email}
                onChange={(e) => setUserForm((f) => ({ ...f, email: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kata Sandi (Min 8 char) *</label>
              <input
                type="password"
                required
                minLength={8}
                value={userForm.password}
                onChange={(e) => setUserForm((f) => ({ ...f, password: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Peran RBAC *</label>
              <select
                value={userForm.role}
                onChange={(e) => setUserForm((f) => ({ ...f, role: e.target.value as UserRole }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="SUPER_ADMIN">Super Admin</option>
                <option value="PETUGAS_PIKET">Petugas Piket</option>
                <option value="WALI_KELAS">Wali Kelas</option>
                <option value="GURU">Guru Mata Pelajaran</option>
              </select>
            </div>
            {userForm.role === 'WALI_KELAS' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Kelas Binaan *</label>
                <select
                  required
                  value={userForm.assignedClassId}
                  onChange={(e) =>
                    setUserForm((f) => ({ ...f, assignedClassId: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Pilih Kelas Binaan</option>
                  {master?.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {(userForm.role === 'GURU' || userForm.role === 'WALI_KELAS') && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tautkan Data Guru</label>
                <select
                  value={userForm.teacherId}
                  onChange={(e) => setUserForm((f) => ({ ...f, teacherId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Opsional</option>
                  {master?.teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 px-4 bg-[#1D4ED8] text-white font-semibold rounded-lg inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan Akun</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-x-auto">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Memuat pengguna...</div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Nama &amp; Email</th>
                    <th className="py-3 px-4 font-semibold">Peran</th>
                    <th className="py-3 px-4 font-semibold">Lingkup Kelas</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{u.name}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800">
                        {ROLE_LABELS[u.role]}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {u.assignedClassId ? classMap.get(u.assignedClassId) ?? u.assignedClassId : 'Seluruh Sekolah'}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                            u.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {u.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(u)}
                          className="text-blue-700 hover:underline font-medium"
                        >
                          {u.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'audit-logs') {
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#1D4ED8]" />
          <div>
            <h2 className="text-xl font-bold text-slate-900">Audit Log Aktivitas Sistem</h2>
            <p className="text-xs text-slate-500">
              Catatan jejak perubahan data presensi, autentikasi, biometrik, dan pengaturan
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">Memuat audit log...</div>
          ) : logs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">Belum ada log tercatat.</div>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Waktu (WIB)</th>
                  <th className="py-3 px-4 font-semibold">Pengguna</th>
                  <th className="py-3 px-4 font-semibold">Aksi</th>
                  <th className="py-3 px-4 font-semibold">Entitas</th>
                  <th className="py-3 px-4 font-semibold">Keterangan / Alasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {l.timestamp.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{l.userName}</div>
                      <div className="text-[11px] text-slate-500">{l.userRole}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-800">{l.action}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">
                      {l.entity} ({l.entityId})
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{l.reason || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  // Backup & Restore
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Backup &amp; Pemulihan Data</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Ekspor cadangan database JSON terstruktur atau pulihkan data operasional sekolah
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
          <DatabaseBackup className="w-6 h-6 text-[#1D4ED8]" />
          <h3 className="text-sm font-semibold text-slate-900">Ekspor Cadangan Database</h3>
          <p className="text-slate-600 leading-relaxed">
            Mengunduh seluruh koleksi data siswa, guru, kelas, kalender, presensi, dan pengaturan
            dalam format JSON (hash kata sandi tidak disertakan demi keamanan).
          </p>
          <button
            type="button"
            onClick={() => void handleDownloadBackup()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B1D3A] text-white font-semibold rounded-lg"
          >
            <Download className="w-4 h-4" />
            <span>Unduh Backup JSON</span>
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
          <Upload className="w-6 h-6 text-emerald-700" />
          <h3 className="text-sm font-semibold text-slate-900">Pulihkan Dari Berkas Backup</h3>
          <p className="text-slate-600 leading-relaxed">
            Pilih berkas JSON hasil backup SMART PRESENSI untuk memulihkan data siswa, kelas, dan
            riwayat presensi ke server.
          </p>
          <label className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold rounded-lg cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Pilih Berkas JSON</span>
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleRestoreFile(e)}
              className="hidden"
            />
          </label>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
          <Plus className="w-6 h-6 text-amber-600" />
          <h3 className="text-sm font-semibold text-slate-900">Struktur Awal Sekolah</h3>
          <p className="text-slate-600 leading-relaxed">
            Jika database masih kosong, muat struktur jurusan (RPL, TKJ, AKL), kelas, guru, jadwal,
            dan 8 siswa awal untuk keperluan pengujian alur kerja.
          </p>
          <button
            type="button"
            onClick={() => setStarterConfirmOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold rounded-lg"
          >
            <span>Muat Data Awal Sekolah</span>
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={starterConfirmOpen}
        onClose={() => setStarterConfirmOpen(false)}
        onConfirm={handleLoadStarter}
        title="Muat Struktur Awal Sekolah?"
        message="Sistem akan menambahkan jurusan, kelas, guru, jadwal mengajar, dan data siswa awal apabila koleksi tersebut masih kosong."
        confirmLabel="Muat Data"
        danger={false}
        loading={submitting}
      />
    </div>
  );
}
