import { useEffect, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CalendarDays,
  Camera,
  CheckCheck,
  ClipboardCheck,
  Clock,
  DatabaseBackup,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  NotebookPen,
  ScanFace,
  Settings,
  ShieldCheck,
  UserCheck,
  UserCog,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useMasterData } from '../hooks/useMasterData';
import { apiClient } from '../services/apiClient';
import type { AppNotification, UserRole } from '../types/index';
import { getJakartaClockText, getJakartaDisplayDate, ROLE_LABELS } from '../utils/jakartaTime';

export type NavKey =
  | 'dashboard'
  | 'students'
  | 'teachers'
  | 'classes'
  | 'departments'
  | 'academic-years'
  | 'academic-calendars'
  | 'face-registration'
  | 'face-attendance'
  | 'piket-monitoring'
  | 'piket-daily'
  | 'piket-late'
  | 'piket-absent'
  | 'piket-verification'
  | 'piket-manual'
  | 'wali-monitoring'
  | 'wali-detail'
  | 'wali-problem'
  | 'wali-notes'
  | 'guru-schedules'
  | 'recapitulation'
  | 'reports'
  | 'users'
  | 'settings'
  | 'audit-logs'
  | 'backup';

export interface NavItem {
  key: NavKey;
  label: string;
  icon: typeof LayoutDashboard;
}

const ROLE_MENUS: Record<UserRole, NavItem[]> = {
  SUPER_ADMIN: [
    { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'students', label: 'Data Siswa', icon: GraduationCap },
    { key: 'teachers', label: 'Data Guru', icon: Users },
    { key: 'classes', label: 'Data Kelas', icon: BookOpen },
    { key: 'departments', label: 'Data Jurusan', icon: FileSpreadsheet },
    { key: 'academic-years', label: 'Tahun Pelajaran', icon: Calendar },
    { key: 'academic-calendars', label: 'Kalender Akademik', icon: CalendarDays },
    { key: 'face-registration', label: 'Registrasi Wajah', icon: ScanFace },
    { key: 'face-attendance', label: 'Presensi Wajah', icon: Camera },
    { key: 'piket-manual', label: 'Presensi Manual', icon: ClipboardCheck },
    { key: 'piket-verification', label: 'Verifikasi Izin', icon: FileCheck2 },
    { key: 'recapitulation', label: 'Rekapitulasi', icon: BarChart3 },
    { key: 'reports', label: 'Laporan', icon: FileText },
    { key: 'users', label: 'Manajemen Pengguna', icon: UserCog },
    { key: 'settings', label: 'Pengaturan Sistem', icon: Settings },
    { key: 'audit-logs', label: 'Audit Log', icon: ShieldCheck },
    { key: 'backup', label: 'Backup Data', icon: DatabaseBackup },
  ],
  PETUGAS_PIKET: [
    { key: 'dashboard', label: 'Dashboard Piket', icon: LayoutDashboard },
    { key: 'face-attendance', label: 'Presensi Wajah', icon: Camera },
    { key: 'piket-monitoring', label: 'Monitoring Kehadiran', icon: Activity },
    { key: 'piket-daily', label: 'Kehadiran Harian', icon: UserCheck },
    { key: 'piket-late', label: 'Siswa Terlambat', icon: Clock },
    { key: 'piket-absent', label: 'Siswa Belum Hadir', icon: UserX },
    { key: 'piket-verification', label: 'Verifikasi Izin & Sakit', icon: FileCheck2 },
    { key: 'piket-manual', label: 'Presensi Manual', icon: ClipboardCheck },
    { key: 'recapitulation', label: 'Rekapitulasi', icon: BarChart3 },
    { key: 'reports', label: 'Cetak Laporan', icon: FileText },
  ],
  WALI_KELAS: [
    { key: 'dashboard', label: 'Dashboard Wali Kelas', icon: LayoutDashboard },
    { key: 'students', label: 'Data Siswa', icon: GraduationCap },
    { key: 'wali-monitoring', label: 'Monitoring Kehadiran', icon: Activity },
    { key: 'recapitulation', label: 'Rekapitulasi Kelas', icon: BarChart3 },
    { key: 'wali-detail', label: 'Detail Kehadiran Siswa', icon: UserCheck },
    { key: 'wali-problem', label: 'Siswa Bermasalah', icon: AlertCircle },
    { key: 'piket-verification', label: 'Verifikasi Keterangan', icon: FileCheck2 },
    { key: 'wali-notes', label: 'Catatan Wali Kelas', icon: NotebookPen },
    { key: 'reports', label: 'Cetak Laporan', icon: FileText },
  ],
  GURU: [
    { key: 'dashboard', label: 'Dashboard Guru', icon: LayoutDashboard },
    { key: 'guru-schedules', label: 'Jadwal Mengajar', icon: CalendarDays },
    { key: 'piket-monitoring', label: 'Monitoring Kelas', icon: Activity },
    { key: 'recapitulation', label: 'Rekapitulasi Kehadiran', icon: BarChart3 },
  ],
};

interface AppShellProps {
  activeNav: NavKey;
  onSelectNav: (nav: NavKey) => void;
  children: ReactNode;
}

export function AppShell({ activeNav, onSelectNav, children }: AppShellProps) {
  const { user, logout } = useAuth();
  const { master } = useMasterData();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [clockText, setClockText] = useState(getJakartaClockText);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<Array<AppNotification & { isRead: boolean }>>([]);

  useEffect(() => {
    const id = setInterval(() => setClockText(getJakartaClockText()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadNotifications = async () => {
    try {
      const items = await apiClient.getNotifications();
      setNotifications(items);
    } catch {
      // Ignore silent background poll error
    }
  };

  useEffect(() => {
    if (!user) return;
    void loadNotifications();
    const id = setInterval(() => void loadNotifications(), 20000);
    return () => clearInterval(id);
  }, [user]);

  if (!user) return null;

  const menuItems = ROLE_MENUS[user.role] ?? [];
  const currentTitle =
    menuItems.find((item) => item.key === activeNav)?.label ?? 'Dashboard';
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const activeYear = master?.academicYears.find((y) => y.isActive);
  const assignedClassName =
    user.assignedClassId && master
      ? master.classes.find((c) => c.id === user.assignedClassId)?.name
      : null;

  const handleMarkAllRead = async () => {
    try {
      await apiClient.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch {
      // Ignore
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1D3A] text-slate-100">
      <div className="flex items-center gap-3 px-5 py-5 border-b border-white/10">
        <img
          src="/src/assets/images/school_emblem_logo_1795785674218.jpg"
          alt="Logo SMK As-Syafi'iyah"
          referrerPolicy="no-referrer"
          className="w-10 h-10 rounded-lg object-cover bg-white p-0.5 shrink-0"
        />
        <div className="min-w-0">
          <div className="font-display font-bold text-sm tracking-tight text-white truncate">
            SMART PRESENSI
          </div>
          <div className="text-xs text-slate-300 truncate">SMK As-Syafi&apos;iyah</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {menuItems.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                onSelectNav(item.key);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#1D4ED8] text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 text-xs text-slate-300 space-y-2">
        <div className="truncate font-medium text-white">{user.name}</div>
        <div className="flex items-center gap-1.5 text-slate-300 truncate">
          <span>{ROLE_LABELS[user.role]}</span>
          {assignedClassName && (
            <>
              <span aria-hidden="true">·</span>
              <span>{assignedClassName}</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={logout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-slate-100 text-xs font-medium transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 w-[260px] max-w-[85vw] h-full">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="absolute top-4 right-3 p-1.5 rounded-lg text-slate-300 hover:text-white"
              aria-label="Tutup menu"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
                {currentTitle}
              </h1>
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500">
                <span>SMK As-Syafi&apos;iyah</span>
                {activeYear && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      TA {activeYear.name} ({activeYear.activeSemester})
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-5 shrink-0">
            <div className="hidden md:block text-right">
              <div className="text-xs font-medium text-slate-700">{getJakartaDisplayDate()}</div>
              <div className="text-xs font-mono tabular-nums text-slate-500">
                {clockText} WIB
              </div>
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  if (!notifOpen) void loadNotifications();
                }}
                className="relative p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
                aria-label="Notifikasi"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded bg-red-600 text-white text-[10px] font-mono tabular-nums font-semibold flex items-center justify-center">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
                    <span className="text-sm font-semibold text-slate-900">Notifikasi Sistem</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleMarkAllRead()}
                        className="flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>Tandai Dibaca</span>
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Belum ada notifikasi aktivitas presensi.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 text-xs ${n.isRead ? 'bg-white' : 'bg-blue-50/50'}`}
                        >
                          <div className="font-semibold text-slate-900">{n.title}</div>
                          <div className="text-slate-600 mt-0.5 leading-relaxed">{n.message}</div>
                          <div className="text-[11px] font-mono text-slate-400 mt-1">
                            {n.createdAt.replace('T', ' ').slice(0, 19)} WIB
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
