import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAuth } from '../hooks/useAuth';
import { useMasterData } from '../hooks/useMasterData';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import type { GradeLevel, UserRole } from '../types/index';
import { DAY_NAMES, ROLE_LABELS } from '../utils/jakartaTime';

type MasterTab =
  | 'teachers'
  | 'classes'
  | 'departments'
  | 'academic-years'
  | 'academic-calendars'
  | 'schedules';

export function MasterAcademicPage({ initialTab }: { initialTab: MasterTab }) {
  const { user } = useAuth();
  const { master, refreshMaster } = useMasterData();
  const { showToast } = useToast();

  const [tab, setTab] = useState<MasterTab>(initialTab);
  const [submitting, setSubmitting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{
    kind: 'department' | 'class' | 'teacher' | 'calendar' | 'schedule';
    id: string;
    label: string;
  } | null>(null);

  // Forms
  const [deptForm, setDeptForm] = useState({ code: '', name: '', description: '' });
  const [classForm, setClassForm] = useState({
    name: '',
    gradeLevel: 'X' as GradeLevel,
    departmentId: '',
    waliKelasTeacherId: '',
  });
  const [teacherForm, setTeacherForm] = useState({
    nipOrNuptk: '',
    name: '',
    email: '',
    phone: '',
    role: 'GURU' as UserRole,
    assignedClassId: '',
    subject: '',
  });
  const [yearForm, setYearForm] = useState({
    name: '',
    activeSemester: 'GANJIL' as 'GANJIL' | 'GENAP',
    startDate: '2026-07-13',
    endDate: '2027-06-25',
    isActive: true,
  });
  const [calForm, setCalForm] = useState({
    date: '',
    title: '',
    type: 'LIBUR_NASIONAL' as 'LIBUR_NASIONAL' | 'LIBUR_SEKOLAH' | 'KEGIATAN_EFEKTIF' | 'UJIAN',
    isEffectiveDay: false,
    notes: '',
  });
  const [schForm, setSchForm] = useState({
    teacherId: '',
    classId: '',
    dayOfWeek: 1,
    startTime: '07:15',
    endTime: '08:45',
    subject: '',
    room: 'Ruang Kelas',
  });

  if (!master) return <div className="p-6 text-xs text-slate-500">Memuat data akademik...</div>;

  const isAdmin = user?.role === 'SUPER_ADMIN';

  const handleConfirmDelete = async () => {
    if (!deleteConfirm) return;
    setSubmitting(true);
    try {
      if (deleteConfirm.kind === 'department') await apiClient.deleteDepartment(deleteConfirm.id);
      if (deleteConfirm.kind === 'class') await apiClient.deleteClass(deleteConfirm.id);
      if (deleteConfirm.kind === 'teacher') await apiClient.deleteTeacher(deleteConfirm.id);
      if (deleteConfirm.kind === 'calendar') await apiClient.deleteCalendarEvent(deleteConfirm.id);
      if (deleteConfirm.kind === 'schedule') await apiClient.deleteSchedule(deleteConfirm.id);
      showToast('Berhasil Dihapus', deleteConfirm.label, 'info');
      setDeleteConfirm(null);
      await refreshMaster();
    } catch (err) {
      showToast('Gagal Menghapus', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitDepartment = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.createDepartment(deptForm);
      setDeptForm({ code: '', name: '', description: '' });
      showToast('Jurusan Ditambahkan', deptForm.name, 'success');
      await refreshMaster();
    } catch (err) {
      showToast('Gagal', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitClass = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.createClass(classForm);
      setClassForm({ name: '', gradeLevel: 'X', departmentId: '', waliKelasTeacherId: '' });
      showToast('Kelas Ditambahkan', classForm.name, 'success');
      await refreshMaster();
    } catch (err) {
      showToast('Gagal', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitTeacher = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.createTeacher(teacherForm);
      setTeacherForm({
        nipOrNuptk: '',
        name: '',
        email: '',
        phone: '',
        role: 'GURU',
        assignedClassId: '',
        subject: '',
      });
      showToast('Guru Ditambahkan', teacherForm.name, 'success');
      await refreshMaster();
    } catch (err) {
      showToast('Gagal', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitYear = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.createAcademicYear(yearForm);
      setYearForm({
        name: '',
        activeSemester: 'GANJIL',
        startDate: '2026-07-13',
        endDate: '2027-06-25',
        isActive: true,
      });
      showToast('Tahun Pelajaran Ditambahkan', yearForm.name, 'success');
      await refreshMaster();
    } catch (err) {
      showToast('Gagal', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitCalendar = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.createCalendarEvent(calForm);
      setCalForm({
        date: '',
        title: '',
        type: 'LIBUR_NASIONAL',
        isEffectiveDay: false,
        notes: '',
      });
      showToast('Agenda Kalender Disimpan', calForm.title, 'success');
      await refreshMaster();
    } catch (err) {
      showToast('Gagal', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitSchedule = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.createSchedule(schForm);
      setSchForm({
        teacherId: '',
        classId: '',
        dayOfWeek: 1,
        startTime: '07:15',
        endTime: '08:45',
        subject: '',
        room: 'Ruang Kelas',
      });
      showToast('Jadwal Mengajar Ditambahkan', schForm.subject, 'success');
      await refreshMaster();
    } catch (err) {
      showToast('Gagal', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const deptMap = new Map(master.departments.map((d) => [d.id, d]));
  const teacherMap = new Map(master.teachers.map((t) => [t.id, t]));
  const classMap = new Map(master.classes.map((c) => [c.id, c]));

  const tabs: Array<{ id: MasterTab; label: string }> = isAdmin
    ? [
        { id: 'teachers', label: 'Data Guru' },
        { id: 'classes', label: 'Data Kelas' },
        { id: 'departments', label: 'Jurusan' },
        { id: 'academic-years', label: 'Tahun Pelajaran' },
        { id: 'academic-calendars', label: 'Kalender Akademik' },
        { id: 'schedules', label: 'Jadwal Mengajar' },
      ]
    : [{ id: 'schedules', label: 'Jadwal Mengajar' }];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Struktur &amp; Master Akademik</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pengelolaan guru, kelas, kompetensi keahlian, tahun pelajaran, kalender libur efektif,
            dan jadwal mengajar
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* DEPARTMENTS */}
      {tab === 'departments' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={submitDepartment}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
          >
            <h3 className="text-sm font-semibold text-slate-900">Tambah Jurusan</h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kode Jurusan *</label>
              <input
                required
                value={deptForm.code}
                onChange={(e) => setDeptForm((f) => ({ ...f, code: e.target.value }))}
                placeholder="Contoh: RPL"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nama Kompetensi Keahlian *</label>
              <input
                required
                value={deptForm.name}
                onChange={(e) => setDeptForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Rekayasa Perangkat Lunak"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Keterangan</label>
              <input
                value={deptForm.description}
                onChange={(e) => setDeptForm((f) => ({ ...f, description: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 px-4 bg-[#1D4ED8] text-white font-semibold rounded-lg inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan Jurusan</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Kode</th>
                  <th className="py-3 px-4 font-semibold">Nama Jurusan</th>
                  <th className="py-3 px-4 font-semibold">Deskripsi</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {master.departments.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">{d.code}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{d.name}</td>
                    <td className="py-3 px-4 text-slate-600">{d.description || '-'}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteConfirm({ kind: 'department', id: d.id, label: d.name })
                        }
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CLASSES */}
      {tab === 'classes' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={submitClass}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
          >
            <h3 className="text-sm font-semibold text-slate-900">Tambah Kelas</h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nama Kelas *</label>
              <input
                required
                value={classForm.name}
                onChange={(e) => setClassForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Contoh: XI RPL 1"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tingkat *</label>
              <select
                value={classForm.gradeLevel}
                onChange={(e) =>
                  setClassForm((f) => ({ ...f, gradeLevel: e.target.value as GradeLevel }))
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="X">Kelas X</option>
                <option value="XI">Kelas XI</option>
                <option value="XII">Kelas XII</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jurusan *</label>
              <select
                required
                value={classForm.departmentId}
                onChange={(e) => setClassForm((f) => ({ ...f, departmentId: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Pilih Jurusan</option>
                {master.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Wali Kelas</label>
              <select
                value={classForm.waliKelasTeacherId}
                onChange={(e) =>
                  setClassForm((f) => ({ ...f, waliKelasTeacherId: e.target.value }))
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Belum Ditentukan</option>
                {master.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 px-4 bg-[#1D4ED8] text-white font-semibold rounded-lg"
            >
              Simpan Kelas
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Nama Kelas</th>
                  <th className="py-3 px-4 font-semibold">Tingkat</th>
                  <th className="py-3 px-4 font-semibold">Jurusan</th>
                  <th className="py-3 px-4 font-semibold">Wali Kelas</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {master.classes.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-semibold text-slate-900">{c.name}</td>
                    <td className="py-3 px-4 text-slate-700">{c.gradeLevel}</td>
                    <td className="py-3 px-4 text-slate-700">
                      {deptMap.get(c.departmentId)?.name ?? '-'}
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {c.waliKelasTeacherId
                        ? teacherMap.get(c.waliKelasTeacherId)?.name ?? '-'
                        : '-'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirm({ kind: 'class', id: c.id, label: c.name })}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TEACHERS */}
      {tab === 'teachers' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={submitTeacher}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
          >
            <h3 className="text-sm font-semibold text-slate-900">Tambah Guru / Wali Kelas</h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">NIP / NUPTK</label>
              <input
                value={teacherForm.nipOrNuptk}
                onChange={(e) => setTeacherForm((f) => ({ ...f, nipOrNuptk: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nama Lengkap *</label>
              <input
                required
                value={teacherForm.name}
                onChange={(e) => setTeacherForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Email *</label>
              <input
                type="email"
                required
                value={teacherForm.email}
                onChange={(e) => setTeacherForm((f) => ({ ...f, email: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">No. HP</label>
              <input
                value={teacherForm.phone}
                onChange={(e) => setTeacherForm((f) => ({ ...f, phone: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Peran</label>
              <select
                value={teacherForm.role}
                onChange={(e) => setTeacherForm((f) => ({ ...f, role: e.target.value as UserRole }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="GURU">Guru Mata Pelajaran</option>
                <option value="WALI_KELAS">Wali Kelas</option>
                <option value="PETUGAS_PIKET">Petugas Piket</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kelas Tanggung Jawab</label>
              <select
                value={teacherForm.assignedClassId}
                onChange={(e) =>
                  setTeacherForm((f) => ({ ...f, assignedClassId: e.target.value }))
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Tidak Ada</option>
                {master.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Bidang / Mata Pelajaran</label>
              <input
                value={teacherForm.subject}
                onChange={(e) => setTeacherForm((f) => ({ ...f, subject: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 px-4 bg-[#1D4ED8] text-white font-semibold rounded-lg"
            >
              Simpan Data Guru
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">NIP / NUPTK</th>
                  <th className="py-3 px-4 font-semibold">Nama &amp; Email</th>
                  <th className="py-3 px-4 font-semibold">Peran</th>
                  <th className="py-3 px-4 font-semibold">Mapel / Binaan</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {master.teachers.map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                      {t.nipOrNuptk || '-'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{t.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {t.email} · {t.phone || '-'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{ROLE_LABELS[t.role]}</td>
                    <td className="py-3 px-4 text-slate-700">
                      <div>{t.subject || '-'}</div>
                      {t.assignedClassId && (
                        <div className="text-[11px] text-blue-700 font-medium">
                          Wali {classMap.get(t.assignedClassId)?.name ?? t.assignedClassId}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteConfirm({ kind: 'teacher', id: t.id, label: t.name })
                        }
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ACADEMIC YEARS */}
      {tab === 'academic-years' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={submitYear}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
          >
            <h3 className="text-sm font-semibold text-slate-900">Tambah Tahun Pelajaran</h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tahun Pelajaran *</label>
              <input
                required
                value={yearForm.name}
                onChange={(e) => setYearForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="2027/2028"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Semester Aktif</label>
              <select
                value={yearForm.activeSemester}
                onChange={(e) =>
                  setYearForm((f) => ({
                    ...f,
                    activeSemester: e.target.value as 'GANJIL' | 'GENAP',
                  }))
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="GANJIL">GANJIL</option>
                <option value="GENAP">GENAP</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tanggal Mulai</label>
                <input
                  type="date"
                  value={yearForm.startDate}
                  onChange={(e) => setYearForm((f) => ({ ...f, startDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tanggal Selesai</label>
                <input
                  type="date"
                  value={yearForm.endDate}
                  onChange={(e) => setYearForm((f) => ({ ...f, endDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={yearForm.isActive}
                onChange={(e) => setYearForm((f) => ({ ...f, isActive: e.target.checked }))}
              />
              <span>Jadikan Tahun Pelajaran Aktif</span>
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 px-4 bg-[#1D4ED8] text-white font-semibold rounded-lg"
            >
              Simpan Tahun Pelajaran
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Tahun Pelajaran</th>
                  <th className="py-3 px-4 font-semibold">Semester</th>
                  <th className="py-3 px-4 font-semibold">Periode</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Ubah</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {master.academicYears.map((y) => (
                  <tr key={y.id}>
                    <td className="py-3 px-4 font-semibold text-slate-900">{y.name}</td>
                    <td className="py-3 px-4">{y.activeSemester}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                      {y.startDate} s/d {y.endDate}
                    </td>
                    <td className="py-3 px-4">
                      {y.isActive ? (
                        <span className="text-emerald-700 font-semibold">Aktif</span>
                      ) : (
                        <span className="text-slate-500">Arsip</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiClient.updateAcademicYear(y.id, {
                            activeSemester: y.activeSemester === 'GANJIL' ? 'GENAP' : 'GANJIL',
                          });
                          await refreshMaster();
                        }}
                        className="text-blue-700 hover:underline font-medium"
                      >
                        Ganti Semester
                      </button>
                      {!y.isActive && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiClient.updateAcademicYear(y.id, { isActive: true });
                            await refreshMaster();
                          }}
                          className="text-emerald-700 hover:underline font-medium"
                        >
                          Aktifkan
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ACADEMIC CALENDAR */}
      {tab === 'academic-calendars' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={submitCalendar}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
          >
            <h3 className="text-sm font-semibold text-slate-900">Tambah Agenda / Hari Libur</h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tanggal *</label>
              <input
                type="date"
                required
                value={calForm.date}
                onChange={(e) => setCalForm((f) => ({ ...f, date: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nama Agenda / Libur *</label>
              <input
                required
                value={calForm.title}
                onChange={(e) => setCalForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Contoh: Libur Semester Ganjil"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kategori</label>
              <select
                value={calForm.type}
                onChange={(e) => {
                  const val = e.target.value as typeof calForm.type;
                  setCalForm((f) => ({
                    ...f,
                    type: val,
                    isEffectiveDay: val === 'KEGIATAN_EFEKTIF' || val === 'UJIAN',
                  }));
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="LIBUR_NASIONAL">Libur Nasional (Non-Efektif)</option>
                <option value="LIBUR_SEKOLAH">Libur Sekolah (Non-Efektif)</option>
                <option value="UJIAN">Penilaian / Ujian (Hari Efektif)</option>
                <option value="KEGIATAN_EFEKTIF">Kegiatan Sekolah (Hari Efektif)</option>
              </select>
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={calForm.isEffectiveDay}
                onChange={(e) => setCalForm((f) => ({ ...f, isEffectiveDay: e.target.checked }))}
              />
              <span>Hitung sebagai hari efektif dalam pembagi persentase</span>
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 px-4 bg-[#1D4ED8] text-white font-semibold rounded-lg"
            >
              Simpan Agenda
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            {master.academicCalendars.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada pengecualian hari libur/kegiatan pada kalender akademik. Hari efektif
                mengikuti pengaturan hari sekolah aktif.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Tanggal</th>
                    <th className="py-3 px-4 font-semibold">Judul</th>
                    <th className="py-3 px-4 font-semibold">Kategori</th>
                    <th className="py-3 px-4 font-semibold">Efektif</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {master.academicCalendars.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-3 px-4 font-mono tabular-nums">{ev.date}</td>
                      <td className="py-3 px-4 font-medium text-slate-900">{ev.title}</td>
                      <td className="py-3 px-4 text-slate-600">{ev.type}</td>
                      <td className="py-3 px-4">
                        {ev.isEffectiveDay ? 'Ya (Efektif)' : 'Tidak (Libur)'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteConfirm({ kind: 'calendar', id: ev.id, label: ev.title })
                          }
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TEACHING SCHEDULES */}
      {tab === 'schedules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {isAdmin && (
            <form
              onSubmit={submitSchedule}
              className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
            >
              <h3 className="text-sm font-semibold text-slate-900">Tambah Jadwal Mengajar</h3>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Guru *</label>
                <select
                  required
                  value={schForm.teacherId}
                  onChange={(e) => setSchForm((f) => ({ ...f, teacherId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Pilih Guru</option>
                  {master.teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Kelas *</label>
                <select
                  required
                  value={schForm.classId}
                  onChange={(e) => setSchForm((f) => ({ ...f, classId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Pilih Kelas</option>
                  {master.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Hari</label>
                <select
                  value={schForm.dayOfWeek}
                  onChange={(e) => setSchForm((f) => ({ ...f, dayOfWeek: Number(e.target.value) }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {[1, 2, 3, 4, 5, 6].map((d) => (
                    <option key={d} value={d}>
                      {DAY_NAMES[d]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Mulai</label>
                  <input
                    type="time"
                    value={schForm.startTime}
                    onChange={(e) => setSchForm((f) => ({ ...f, startTime: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Selesai</label>
                  <input
                    type="time"
                    value={schForm.endTime}
                    onChange={(e) => setSchForm((f) => ({ ...f, endTime: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Mata Pelajaran *</label>
                <input
                  required
                  value={schForm.subject}
                  onChange={(e) => setSchForm((f) => ({ ...f, subject: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Ruangan</label>
                <input
                  value={schForm.room}
                  onChange={(e) => setSchForm((f) => ({ ...f, room: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2 px-4 bg-[#1D4ED8] text-white font-semibold rounded-lg"
              >
                Simpan Jadwal
              </button>
            </form>
          )}

          <div
            className={`${isAdmin ? 'lg:col-span-8' : 'lg:col-span-12'} bg-white border border-slate-200 rounded-xl overflow-x-auto`}
          >
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Hari</th>
                  <th className="py-3 px-4 font-semibold">Jam</th>
                  <th className="py-3 px-4 font-semibold">Kelas</th>
                  <th className="py-3 px-4 font-semibold">Mata Pelajaran</th>
                  <th className="py-3 px-4 font-semibold">Guru</th>
                  <th className="py-3 px-4 font-semibold">Ruang</th>
                  {isAdmin && <th className="py-3 px-4 font-semibold text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {master.teachingSchedules.map((sch) => (
                  <tr key={sch.id}>
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {DAY_NAMES[sch.dayOfWeek] ?? '-'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                      {sch.startTime} - {sch.endTime}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      {classMap.get(sch.classId)?.name ?? sch.classId}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{sch.subject}</td>
                    <td className="py-3 px-4 text-slate-700">
                      {teacherMap.get(sch.teacherId)?.name ?? sch.teacherId}
                    </td>
                    <td className="py-3 px-4 text-slate-500">{sch.room}</td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteConfirm({
                              kind: 'schedule',
                              id: sch.id,
                              label: sch.subject,
                            })
                          }
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteConfirm)}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={handleConfirmDelete}
        title="Hapus Data?"
        message={`Apakah Anda yakin ingin menghapus ${deleteConfirm?.label ?? 'data ini'}?`}
        confirmLabel="Hapus"
        loading={submitting}
      />
    </div>
  );
}
