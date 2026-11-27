import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { useAuth } from '../hooks/useAuth';
import { useMasterData } from '../hooks/useMasterData';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import {
  downloadStudentImportTemplate,
  exportStudentsToExcel,
  parseStudentsExcelFile,
} from '../services/exportService';
import type { Gender, Student } from '../types/index';
import { getJakartaDateInput } from '../utils/jakartaTime';

interface StudentFormState {
  nis: string;
  nisn: string;
  fullName: string;
  gender: Gender;
  birthPlace: string;
  birthDate: string;
  address: string;
  parentName: string;
  parentPhone: string;
  departmentId: string;
  classId: string;
  entryYear: number;
  enrolledAt: string;
  isActive: boolean;
  parentConsent: boolean;
  biometricOptOut: boolean;
}

export function StudentsPage() {
  const { user } = useAuth();
  const { master } = useMasterData();
  const { showToast } = useToast();

  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [detailStudent, setDetailStudent] = useState<Student | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState<StudentFormState>({
    nis: '',
    nisn: '',
    fullName: '',
    gender: 'L',
    birthPlace: '',
    birthDate: '',
    address: '',
    parentName: '',
    parentPhone: '',
    departmentId: '',
    classId: '',
    entryYear: new Date().getFullYear(),
    enrolledAt: getJakartaDateInput(),
    isActive: true,
    parentConsent: true,
    biometricOptOut: false,
  });

  const loadStudents = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiClient.getStudents();
      setStudents(list);
    } catch (err) {
      showToast('Gagal Memuat Siswa', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  const classMap = new Map(master?.classes.map((c) => [c.id, c.name]) ?? []);
  const deptMap = new Map(master?.departments.map((d) => [d.id, d.name]) ?? []);

  const openCreateModal = () => {
    const firstClass = master?.classes[0];
    setEditingStudent(null);
    setForm({
      nis: '',
      nisn: '',
      fullName: '',
      gender: 'L',
      birthPlace: 'Jakarta',
      birthDate: '2009-01-01',
      address: '',
      parentName: '',
      parentPhone: '',
      departmentId: firstClass?.departmentId ?? master?.departments[0]?.id ?? '',
      classId: firstClass?.id ?? '',
      entryYear: new Date().getFullYear(),
      enrolledAt: getJakartaDateInput(),
      isActive: true,
      parentConsent: true,
      biometricOptOut: false,
    });
    setFormOpen(true);
  };

  const openEditModal = (stu: Student) => {
    setEditingStudent(stu);
    setForm({
      nis: stu.nis,
      nisn: stu.nisn,
      fullName: stu.fullName,
      gender: stu.gender,
      birthPlace: stu.birthPlace,
      birthDate: stu.birthDate,
      address: stu.address,
      parentName: stu.parentName,
      parentPhone: stu.parentPhone,
      departmentId: stu.departmentId,
      classId: stu.classId,
      entryYear: stu.entryYear,
      enrolledAt: stu.enrolledAt,
      isActive: stu.isActive,
      parentConsent: stu.parentConsent,
      biometricOptOut: stu.biometricOptOut,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (editingStudent) {
        await apiClient.updateStudent(editingStudent.id, form);
        showToast('Data Siswa Diperbarui', form.fullName, 'success');
      } else {
        await apiClient.createStudent(form);
        showToast('Siswa Ditambahkan', form.fullName, 'success');
      }
      setFormOpen(false);
      await loadStudents();
    } catch (err) {
      showToast('Gagal Menyimpan', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await apiClient.deleteStudent(deleteTarget.id);
      showToast('Siswa Dihapus', `${deleteTarget.fullName} telah dihapus.`, 'info');
      setDeleteTarget(null);
      await loadStudents();
    } catch (err) {
      showToast('Gagal Menghapus', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleImportExcel = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseStudentsExcelFile(file);
      const res = await apiClient.importStudents(parsed);
      showToast(
        'Impor Excel Selesai',
        `${res.imported} siswa ditambahkan, ${res.skipped} dilewati (duplikat/kelas tidak cocok).`,
        'success'
      );
      await loadStudents();
    } catch (err) {
      showToast('Gagal Impor Excel', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const filtered = students.filter((s) => {
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      s.fullName.toLowerCase().includes(q) ||
      s.nis.toLowerCase().includes(q) ||
      s.nisn.toLowerCase().includes(q);
    const matchesClass = !classFilter || s.classId === classFilter;
    return matchesSearch && matchesClass;
  });

  const isAdmin = user?.role === 'SUPER_ADMIN';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Data Induk Siswa</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pengelolaan profil siswa, persetujuan biometrik wali, serta impor/ekspor Excel
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={downloadStudentImportTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Template Excel</span>
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                <span>Impor Excel</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => void handleImportExcel(e)}
                  className="hidden"
                />
              </label>
            </>
          )}
          <button
            type="button"
            onClick={() => exportStudentsToExcel(filtered, classMap, deptMap)}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Ekspor Excel</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Siswa</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari NIS, NISN, atau nama siswa..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
        </div>
        {user?.role !== 'WALI_KELAS' && (
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            <option value="">Semua Kelas</option>
            {master?.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <div className="text-xs text-slate-500 font-mono tabular-nums ml-auto">
          {filtered.length} siswa ditampilkan
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuat data siswa...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">Belum ada data siswa yang sesuai.</p>
            <p className="text-xs text-slate-500">
              Tambahkan siswa secara manual atau impor daftar siswa dari berkas Excel.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">NIS / NISN</th>
                  <th className="py-3 px-4 font-semibold">Nama Lengkap</th>
                  <th className="py-3 px-4 font-semibold">Kelas</th>
                  <th className="py-3 px-4 font-semibold">Orang Tua / Wali</th>
                  <th className="py-3 px-4 font-semibold">Biometrik</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <div className="font-semibold text-slate-900">{s.nis}</div>
                      <div className="text-[11px] text-slate-500">{s.nisn || '-'}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{s.fullName}</div>
                      <div className="text-[11px] text-slate-500">
                        {s.gender === 'L' ? 'Laki-laki' : 'Perempuan'} · Masuk {s.entryYear}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      <div>{classMap.get(s.classId) ?? '-'}</div>
                      <div className="text-[11px] text-slate-500">
                        {deptMap.get(s.departmentId) ?? '-'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-900">{s.parentName || '-'}</div>
                      <div className="font-mono tabular-nums text-[11px] text-slate-500">
                        {s.parentPhone || '-'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {s.biometricOptOut ? (
                        <span className="text-slate-600 font-medium">Alternatif Manual</span>
                      ) : s.faceRegistered ? (
                        <span className="text-emerald-700 font-semibold">Wajah Terdaftar</span>
                      ) : (
                        <span className="text-amber-700 font-medium">Belum Registrasi</span>
                      )}
                      <div className="text-[11px] text-slate-500">
                        Izin Wali: {s.parentConsent ? 'Ya' : 'Belum'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                          s.isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {s.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => setDetailStudent(s)}
                        className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                        title="Detail siswa"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {(isAdmin || user?.role === 'WALI_KELAS') && (
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          className="p-1.5 text-blue-700 hover:text-blue-900 rounded hover:bg-blue-50"
                          title="Edit siswa"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="p-1.5 text-red-600 hover:text-red-800 rounded hover:bg-red-50"
                          title="Hapus siswa"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add/Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingStudent ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">NIS *</label>
              <input
                type="text"
                required
                disabled={!isAdmin && Boolean(editingStudent)}
                value={form.nis}
                onChange={(e) => setForm((f) => ({ ...f, nis: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">NISN</label>
              <input
                type="text"
                disabled={!isAdmin && Boolean(editingStudent)}
                value={form.nisn}
                onChange={(e) => setForm((f) => ({ ...f, nisn: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Nama Lengkap *</label>
              <input
                type="text"
                required
                disabled={!isAdmin && Boolean(editingStudent)}
                value={form.fullName}
                onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jenis Kelamin</label>
              <select
                disabled={!isAdmin && Boolean(editingStudent)}
                value={form.gender}
                onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value as Gender }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="L">Laki-laki</option>
                <option value="P">Perempuan</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tahun Masuk</label>
              <input
                type="number"
                disabled={!isAdmin && Boolean(editingStudent)}
                value={form.entryYear}
                onChange={(e) => setForm((f) => ({ ...f, entryYear: Number(e.target.value) }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tempat Lahir</label>
              <input
                type="text"
                disabled={!isAdmin && Boolean(editingStudent)}
                value={form.birthPlace}
                onChange={(e) => setForm((f) => ({ ...f, birthPlace: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tanggal Lahir</label>
              <input
                type="date"
                disabled={!isAdmin && Boolean(editingStudent)}
                value={form.birthDate}
                onChange={(e) => setForm((f) => ({ ...f, birthDate: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jurusan *</label>
              <select
                required
                disabled={!isAdmin && Boolean(editingStudent)}
                value={form.departmentId}
                onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Pilih Jurusan</option>
                {master?.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kelas *</label>
              <select
                required
                disabled={!isAdmin && Boolean(editingStudent)}
                value={form.classId}
                onChange={(e) => {
                  const cls = master?.classes.find((c) => c.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    classId: e.target.value,
                    departmentId: cls?.departmentId ?? f.departmentId,
                  }));
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Pilih Kelas</option>
                {master?.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nama Orang Tua / Wali</label>
              <input
                type="text"
                value={form.parentName}
                onChange={(e) => setForm((f) => ({ ...f, parentName: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">No. HP Orang Tua / Wali</label>
              <input
                type="text"
                value={form.parentPhone}
                onChange={(e) => setForm((f) => ({ ...f, parentPhone: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Alamat Lengkap</label>
              <textarea
                rows={2}
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {isAdmin && (
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.parentConsent}
                  onChange={(e) => setForm((f) => ({ ...f, parentConsent: e.target.checked }))}
                />
                <span>Persetujuan tertulis orang tua/wali untuk pemrosesan biometrik (UU PDP)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.biometricOptOut}
                  onChange={(e) => setForm((f) => ({ ...f, biometricOptOut: e.target.checked }))}
                />
                <span>Gunakan jalur alternatif non-biometrik (Presensi Manual)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                />
                <span>Siswa berstatus Aktif</span>
              </label>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 font-medium"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold rounded-lg"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Data'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        open={Boolean(detailStudent)}
        onClose={() => setDetailStudent(null)}
        title="Detail Data Siswa"
      >
        {detailStudent && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="text-slate-500">NIS / NISN</div>
                <div className="font-mono font-semibold text-slate-900">
                  {detailStudent.nis} / {detailStudent.nisn || '-'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Nama Lengkap</div>
                <div className="font-semibold text-slate-900">{detailStudent.fullName}</div>
              </div>
              <div>
                <div className="text-slate-500">Kelas &amp; Jurusan</div>
                <div className="text-slate-900">
                  {classMap.get(detailStudent.classId) ?? '-'} ·{' '}
                  {deptMap.get(detailStudent.departmentId) ?? '-'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Tempat, Tanggal Lahir</div>
                <div className="text-slate-900">
                  {detailStudent.birthPlace || '-'}, {detailStudent.birthDate || '-'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Orang Tua / Wali</div>
                <div className="text-slate-900">
                  {detailStudent.parentName || '-'} ({detailStudent.parentPhone || '-'})
                </div>
              </div>
              <div>
                <div className="text-slate-500">Tanggal Terdaftar</div>
                <div className="font-mono text-slate-900">{detailStudent.enrolledAt}</div>
              </div>
              <div className="col-span-2">
                <div className="text-slate-500">Alamat</div>
                <div className="text-slate-900">{detailStudent.address || '-'}</div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Hapus Data Siswa?"
        message={`Menghapus ${deleteTarget?.fullName ?? ''} juga akan menghapus templat biometrik wajah terkait secara permanen.`}
        confirmLabel="Hapus Siswa"
        loading={submitting}
      />
    </div>
  );
}
